using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Rating;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Rooms;

/// <summary>
/// Every room and connection, in memory (lost on restart, by design). Reads frames from each socket and hands them to
/// the player's room, one at a time per room.
/// </summary>
public sealed partial class RoomManager(SettingsService settings, RatingService rating, RaceVersion version, RoomLog stays, ILogger<RoomManager> log)
{
    public RaceVersion Version { get; } = version;
    public SettingsService Settings { get; } = settings;
    public RatingService Rating { get; } = rating;
    public RoomLog Stays { get; } = stays;
    public ILogger Log { get; } = log;

    readonly System.Collections.Concurrent.ConcurrentDictionary<string, bool> _refused = new();
    /// <summary>A track that somebody picked and may not have: in the log once, because the game offers only what can be raced.</summary>
    public void Refused(string? track, string? version)
    {
        var id = track is { Length: > 0 and <= 40 } && track.All(c => char.IsAsciiLetterOrDigit(c) || c == '-') ? track : "(not a track id)";
        if (_refused.Count < 100 && _refused.TryAdd(id + " " + version, true)) Log.LogWarning("Refused a pick of the track {Track} on version {Version}", id, version ?? "(any)");
    }

    public ConcurrentDictionary<string, Room> Rooms { get; } = new();
    /// <summary>Called with a room, its gate held, whenever its members are sent its new state, and when it closes.</summary>
    public Action<Room>? Changed { get; set; }
    /// <summary>Which room a player has a seat in. Changed only with that room's gate held.</summary>
    public ConcurrentDictionary<Guid, Room> MemberOf { get; } = new();
    public ConcurrentDictionary<Guid, Connection> Connections { get; } = new();

    readonly SemaphoreSlim _findGate = new(1, 1);
    internal RivalWaitHistory RivalWaits { get; } = new();

    public int ConnectedCount => Connections.Values.Count(c => c.Watching == null);

    // Sample once when the pair forms. A player already in another room can't join just by
    // choosing Find a Race, and a reconnect shouldn't look like a rush of new players.
    internal long PublicWaitMs(Room room, long now)
    {
        var settings = Settings.Current;
        int free = Connections.Values.Count(c => c.Watching == null && c.IsActive(now) && !MemberOf.ContainsKey(c.PlayerId) && CanFind(c) && room.CanSeat(c));
        int seats = Math.Max(0, room.Capacity - room.Members.Count);
        bool fastPair = room.Members.Count(m => now - m.JoinedAt <= 10_000 && room.Present(m) && m.Conn!.IsActive(now)) >= 2;
        return PairWaitMs(settings.PublicWaitSeconds, Math.Min(free, seats), fastPair);
    }

    // Eight seconds even on a quiet night. Two arrivals in ten seconds are a sign of a burst.
    // Give each potential joiner another three seconds, up to the room's configured maximum.
    internal static long PairWaitMs(double maximum, int potential, bool fastPair) =>
        (long)Math.Round(1000 * Math.Min(maximum, 8 + (fastPair ? 4 : 0) + 3 * potential));

    // ---------- shutting down for an update (docs/online-protocol.md, "Server updates") ----------

    volatile bool _draining;
    long _drainDeadline;
    Task? _drain;
    readonly object _drainLock = new();

    /// <summary>True once shutdown has begun: no new rooms or races, and races in progress are left to finish.</summary>
    public bool Draining => _draining;

    // Both keypads accept the same four letters. Never let a live code mean two things.
    readonly Lock _codeGate = new();
    readonly HashSet<string> _controllerCodes = [];
    internal bool ReserveControllerCode(string code)
    {
        lock (_codeGate) return !Rooms.ContainsKey(code) && _controllerCodes.Add(code);
    }
    internal void ReleaseControllerCode(string code)
    {
        lock (_codeGate) _controllerCodes.Remove(code);
    }

    bool AnyRacing => Rooms.Values.Any(r => r.Phase == Phase.Race);
    /// <summary>Races going on now. /healthz says it, and the host's own updates wait for them (ops/updates).</summary>
    public int RacingCount => Rooms.Values.Count(r => r.Phase == Phase.Race);

    /// <summary>Seconds until every socket is closed: 0 when nothing is racing.</summary>
    int ByeSeconds(long now) => AnyRacing ? (int)Math.Ceiling(Math.Max(0, Interlocked.Read(ref _drainDeadline) - now) / 1000.0) : 0;

    void SendBye(Connection c, long now) => c.SendText($$"""{"t":"bye","why":"update","in":{{ByeSeconds(now)}}}""");

    /// <summary>
    /// Begins shutdown and returns the task that finishes it: tells every device, waits for races to finish (up to
    /// ShutdownDrainSeconds), then closes every socket. Calling it again returns the same task.
    /// </summary>
    public Task DrainAsync()
    {
        lock (_drainLock)
        {
            if (_drain != null) return _drain;
            long now = Clock.Now;
            double seconds = Math.Clamp(Settings.Current.ShutdownDrainSeconds, 0, SettingDef.MaxShutdownDrainSeconds);
            Interlocked.Exchange(ref _drainDeadline, now + (long)(seconds * 1000));
            _draining = true;
            int racing = Rooms.Values.Count(r => r.Phase == Phase.Race);
            Log.LogInformation("Shutting down: {Racing} race(s) in progress, waiting up to {Seconds} s", racing, seconds);
            foreach (var c in Connections.Values) SendBye(c, now);
            return _drain = Task.Run(FinishDrainAsync);
        }
    }

    async Task FinishDrainAsync()
    {
        while (AnyRacing && Clock.Now < Interlocked.Read(ref _drainDeadline)) await Task.Delay(100);
        int cut = Rooms.Values.Count(r => r.Phase == Phase.Race);
        if (cut > 0) Log.LogWarning("Shutdown: {Count} race(s) did not finish in time", cut);
        foreach (var c in Connections.Values) c.Close(WebSocketCloseStatus.EndpointUnavailable, "update");
        // Give the writers a moment to send what is queued and the close frames.
        for (int i = 0; i < 20 && !Connections.IsEmpty; i++) await Task.Delay(50);
        Log.LogInformation("Shutdown: sockets closed");
    }

    // ---------- connection loop ----------

    public async Task RunAsync(WebSocket ws, PlayerInfo player, CancellationToken ct, string? network = null)
    {
        var conn = new Connection(ws, player, Log, network);
        var writer = conn.RunWriterAsync(ct);
        try
        {
            await ReadLoopAsync(ws, conn, ct);
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException)
        {
            // Device went away.
        }
        catch (Exception e)
        {
            Log.LogError(e, "Connection for player {PlayerId} failed", player.Id);
        }
        finally
        {
            conn.Close(WebSocketCloseStatus.NormalClosure, "");
            Connections.TryRemove(new KeyValuePair<Guid, Connection>(player.Id, conn));
            if (conn.Knocked is { } requested)
                await WithRoom(requested, r => { r.CancelKnock(conn); return Task.CompletedTask; });
            if (conn.Watching is { } watched)
                await WithRoom(watched, r => { r.StopWatching(conn); return Task.CompletedTask; });
            if (MemberOf.TryGetValue(player.Id, out var room))
                await WithRoom(room, r => r.DetachAsync(conn, Clock.Now));
            try { await writer.WaitAsync(TimeSpan.FromSeconds(5)); } catch (TimeoutException) { }
        }
    }

    async Task ReadLoopAsync(WebSocket ws, Connection conn, CancellationToken ct)
    {
        var buf = new byte[Wire.MaxTextBytes + 1];
        long windowStart = Clock.Now;
        int framesInWindow = 0;

        while (ws.State == WebSocketState.Open && !conn.IsClosed)
        {
            int len = 0;
            ValueWebSocketReceiveResult r;
            do
            {
                r = await ws.ReceiveAsync(buf.AsMemory(len), ct);
                if (r.MessageType == WebSocketMessageType.Close) return;
                len += r.Count;
                int limit = r.MessageType == WebSocketMessageType.Text ? Wire.MaxTextBytes : Wire.MaxBinaryBytes;
                if (len > limit)
                {
                    conn.Close(WebSocketCloseStatus.MessageTooBig, "frame too large");
                    return;
                }
            } while (!r.EndOfMessage);

            if (conn.IsClosed) return;   // a newer socket may have replaced this one during ReceiveAsync
            long now = Clock.Now;
            if (conn.HasSaidHello) Volatile.Write(ref conn.HeardAt, now);
            if (now - windowStart >= 1000) { windowStart = now; framesInWindow = 0; }
            if (++framesInWindow > Wire.MaxFramesPerSecond)
            {
                conn.SendText("""{"t":"err","code":"rate"}""");
                conn.Close(WebSocketCloseStatus.PolicyViolation, "too many frames");
                return;
            }

            if (r.MessageType == WebSocketMessageType.Binary)
            {
                if (!conn.HasSaidHello || conn.Watching != null) continue;
                if (MemberOf.TryGetValue(conn.PlayerId, out var room))
                {
                    var frame = buf.AsMemory(0, len);
                    await WithRoom(room, rm =>
                    {
                        // a kart that others drive by now is this device's old copy of it: that is not driving
                        rm.Touch(conn.PlayerId, now, driving: rm.RelaySnapshot(conn.PlayerId, frame.Span) ? true : null);
                        return Task.CompletedTask;
                    });
                }
                continue;
            }

            JsonDocument doc;
            try { doc = JsonDocument.Parse(buf.AsMemory(0, len)); }
            catch (JsonException) { conn.SendText("""{"t":"err","code":"bad"}"""); continue; }
            using (doc)
            {
                await HandleTextAsync(conn, doc.RootElement, now);
            }
        }
    }

    async Task HandleTextAsync(Connection conn, JsonElement msg, long now)
    {
        string? t = msg.ValueKind == JsonValueKind.Object && msg.TryGetProperty("t", out var tp) && tp.ValueKind == JsonValueKind.String
            ? tp.GetString() : null;
        if (t == null) { conn.SendText("""{"t":"err","code":"bad"}"""); return; }
        var id = conn.PlayerId;

        if (!conn.HasSaidHello)
        {
            if (t != "hello") { conn.SendText("""{"t":"err","code":"bad"}"""); return; }
            int proto = msg.TryGetProperty("proto", out var pp) && pp.ValueKind == JsonValueKind.Number && pp.TryGetInt32(out var pv) ? pv : 0;
            if (proto < Wire.MinProto || proto > Wire.Proto)
            {
                conn.SendText("""{"t":"old"}""");
                conn.Close(WebSocketCloseStatus.NormalClosure, "old");
                return;
            }
            conn.Version = Str(msg, "race") is { Length: <= 64 } named ? named : "";
            var moves = Str(msg, "move");
            conn.SaidMoves = moves != null;
            conn.Moves = moves switch { "any" => Moves.Any, "none" => Moves.None, _ => Moves.Current };
            // Not a version anyone can race on now: load the right one first (docs/online-protocol.md, "One version per
            // race"). Only a race that began on this very version lets its own people back in, and a device that can
            // only follow the site needs the site's version unless its room runs this one.
            bool back = false;
            string? seatRuns = null;
            if (MemberOf.TryGetValue(id, out var held))
                await WithRoom(held, async r =>
                {
                    // A display can drive local karts even when it has given up its primary seat.
                    back = (Version.Runs(conn.Version) && r.Version is { } v && r.RunsOn(conn, v))
                        || (r.RacingOn(conn) && r.Race!.Slots.Any(s => s.Device == id))
                        || (r.Solo?.Owner == id && r.Find(id)?.Version == conn.Version);
                    // their seat is in a room whose version this copy of the game can never have
                    if (!back && Version.Runs(conn.Version) && !r.CanSeat(conn)) await r.LeaveAsync(id, now); else seatRuns = r.Version;
                });
            if (!back && !CanFind(conn))
            {
                SendOld(conn, conn.Moves == Moves.Any ? seatRuns ?? await HeadedForAsync(conn, Str(msg, "to")) : Version.Current);
                conn.Close(WebSocketCloseStatus.NormalClosure, "old");
                return;
            }
            conn.HasSaidHello = true;
            // A second connection from the same player replaces the first.
            Connections.AddOrUpdate(id, conn, (_, old) =>
            {
                if (old != conn) old.Close(WebSocketCloseStatus.PolicyViolation, "replaced");
                return conn;
            });
            if (Flag(msg, "drive") is bool driving) conn.DroveAt = driving ? now : 0;
            conn.SendText(JsonSerializer.Serialize(new { t = "welcome", you = id, now }, RoomView.Json));
            Volatile.Write(ref conn.HeardAt, now);
            if (_draining) SendBye(conn, now);
            if (MemberOf.TryGetValue(id, out var seat))
                await WithRoom(seat, r => { if (r.Find(id) is Member m) r.Attach(m, conn, now, clearName: Flag(msg, "clearName") == true); return Task.CompletedTask; });
            return;
        }

        if (t == "ping")
        {
            var c = msg.TryGetProperty("c", out var cp) && cp.ValueKind == JsonValueKind.Number ? cp.GetRawText() : "0";
            conn.SendText($$"""{"t":"pong","c":{{c}},"now":{{now}}}""");
            if (MemberOf.TryGetValue(id, out var pr)) await WithRoom(pr, r => { r.Touch(id, now, Flag(msg, "drive")); return Task.CompletedTask; });
            return;
        }

        if (_draining && t is "create" or "join" or "find" or "watch") { SendBye(conn, now); return; }
        if (t == "near") { await Nearby.HandleAsync(this, conn, msg, now); return; }
        if (t == "preview")
        {
            var requested = Str(msg, "code")?.Trim().ToUpperInvariant();
            if (requested != null && Rooms.TryGetValue(requested, out var preview))
                await WithRoom(preview, r => { r.Preview(conn, now); return Task.CompletedTask; });
            else
            {
                bool controller;
                lock (_codeGate) controller = requested != null && _controllerCodes.Contains(requested);
                conn.SendText(controller ? """{"t":"err","code":"controller"}""" : """{"t":"err","code":"no_room"}""");
            }
            return;
        }
        if (conn.Watching is { } watched)
        {
            // The finish can seat this guest while their command waits for the room.
            // In that case dispatch it as a member command (especially Leave).
            bool seated = false;
            await WithRoom(watched, r =>
            {
                if (r.Find(id)?.Conn == conn) { seated = true; return Task.CompletedTask; }
                if (r.WatcherCommand(conn, t, Str(msg, "code")?.Trim().ToUpperInvariant(), Str(msg, "name"), now, msg) is { } error)
                    conn.SendText($$"""{"t":"err","code":"{{error}}"}""");
                return Task.CompletedTask;
            });
            if (!seated) return;
        }
        if (t == "watch")
        {
            if (await WatchAsync(conn, msg, now) is { } error) conn.SendText($$"""{"t":"err","code":"{{error}}"}""");
            return;
        }
        // the site was updated since this device connected, or it is on a version kept for a store build and opens a room
        // of its own: it moves on before it takes a new seat
        if (t is "create" or "join" or "find" && (!CanFind(conn) || (t == "create" && conn.Moves == Moves.Any && !IsCurrent(conn))))
        {
            SendOld(conn, conn.Moves == Moves.Any && t != "create" ? await HeadedForAsync(conn, t == "find" ? t : Str(msg, "code")) : Version.Current);
            return;
        }

        switch (t)
        {
            case "hello": return;
            case "create": await CreateAsync(conn, Str(msg, "party"), Str(msg, "name"), Flag(msg, "nearby") ?? true, now, msg); return;
            case "join":
                var code = msg.TryGetProperty("code", out var cdp) && cdp.ValueKind == JsonValueKind.String ? cdp.GetString() : null;
                await JoinAsync(conn, code, Str(msg, "name"), now, msg);
                return;
            case "find":
                if (conn.Moves == Moves.Any && Flag(msg, "stay") == true)   // it could not load a kept version: no more of those
                {
                    conn.Moves = Moves.Current;
                    if (!IsCurrent(conn)) { SendOld(conn, Version.Current); return; }
                }
                await FindAsync(conn, now);
                return;
            case "leave": await LeaveCurrentAsync(id, now); return;
        }

        if (!MemberOf.TryGetValue(id, out var room)) { conn.SendText("""{"t":"err","code":"no_room"}"""); return; }
        await WithRoom(room, async r =>
        {
            if (r.Find(id)?.Conn != conn) return;
            r.Touch(id, now);
            var driver = r.DriverOn(id, Str(msg, "local"));
            switch (t)
            {
                case "local": r.LocalDriver(conn, msg, now); break;
                case "honk": r.Honk(id, now); break;
                case "highlight": r.HighlightTrack(id, Str(msg, "id")); break;
                case "back": r.Back(id); break;
                case "screen": r.SetScreen(id, Str(msg, "id"), Str(msg, "racer"), Str(msg, "kind")); break;
                case "racer": if (driver.HasValue) r.SetRacer(driver.Value, Str(msg, "id")); break;
                case "name": r.SetName(id, msg.TryGetProperty("name", out var nm) ? nm : default); break;
                case "rules": r.SetRules(id, msg.TryGetProperty("rules", out var rl) ? rl : default); break;
                case "shareRace": r.ShareRace(id, msg, now); break;
                case "soloDone": r.SoloDone(id, now); break;
                case "soloTrack": r.SoloTrack(id, Str(msg, "id")); break;
                case "soloStatus": r.SoloStatus(id, msg); break;
                case "start": r.Start(id, now, Flag(msg, "solo") == true); break;
                case "track": if (driver.HasValue) await r.PickTrackAsync(driver.Value, Str(msg, "id"), now, Str(msg, "pick"), Flag(msg, "solo") == true); break;
                case "ready": await r.ReadyAsync(id, now, Flag(msg, "replay") == true, Flag(msg, "solo") == true); break;
                case "loaded": r.SendKarts(id, True(msg, "showing"), True(msg, "hints")); break;
                case "away":
                    if (msg.TryGetProperty("on", out var on) && on.ValueKind is JsonValueKind.True or JsonValueKind.False) r.SetAway(id, on.GetBoolean());
                    else conn.SendText("""{"t":"err","code":"bad"}""");
                    break;
                case "ev":
                    if (msg.TryGetProperty("e", out var e)) r.RelayEvent(id, e);
                    break;
                case "finish":
                    if (msg.TryGetProperty("slot", out var sp) && sp.ValueKind == JsonValueKind.Number && sp.TryGetInt32(out var slot) &&
                        msg.TryGetProperty("time", out var tm) && tm.ValueKind == JsonValueKind.Number && tm.TryGetDouble(out var time))
                        await r.FinishAsync(id, slot, time, now);
                    else conn.SendText("""{"t":"err","code":"bad"}""");
                    break;
                default: conn.SendText("""{"t":"err","code":"bad"}"""); break;
            }
        });
    }

    internal static bool? Flag(JsonElement msg, string name) =>
        msg.ValueKind == JsonValueKind.Object && msg.TryGetProperty(name, out var p) && p.ValueKind is JsonValueKind.True or JsonValueKind.False ? p.GetBoolean() : null;

    static bool True(JsonElement msg, string name) => msg.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.True;

    internal static string? Str(JsonElement msg, string name) =>
        msg.ValueKind == JsonValueKind.Object && msg.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;

    bool IsCurrent(Connection c) => Version.Current is not { } now || now == c.Version;
    bool CanFind(Connection c) => Version.Runs(c.Version) && (c.Moves != Moves.Current || IsCurrent(c));

    /// <summary>Tells a device that it needs another race version, and where it is when that is not the site itself.</summary>
    public void SendOld(Connection c, string? race) => c.SendText(race != null && race != Version.Current && Version.Kept.ContainsKey(race)
        ? $$"""{"t":"old","race":"{{race}}","at":"/v/{{race}}/"}""" : $$"""{"t":"old","race":"{{Version.Current}}"}""");

    /// <summary>The version a device needs for where it is going (a room's code, or "find"), so that it changes once and not twice.</summary>
    async Task<string?> HeadedForAsync(Connection conn, string? to)
    {
        Room? room = null;
        if (to == "find") room = await ChooseAsync(conn);
        else if (to != null) Rooms.TryGetValue(to.Trim().ToUpperInvariant(), out room);
        string? runs = null;
        if (room != null) await WithRoom(room, r => { runs = r.Version; return Task.CompletedTask; });
        return runs ?? Version.Current;
    }

    // ---------- rooms ----------

    public static async Task WithRoom(Room room, Func<Room, Task> action)
    {
        await room.Gate.WaitAsync();
        try { await action(room); }
        finally { room.Gate.Release(); }
    }

    async Task LeaveCurrentAsync(Guid id, long now)
    {
        if (MemberOf.TryGetValue(id, out var room)) await WithRoom(room, r => r.LeaveAsync(id, now));
    }

    Room? NewRoom(bool isPublic, long now, string? party = null, Guid? partyBy = null, bool unified = false)
    {
        if (Rooms.Count >= Settings.Current.MaxRooms) return null;
        for (int tries = 0; tries < 1000; tries++)
        {
            var code = string.Create(4, 0, (span, _) =>
            {
                for (int i = 0; i < span.Length; i++) span[i] = Wire.RoomCodeLetters[Random.Shared.Next(Wire.RoomCodeLetters.Length)];
            });
            var room = new Room(code, isPublic, this, now) { Unified = !isPublic && unified, Party = party, PartyBy = party == null ? null : partyBy };
            room.Setup();
            lock (_codeGate) if (!_controllerCodes.Contains(code) && Rooms.TryAdd(code, room)) return room;
        }
        return null;
    }

    /// <summary>The rooms one player may have open for parties at a time. More than anyone needs: only a script makes them.</summary>
    const int PartiesPerPlayer = 5;

    async Task CreateAsync(Connection conn, string? party, string? name, bool nearby, long now, JsonElement msg)
    {
        // Everyone in a party that Apple's Games app began comes with the same code: the first opens the room, the rest join it.
        if (party != null && !(PartyCode().IsMatch(party) && party.Length % 2 == 1 && party[party.Length / 2] == '-')) party = null;
        if (party == null) { await OpenAsync(conn, null, name, nearby, now, msg); return; }
        await _partyGate.WaitAsync();
        try
        {
            if (Rooms.Values.FirstOrDefault(r => r.Party == party && !r.Closed) is { } open) await JoinAsync(conn, open.Code, name, now, msg);
            else if (Rooms.Values.Count(r => r.PartyBy == conn.PlayerId) >= PartiesPerPlayer) conn.SendText("""{"t":"err","code":"rate"}""");
            else await OpenAsync(conn, party, name, nearby, now, msg);
        }
        finally { _partyGate.Release(); }
    }

    async Task OpenAsync(Connection conn, string? party, string? name, bool nearby, long now, JsonElement msg)
    {
        await LeaveCurrentAsync(conn.PlayerId, now);
        var room = NewRoom(false, now, party, conn.PlayerId, Flag(msg, "unified") == true);
        if (room == null) { conn.SendText("""{"t":"err","code":"full"}"""); return; }
        Log.LogInformation("Room {Room} created by {PlayerId}", room.Code, conn.PlayerId);
        await WithRoom(room, r =>
        {
            r.Rules.Nearby = !r.Unified && nearby;   // unified devices opt in individually with near.show
            r.Join(conn.Player, conn, now, name, request: msg);
            return Task.CompletedTask;
        });
    }

    readonly SemaphoreSlim _partyGate = new(1, 1);
    /// <summary>The two halves (equal, checked above) are of Apple's letters and digits.</summary>
    [GeneratedRegex("^[0-9CFGHJMPQRVWX]{2,6}-[0-9CFGHJMPQRVWX]{2,6}$")]
    private static partial Regex PartyCode();

    async Task JoinAsync(Connection conn, string? code, string? name, long now, JsonElement msg)
    {
        code = code?.Trim().ToUpperInvariant();
        if (code == null || !Rooms.TryGetValue(code, out var room)) { conn.SendText("""{"t":"err","code":"no_room"}"""); return; }
        string? err = null;
        await WithRoom(room, r => { err = r.Admission(conn, msg, now, out _); return Task.CompletedTask; });   // asked first, so nobody loses their own room over it
        if (err == null)
        {
            if (MemberOf.TryGetValue(conn.PlayerId, out var current) && current != room) await LeaveCurrentAsync(conn.PlayerId, now);
            await WithRoom(room, r => { err = r.Join(conn.Player, conn, now, name, request: msg); return Task.CompletedTask; });
        }
        if (err == "version" && !conn.SaidMoves) err = "no_room";   // a page from before this code would say nothing at all
        if (err != null) conn.SendText($$"""{"t":"err","code":"{{err}}"}""");
    }

    async Task<string?> WatchAsync(Connection c, JsonElement msg, long now)
    {
        string? error = "no_race";
        MemberOf.TryGetValue(c.PlayerId, out var current);
        // Only a browser which asked for this can move. No seat, reservation or room
        // change: the page on the retained version must ask to watch in its own right.
        bool follow = current == null && c.Moves == Moves.Any && Flag(msg, "follow") == true;
        string? Hint(Room room) => follow && room.WatchVersion is { } race && race != Version.Current && Version.Kept.ContainsKey(race)
            ? JsonSerializer.Serialize(new { t = "watchMove", code = room.Code, race }, RoomView.Json) : null;
        if (msg.TryGetProperty("code", out _))
        {
            if (Str(msg, "code")?.Trim().ToUpperInvariant() is not { } code || !Rooms.TryGetValue(code, out var room)) return "no_room";
            if (current != null && current != room) return "bad";
            await WithRoom(room, async r =>
            {
                error = await r.WatchAsync(c, now, msg);
                if (error == "version" && Hint(r) is { } hint) { c.SendText(hint); error = null; }
            });
            return error;
        }
        if (current != null) return "bad";
        // No code discovers only live public races. Room capacity applies to drivers alone.
        string? fallback = null;
        foreach (var room in Rooms.Values.Where(r => r.IsPublic))
        {
            await WithRoom(room, async r =>
            {
                if (r.Phase != Phase.Race || !r.Members.Any(m => r.Playing(m, now) && m.Conn!.IsActive(now))) return;
                if (r.RacingOn(c)) error = await r.WatchAsync(c, now);
                else fallback ??= Hint(r);   // prefer a race already on the viewer's version
            });
            if (error == null) return null;
        }
        if (fallback != null) { c.SendText(fallback); return null; }
        return "no_race";
    }

    /// <summary>
    /// The open public room this device should join, or null for a new one: prefer racing over watching within a version,
    /// then the closest average rating. Store players get company without breaking up a group that is racing together, and others
    /// change version only for a store player who is alone, or when there is nobody else to race
    /// (docs/native/offline-updates.md, "Where Find a Race leads").
    /// </summary>
    async Task<Room?> ChooseAsync(Connection conn)
    {
        long now = Clock.Now;
        Room? best = null;
        (int Kind, bool Watching, int People, double Gap) bestAt = default;
        foreach (var room in Rooms.Values.Where(r => r.IsPublic))
        {
            await WithRoom(room, r =>
            {
                if (r.Closed || r.Members.Count >= r.Capacity || !r.Members.Any(m => m.Conn?.IsActive(now) == true) || !r.CanSeat(conn)) return Task.CompletedTask;
                // A race that began before an update can be neither raced nor watched by a device that has it.
                if (r.Phase == Phase.Race && r.Version != r.WatchVersion) return Task.CompletedTask;
                bool current = r.Version == Version.Current, alone = r.Company(now) == 1;
                int kind = conn.Moves == Moves.None
                    ? r.Version is not { } target || r.RunsOn(conn, target) ? 0 : r.Phase == Phase.Lobby ? 1 : alone ? 2 : -1
                    : !current && alone && r.Phase != Phase.Race ? 0 : current ? 1 : 2;
                if (kind < 0) return Task.CompletedTask;
                var at = (kind, r.Phase == Phase.Race, conn.Moves == Moves.None && kind == 1 ? r.Company(now) : 0, Math.Abs(r.Members.Average(m => m.Player.Ordinal) - conn.Player.Ordinal));
                if (best == null || at.CompareTo(bestAt) < 0) { best = r; bestAt = at; }
                return Task.CompletedTask;
            });
        }
        return best;
    }

    /// <summary>Joins the public room chosen for this device, or opens a new one.</summary>
    async Task FindAsync(Connection conn, long now)
    {
        await _findGate.WaitAsync();
        try
        {
            if (MemberOf.TryGetValue(conn.PlayerId, out var current))
            {
                string? kept = "private";
                if (current.IsPublic) await WithRoom(current, r => { kept = r.Join(conn.Player, conn, now); return Task.CompletedTask; });
                if (kept == null) return;
                await LeaveCurrentAsync(conn.PlayerId, now);
            }
            string? err = "full";
            if (await ChooseAsync(conn) is { } best) await WithRoom(best, r => { err = r.Join(conn.Player, conn, now, finding: true); return Task.CompletedTask; });
            if (err != null)
            {
                var room = NewRoom(true, now);
                if (room == null) { conn.SendText("""{"t":"err","code":"full"}"""); return; }
                Log.LogInformation("Public room {Room} opened", room.Code);
                await WithRoom(room, r => { err = r.Join(conn.Player, conn, now, finding: true); return Task.CompletedTask; });
            }
        }
        finally { _findGate.Release(); }
    }

    public async Task UpdateHandleAsync(Guid id, int title, int number)
    {
        if (Connections.TryGetValue(id, out var c)) { c.Player.HandleTitle = title; c.Player.HandleNumber = number; }
        if (MemberOf.TryGetValue(id, out var room)) await WithRoom(room, r => { r.UpdateHandle(id, title, number); return Task.CompletedTask; });
    }

    public void Kick(Guid id)
    {
        if (Connections.TryGetValue(id, out var c)) c.Close(WebSocketCloseStatus.PolicyViolation, "banned");
    }

    /// <summary>The player no longer exists: out of any room, and the connection closed.</summary>
    public async Task ForgetAsync(Guid id)
    {
        await LeaveCurrentAsync(id, Clock.Now);
        if (Connections.TryGetValue(id, out var c)) c.Close(WebSocketCloseStatus.NormalClosure, "deleted");
    }

    // Online and the public lobby see counts of *other* players only. Count each player's one live connection,
    // never the seats held for reconnects or the karts a device drives. Only public rooms contribute a phase.
    async Task TellPresenceAsync(long now)
    {
        int online = 0, waiting = 0, racing = 0, searching = 0;
        var active = Connections.Values.Where(c => c.Watching == null && c.IsActive(now))
            .Select(c => (Player: c, Room: MemberOf.GetValueOrDefault(c.PlayerId))).ToArray();
        var free = active.Where(x => x.Room == null && CanFind(x.Player)).Select(x => x.Player).ToArray();
        List<(Connection Recipient, bool InLobby, int Available, bool Searching)> looking = [];
        foreach (var (c, room) in active)
        {
            if (room == null)
            {
                online++;
                // Two store builds must agree. A web client can load either version.
                int available = !CanFind(c) ? 0 : Version.Current == null || c.Moves == Moves.Any
                    ? free.Length - 1 : free.Count(other => other != c && (other.Moves == Moves.Any || other.Version == c.Version ||
                        (c.Moves == Moves.None && other.Moves == Moves.None && Version.Compatible(other.Version, c.Version))));
                looking.Add((c, false, available, false));
                continue;
            }
            await WithRoom(room, r =>
            {
                if (r.Find(c.PlayerId) is not { } m || m.Conn != c || !r.Playing(m, now)) return Task.CompletedTask;
                online++;
                if (r.IsPublic)
                {
                    if (r.Phase is Phase.Lobby or Phase.Track) waiting++;
                    if (r.Phase == Phase.Race) racing++;
                    if (r.Phase == Phase.Lobby)
                    {
                        if (r.MeasuringWait) searching++;
                        int available = r.Members.Count >= r.Capacity ? 0 : free.Count(r.CanSeat);
                        looking.Add((c, true, available, r.MeasuringWait));
                    }
                }
                return Task.CompletedTask;
            });
        }
        var recent = RivalWaits.Read(now);
        foreach (var (c, inLobby, available, ownSearch) in looking)
            c.SendPresence(online - 1, waiting - (inLobby ? 1 : 0), racing, available,
                recent.Estimate(searching - (ownSearch ? 1 : 0)), recent.Samples, now);
    }

    long _nextPresence;
    public async Task TickAsync()
    {
        bool updated = Version.Refresh();
        foreach (var room in Rooms.Values)
        {
            try { await WithRoom(room, r => { if (updated) r.TellStale(Clock.Now); return r.TickAsync(Clock.Now); }); }
            catch (Exception e) { Log.LogError(e, "Tick failed for room {Room}", room.Code); }
        }
        long now = Clock.Now;
        if (!Draining && now >= _nextPresence)
        {
            _nextPresence = now + 1000;
            try { await TellPresenceAsync(now); }
            catch (Exception e) { Log.LogError(e, "Player count failed"); }
        }
    }
}

/// <summary>Recent first rival waits, with no room or player identifiers. Discarded on restart.</summary>
internal sealed class RivalWaitHistory
{
    const long WindowMs = 30 * 60_000;
    readonly Lock _gate = new();
    readonly List<(long At, long? WaitMs)> _outcomes = [];

    internal void Record(long now, long? waitMs)
    {
        lock (_gate) _outcomes.Add((now, waitMs));
    }

    internal readonly record struct Summary(int Samples, int Unmatched, int MedianSeconds)
    {
        // A handful of fast matches can give the wrong impression if most people never found a rival.
        internal int? Estimate(int otherSearches) => Samples >= 3 && Samples > Unmatched + otherSearches ? MedianSeconds : null;
    }

    internal Summary Read(long now)
    {
        lock (_gate)
        {
            _outcomes.RemoveAll(x => now - x.At >= WindowMs);
            var waits = _outcomes.Where(x => x.WaitMs.HasValue).Select(x => x.WaitMs!.Value).Order().ToArray();
            int n = waits.Length;
            int median = n == 0 ? 0 : Math.Max(1, (int)Math.Round((waits[(n - 1) / 2] + waits[n / 2]) / 2000.0, MidpointRounding.AwayFromZero));
            return new(n, _outcomes.Count - n, median);
        }
    }
}

/// <summary>Advances any room whose timer has run out, and notices silent devices.</summary>
public sealed class RoomTicker(RoomManager rooms) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(100));
        while (await timer.WaitForNextTickAsync(ct)) await rooms.TickAsync();
    }
}

/// <summary>
/// A graceful restart. Shutdown begins when the host signals ApplicationStopping (SIGINT from systemd), before the web
/// server stops, so the drain runs while sockets are still open; StopAsync then waits for it. Registered after
/// <see cref="RoomTicker"/>, so it stops first and the ticker keeps ending races while it waits.
/// </summary>
public sealed class ShutdownDrain(RoomManager rooms, IHostApplicationLifetime lifetime) : IHostedService
{
    public Task StartAsync(CancellationToken ct)
    {
        lifetime.ApplicationStopping.Register(() => rooms.DrainAsync());
        return Task.CompletedTask;
    }

    public async Task StopAsync(CancellationToken ct)
    {
        try { await rooms.DrainAsync().WaitAsync(ct); }
        catch (OperationCanceledException) { }
    }
}
