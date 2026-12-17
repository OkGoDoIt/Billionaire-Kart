using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text.Json;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;
using BillionaireKart.Server.Web;
using Microsoft.AspNetCore.DataProtection;

namespace BillionaireKart.Server.Pads;

/// <summary>A phone's place at a screen, held while the phone is away.</summary>
public sealed class PadSeat
{
    /// <summary>In the phone's key, so a key for a place that was given up opens nothing. Null for a place the screen
    /// says it had before a server restart: the first phone with a key for it takes it.</summary>
    public string? Nonce { get; set; }
    public PadSocket? Phone { get; set; }
    public long LostAt { get; set; }
}

/// <summary>One screen and the phones that play on it.</summary>
public sealed class Pairing(string id, string code)
{
    public string Id { get; } = id;
    public string Code { get; } = code;
    public PadSocket? Screen { get; set; }
    public long ScreenLostAt { get; set; }
    /// <summary>The screen takes new phones. Phones that have a place can always come back.</summary>
    public int Limit { get; set; } = PadRelay.Seats;
    public bool Open { get; set; } = true;
    public PadSeat?[] Seats { get; } = new PadSeat?[PadRelay.Seats];
    /// <summary>When a phone was last connected, or the pairing was made.</summary>
    public long UsedAt { get; set; } = Clock.Now;
}

/// <summary>
/// Phones as controllers for a race on another screen (docs/native/phone-controller.md). A screen opens a pairing and
/// shows its code, phones join with it, and what they send is passed on unread. Nothing here knows about races, rooms,
/// players, or versions. In memory only: after a restart, the screen and its phones bring their keys back, and the
/// pairing is made again from them.
/// </summary>
public sealed class PadRelay : IDisposable
{
    public const int Seats = 4;
    /// <summary>A driving frame (src/pad/wire.js): the seat is its second byte, and the server fills that in.</summary>
    public const int FrameBytes = 16, FrameType = 1;
    const int MaxTextBytes = 2048, MaxFramesPerSecond = 400;
    /// <summary>Sockets from one network address at once: a school hall, not a botnet.</summary>
    const int MaxSocketsPerAddress = 100;
    /// <summary>A phone sends at least every few hundred ms. A screen in a background tab may be slowed to once a minute.</summary>
    const int PhoneSilentMs = 15_000, ScreenSilentMs = 70_000;
    static readonly TimeSpan HelloTime = TimeSpan.FromSeconds(10), CodeWindow = TimeSpan.FromMinutes(10), KeyLife = TimeSpan.FromHours(12);

    readonly SettingsService _settings;
    readonly OriginPolicy _origins;
    readonly RoomManager _rooms;
    readonly ILogger<PadRelay> _log;
    readonly IDataProtector _keys;
    readonly Timer _sweep;

    readonly Lock _gate = new();
    readonly Dictionary<string, Pairing> _byCode = [], _byId = [];
    readonly HashSet<PadSocket> _sockets = [];
    readonly Dictionary<string, int> _perAddress = [];
    readonly ConcurrentDictionary<string, (DateTimeOffset Start, int Count)> _wrong = new();
    bool _stopping;

    public PadRelay(SettingsService settings, OriginPolicy origins, RoomManager rooms, IDataProtectionProvider dp, IHostApplicationLifetime lifetime, ILogger<PadRelay> log)
    {
        _rooms = rooms;
        (_settings, _origins, _log, _keys) = (settings, origins, log, dp.CreateProtector("bk_pad.v1"));
        _sweep = new Timer(_ => Sweep(), null, 1000, 1000);
        // an update: stay until the online races are done, as the race rooms do, then go at once, so the new server is up sooner
        lifetime.ApplicationStopping.Register(() => Task.Run(async () => { await rooms.DrainAsync(); await StopAsync(); }));
    }

    public void Dispose() => _sweep.Dispose();

    public int Count { get { lock (_gate) return _byId.Count; } }

    // ---------- one socket ----------

    public async Task HandleAsync(HttpContext ctx)
    {
        if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = 400; return; }
        if (!_origins.IsAllowed(ctx.Request.Headers.Origin)) { ctx.Response.StatusCode = 403; return; }
        var address = RoomHandoff.Network(ctx.Connection.RemoteIpAddress);
        lock (_gate)
        {
            int n = _perAddress.GetValueOrDefault(address);
            if (_stopping || n >= MaxSocketsPerAddress) { ctx.Response.StatusCode = 503; return; }
            _perAddress[address] = n + 1;
        }
        PadSocket? me = null;
        try
        {
            using var ws = await ctx.WebSockets.AcceptWebSocketAsync();
            me = new PadSocket(ws);
            lock (_gate) _sockets.Add(me);
            var writer = me.RunWriterAsync(ctx.RequestAborted);
            try { await ReadAsync(ws, me, address, ctx.RequestAborted); }
            catch (Exception e) when (e is WebSocketException or IOException or OperationCanceledException or ObjectDisposedException) { /* it went away */ }
            finally
            {
                Lost(me);
                me.Close(WebSocketCloseStatus.NormalClosure, "");
                try { await writer.WaitAsync(TimeSpan.FromSeconds(5)); } catch (TimeoutException) { }
            }
        }
        finally
        {
            lock (_gate)
            {
                if (me != null) _sockets.Remove(me);
                if (--_perAddress[address] <= 0) _perAddress.Remove(address);
            }
        }
    }

    async Task ReadAsync(WebSocket ws, PadSocket me, string address, CancellationToken aborted)
    {
        var buf = new byte[MaxTextBytes + 1];
        using var hello = CancellationTokenSource.CreateLinkedTokenSource(aborted);
        hello.CancelAfter(HelloTime);
        (Pairing Pairing, int Seat)? at = null;   // seat -1: the screen
        long windowStart = Clock.Now;
        int frames = 0;

        while (ws.State == WebSocketState.Open && !me.IsClosed)
        {
            int len = 0;
            ValueWebSocketReceiveResult r;
            do
            {
                r = await ws.ReceiveAsync(buf.AsMemory(len), at == null ? hello.Token : aborted);
                if (r.MessageType == WebSocketMessageType.Close) return;
                len += r.Count;
                if (len > (r.MessageType == WebSocketMessageType.Text ? MaxTextBytes : FrameBytes)) { me.Close(WebSocketCloseStatus.MessageTooBig, "too large"); return; }
            } while (!r.EndOfMessage);

            long now = me.HeardAt = Clock.Now;
            if (now - windowStart >= 1000) { windowStart = now; frames = 0; }
            if (++frames > MaxFramesPerSecond) { me.Close(WebSocketCloseStatus.PolicyViolation, "too many"); return; }

            if (r.MessageType == WebSocketMessageType.Binary)
            {
                if (at is not { Seat: >= 0 } phone || len != FrameBytes || buf[0] != FrameType) continue;
                var frame = buf.AsSpan(0, len).ToArray();
                frame[1] = (byte)phone.Seat;
                phone.Pairing.Screen?.SendLatest(phone.Seat, frame);
                continue;
            }

            JsonDocument doc;
            try { doc = JsonDocument.Parse(buf.AsMemory(0, len)); } catch (JsonException) { continue; }
            using (doc)
            {
                var m = doc.RootElement;
                if (m.ValueKind != JsonValueKind.Object) continue;
                var t = Str(m, "t");
                if (t == "ping") me.Send("""{"t":"pong"}""");
                else if (at == null)
                {
                    at = t switch { "screen" => Screen(me, m), "phone" => Phone(me, m, address), _ => null };
                    if (at == null) return;   // told why; the writer sends that and closes
                }
                else if (at.Value.Seat < 0) FromScreen(me, at.Value.Pairing, t, m);
                else if (t == "leave") { Leave(at.Value.Pairing, at.Value.Seat, me); return; }
                else if (t == "say" && m.TryGetProperty("m", out var said) && said.ValueKind == JsonValueKind.Object)
                    at.Value.Pairing.Screen?.Send($$"""{"t":"say","seat":{{at.Value.Seat}},"m":{{said.GetRawText()}}}""");
            }
        }
    }

    static string? Str(JsonElement m, string name) => m.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;
    static int Limit(JsonElement m) => m.TryGetProperty("limit", out var v) && v.ValueKind == JsonValueKind.Number &&
        v.TryGetInt32(out var n) && n is >= 0 and <= Seats ? n : Seats;
    static int SeatOf(JsonElement m) => m.TryGetProperty("seat", out var p) && p.TryGetInt32(out int s) && s is >= 0 and < Seats ? s : -1;

    static (Pairing, int)? Refuse(PadSocket s, string code)
    {
        s.Send($$"""{"t":"err","code":"{{code}}"}""");
        s.Close(WebSocketCloseStatus.NormalClosure, code);
        return null;
    }

    // ---------- the screen ----------

    (Pairing, int)? Screen(PadSocket me, JsonElement m)
    {
        var key = ReadKey(Str(m, "key"), "s");
        lock (_gate)
        {
            if (_stopping) return Refuse(me, "busy");
            Pairing? p = null;
            if (key != null && !_byId.TryGetValue(key[0], out p) && _byId.Count < _settings.Current.MaxPairings)
            {
                // A restart (or a long sleep) lost the pairing: the same one again, with the places the screen says were taken.
                p = Add(key[0], _byCode.ContainsKey(key[1]) ? null : key[1]);
                if (m.TryGetProperty("seats", out var held) && held.ValueKind == JsonValueKind.Array)
                    foreach (var s in held.EnumerateArray())
                        if (s.TryGetInt32(out int i) && i is >= 0 and < Seats) p.Seats[i] = new PadSeat { LostAt = Clock.Now };
            }
            if (p == null)
            {
                if (_byId.Count >= _settings.Current.MaxPairings) return Refuse(me, "busy");
                p = Add(Convert.ToHexString(RandomNumberGenerator.GetBytes(12)), null);
            }
            p.Screen?.Close(WebSocketCloseStatus.PolicyViolation, "replaced");
            p.Screen = me;
            p.Limit = Limit(m);
            me.Send(JsonSerializer.Serialize(new
            {
                t = "code",
                code = p.Code,
                key = MakeKey("s", p.Id, p.Code),
                seats = p.Seats.Select((s, i) => (s, i)).Where(x => x.s != null).Select(x => new { seat = x.i, on = x.s!.Phone != null }),
            }));
            foreach (var s in p.Seats) s?.Phone?.Send("""{"t":"screen","on":true}""");
            return (p, -1);
        }
    }

    Pairing Add(string id, string? code)
    {
        while (code == null || !_rooms.ReserveControllerCode(code)) code = RandomNumberGenerator.GetString(Wire.RoomCodeLetters, 4);
        var p = new Pairing(id, code);
        _byId[id] = _byCode[code] = p;
        _log.LogInformation("Phone pairing {Code} opened ({Count} open)", code, _byId.Count);
        return p;
    }

    void FromScreen(PadSocket me, Pairing p, string? t, JsonElement m)
    {
        lock (_gate)
        {
            if (p.Screen != me) return;
            int seat = SeatOf(m);
            switch (t)
            {
                case "to" or "fx" when seat >= 0 && m.TryGetProperty("m", out var body) && body.ValueKind == JsonValueKind.Object:
                    if (p.Seats[seat]?.Phone is not { } phone) return;
                    // "to" is the whole picture, so only the newest counts; "fx" is a moment (a rumble), each worth sending once
                    if (t == "to") phone.SendState($$"""{"t":"game","m":{{body.GetRawText()}}}""");
                    else phone.Send($$"""{"t":"fx","m":{{body.GetRawText()}}}""");
                    break;
                case "open": p.Limit = Limit(m); p.Open = m.TryGetProperty("on", out var on) && on.ValueKind == JsonValueKind.True; break;
                case "drop" when seat >= 0 && p.Seats[seat] is { } s:
                    p.Seats[seat] = null;
                    if (s.Phone is { } gone) Refuse(gone, "dropped");
                    break;
                case "end": End(p, "ended"); break;
            }
        }
    }

    // ---------- a phone ----------

    (Pairing, int)? Phone(PadSocket me, JsonElement m, string address)
    {
        var code = RoomHandoff.NormalizeCode(Str(m, "code"));
        var key = ReadKey(Str(m, "key"), "p");
        lock (_gate)
        {
            if (_stopping) return Refuse(me, "busy");
            // Back to its own place. With a code, only if the key is for the screen showing that code.
            if (key != null && _byId.TryGetValue(key[0], out var mine) && (code == null || code == mine.Code) && int.Parse(key[1]) is var old && mine.Seats[old] is { } seat && (seat.Nonce ?? key[2]) == key[2])
            {
                seat.Nonce = key[2];
                seat.Phone?.Close(WebSocketCloseStatus.PolicyViolation, "replaced");
                return Sit(me, mine, old, seat);
            }
            if (code == null) return Refuse(me, "gone");
            int limit = _settings.Current.WrongCodesPerAddress;
            var now = DateTimeOffset.UtcNow;
            if (_wrong.TryGetValue(address, out var w) && now - w.Start <= CodeWindow && w.Count >= limit) return Refuse(me, "tries");
            if (!_byCode.TryGetValue(code, out var p))
            {
                _wrong.AddOrUpdate(address, _ => (now, 1), (_, e) => now - e.Start > CodeWindow ? (now, 1) : (e.Start, e.Count + 1));
                return Refuse(me, _rooms.Rooms.TryGetValue(code, out var room) && !room.IsPublic ? "room_code" : "no_code");
            }
            if (!p.Open) return Refuse(me, "closed");
            int free = Array.IndexOf(p.Seats, null);
            if (free < 0 || p.Seats.Count(s => s != null) >= p.Limit) return Refuse(me, "full");
            return Sit(me, p, free, p.Seats[free] = new PadSeat { Nonce = Convert.ToHexString(RandomNumberGenerator.GetBytes(8)) });
        }
    }

    (Pairing, int)? Sit(PadSocket me, Pairing p, int i, PadSeat seat)
    {
        seat.Phone = me;
        p.UsedAt = Clock.Now;
        me.Send(JsonSerializer.Serialize(new { t = "seat", seat = i, code = p.Code, key = MakeKey("p", p.Id, i.ToString(), seat.Nonce!), screen = p.Screen != null }));
        p.Screen?.Send($$"""{"t":"phone","seat":{{i}},"on":true}""");
        return (p, i);
    }

    void Leave(Pairing p, int i, PadSocket me)
    {
        lock (_gate)
        {
            if (p.Seats[i]?.Phone != me) return;
            p.Seats[i] = null;
            p.UsedAt = Clock.Now;
            p.Screen?.Send($$"""{"t":"phone","seat":{{i}},"on":false,"left":true}""");
        }
    }

    // ---------- keys ----------

    string MakeKey(params string[] parts) => _keys.Protect(string.Join('|', [.. parts, DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString()]));

    /// <summary>The parts after the kind of a key this server made, or null.</summary>
    string[]? ReadKey(string? raw, string kind)
    {
        if (string.IsNullOrEmpty(raw) || raw.Length > 1000) return null;
        string[] parts;
        try { parts = _keys.Unprotect(raw).Split('|'); } catch (CryptographicException) { return null; }
        if (parts[0] != kind || DateTimeOffset.UtcNow - DateTimeOffset.FromUnixTimeSeconds(long.Parse(parts[^1])) > KeyLife) return null;
        return parts[1..^1];
    }

    // ---------- going away ----------

    void Lost(PadSocket s)
    {
        lock (_gate)
        {
            long now = Clock.Now;
            foreach (var p in _byId.Values)
            {
                if (p.Screen == s)
                {
                    (p.Screen, p.ScreenLostAt) = (null, now);
                    foreach (var seat in p.Seats) seat?.Phone?.Send("""{"t":"screen","on":false}""");
                    return;
                }
                for (int i = 0; i < Seats; i++)
                    if (p.Seats[i] is { } seat && seat.Phone == s)
                    {
                        (seat.Phone, seat.LostAt, p.UsedAt) = (null, now, now);
                        p.Screen?.Send($$"""{"t":"phone","seat":{{i}},"on":false}""");
                        return;
                    }
            }
        }
    }

    void End(Pairing p, string why)
    {
        _byId.Remove(p.Id);
        if (_byCode.Remove(p.Code)) _rooms.ReleaseControllerCode(p.Code);
        foreach (var s in p.Seats) if (s?.Phone is { } phone) Refuse(phone, why);
        if (p.Screen is { } screen) Refuse(screen, why);
        _log.LogInformation("Phone pairing {Code} closed: {Why}", p.Code, why);
    }

    /// <summary>Once a second: places, pairings, and sockets whose time is up.</summary>
    internal void Sweep()
    {
        var silent = new List<PadSocket>();
        lock (_gate)
        {
            long now = Clock.Now;
            var s = _settings.Current;
            foreach (var p in _byId.Values.ToList())
            {
                if (p.Screen is { } screen && now - screen.HeardAt > ScreenSilentMs) silent.Add(screen);
                for (int i = 0; i < Seats; i++)
                {
                    if (p.Seats[i] is not { } seat) continue;
                    if (seat.Phone is { } phone) { p.UsedAt = now; if (now - phone.HeardAt > PhoneSilentMs) silent.Add(phone); }
                    else if (now - seat.LostAt > s.SeatHoldSeconds * 1000)
                    {
                        p.Seats[i] = null;
                        p.Screen?.Send($$"""{"t":"phone","seat":{{i}},"on":false,"left":true,"late":true}""");
                    }
                }
                if (p.Screen == null && now - p.ScreenLostAt > s.RoomIdleMinutes * 60_000) End(p, "ended");
                else if (now - p.UsedAt > s.PairingIdleMinutes * 60_000) End(p, "expired");
            }
            var cutoff = DateTimeOffset.UtcNow - CodeWindow;
            foreach (var (k, v) in _wrong) if (v.Start < cutoff) _wrong.TryRemove(k, out _);
        }
        foreach (var socket in silent) socket.Abort();
    }

    /// <summary>Says goodbye to everyone, then hangs up on whoever does not answer (a locked phone), so that the old server
    /// does not wait for them and the new one is up sooner.</summary>
    async Task StopAsync()
    {
        List<PadSocket> all;
        lock (_gate) { _stopping = true; all = [.. _sockets]; }
        foreach (var s in all) s.Close(WebSocketCloseStatus.EndpointUnavailable, "update");
        await Task.Delay(500);
        lock (_gate) all = [.. _sockets];
        foreach (var s in all) s.Abort();
    }
}
