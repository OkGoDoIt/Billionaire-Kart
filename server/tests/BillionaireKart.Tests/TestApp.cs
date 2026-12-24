using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using BillionaireKart.Server.Settings;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace BillionaireKart.Tests;

/// <summary>One app for the whole run, on a fresh database of its own, with timers made tiny through the settings service.</summary>
public sealed class TestApp : IAsyncLifetime
{
    /// <summary>Each test process owns its database, including concurrent runs from the same checkout.</summary>
    public static readonly string Database = $"billionaire_kart_test_{Guid.NewGuid():N}";
    /// <summary>BK_TEST_PG names the database server (CI: "Host=localhost;Username=postgres;Password=postgres"); a developer machine needs nothing.</summary>
    static readonly string Server = Environment.GetEnvironmentVariable("BK_TEST_PG") is { Length: > 0 } s ? s.TrimEnd(';') : "Host=localhost";
    public static readonly string ConnectionString = $"{Server};Database={Database}";
    public const string AdminToken = "test-admin-token";
    public const string Origin = "http://game.test";

    // One authenticated session per fixture. Test the sign-in form separately without
    // consuming a new login attempt for every page exercised on the same test server.
    Task<HttpClient>? admin;
    public Task<HttpClient> Admin => admin ??= AdminTests.SignedIn(this);

    public WebApplicationFactory<Program> Factory { get; private set; } = null!;

    /// <summary>Fast timers for tests. Each test starts from these plus its own changes.</summary>
    public static readonly Dictionary<string, string> Fast = new()
    {
        ["TrackPickSeconds"] = "5",
        ["ResultsSeconds"] = "30",
        ["RaceStartLeadSeconds"] = "0.1",
        ["FinishGraceSeconds"] = "30",
        ["RaceMaxSeconds"] = "60",
        ["OwnerSilenceSeconds"] = "5",
        ["SeatHoldSeconds"] = "30",
        ["RoomIdleMinutes"] = "0.01",
        ["PublicWaitSeconds"] = "0.3",
    };

    public async Task InitializeAsync()
    {
        await using (var conn = new NpgsqlConnection($"{Server};Database=postgres"))
        {
            await conn.OpenAsync();
            await using var create = new NpgsqlCommand($"CREATE DATABASE {Database}", conn);
            await create.ExecuteNonQueryAsync();
        }
        Environment.SetEnvironmentVariable("ConnectionStrings__Kart", ConnectionString);
        Environment.SetEnvironmentVariable("Kart__AdminToken", AdminToken);
        Environment.SetEnvironmentVariable("Kart__AllowedOrigins", Origin);
        Environment.SetEnvironmentVariable("Kart__SiteRoot", SiteRoot.FullName);   // no race.txt yet: any version may race
        BillionaireKart.Server.Web.NewPlayerLimit.PerWindow = 10_000;
        BillionaireKart.Server.Rooms.RaceVersion.Every = TimeSpan.FromMilliseconds(50);
        // databases dated far ahead, so the server opens them and never goes looking for newer ones
        var cities = SiteRoot.CreateSubdirectory("cities");
        File.Copy(Path.Combine(AppContext.BaseDirectory, "cities-test.mmdb"), Path.Combine(cities.FullName, "cities-2099-12.mmdb"));
        File.Copy(Path.Combine(AppContext.BaseDirectory, "networks-test.mmdb"), Path.Combine(cities.FullName, "networks-2099-12.mmdb"));
        Environment.SetEnvironmentVariable("Kart__CityDirectory", cities.FullName);
        // Development: migrates on start and allows plain-http cookies.
        Factory = new WebApplicationFactory<Program>();
        _ = Factory.Server;
        await UseSettings();
    }

    public async Task DisposeAsync()
    {
        await Factory.DisposeAsync();
        SiteRoot.Delete(true);
        await using var conn = new NpgsqlConnection($"{Server};Database=postgres");
        await conn.OpenAsync();
        await Drop(conn, Database);
    }

    static async Task Drop(NpgsqlConnection conn, string name)
    {
        await using var drop = new NpgsqlCommand($"DROP DATABASE IF EXISTS {name} WITH (FORCE)", conn);
        await drop.ExecuteNonQueryAsync();
    }

    /// <summary>Another copy of the server, on a database of its own with nothing in it, until it is disposed of.</summary>
    public async Task<Empty> OnEmptyDatabase()
    {
        var name = $"{Database}_empty"; await using var conn = new NpgsqlConnection($"{Server};Database=postgres"); await conn.OpenAsync(); await using (var create = new NpgsqlCommand($"CREATE DATABASE {name}", conn)) await create.ExecuteNonQueryAsync();
        return new(Factory.WithWebHostBuilder(b => b.UseSetting("ConnectionStrings:Kart", $"{Server};Database={name}")), name);
    }
    public sealed record Empty(WebApplicationFactory<Program> Factory, string Name) : IAsyncDisposable
    {
        public async ValueTask DisposeAsync() { await Factory.DisposeAsync(); await using var conn = new NpgsqlConnection($"{Server};Database=postgres"); await conn.OpenAsync(); await Drop(conn, Name); }
    }

    /// <summary>The folder the site would be served from. A deploy is a new race.txt.</summary>
    static readonly DirectoryInfo SiteRoot = Directory.CreateTempSubdirectory("bk-site-");

    /// <summary>The site now serves this race version (null: one that names none) and keeps these for the store builds, and
    /// the server has noticed. A kept version has every track and racer but <see cref="NotKept"/>.</summary>
    public Task Deploy(string? race, params string[] kept) => Deploy(race, false, kept);

    public async Task Deploy(string? race, bool privatePlay, params string[] kept)
    {
        var parent = SiteRoot.CreateSubdirectory("v");
        foreach (var k in kept.Where(k => !Directory.Exists(Path.Combine(parent.FullName, k))))
        {
            var dir = parent.CreateSubdirectory(k);
            foreach (var t in Settings.Current.Tracks.Except(NotKept)) Touch(dir, "src/tracks", t + ".js");
            foreach (var r in Settings.Current.Racers.Except(NotKept)) Touch(dir, "assets/portraits", r + ".webp");
            if (privatePlay) Touch(dir, "src/ui", "private.js");
            Touch(dir, "", "index.html");
            File.WriteAllText(Path.Combine(dir.FullName, "race.txt"), k + "\n");
        }
        foreach (var gone in parent.EnumerateDirectories().Where(d => !kept.Contains(d.Name))) gone.Delete(true);
        var file = Path.Combine(SiteRoot.FullName, "race.txt");
        if (race == null) File.Delete(file);
        else { File.WriteAllText(file + ".new", race + "\n"); File.Move(file + ".new", file, overwrite: true); }
        var version = Factory.Services.GetRequiredService<BillionaireKart.Server.Rooms.RaceVersion>();
        for (int i = 0; i < 100 && !(version.Current == race && version.Kept.Keys.ToHashSet().SetEquals(kept)); i++) await Task.Delay(20);
        Assert.Equal(race, version.Current);
        Assert.Equal(kept.Order(), version.Kept.Keys.Order());
    }
    public static readonly string[] NotKept = ["boring-tunnel", "davos", "murdoch"];
    static void Touch(DirectoryInfo dir, string sub, string name) { var d = sub == "" ? dir : dir.CreateSubdirectory(sub); File.WriteAllText(Path.Combine(d.FullName, name), ""); }
    public static DirectoryInfo Site => SiteRoot;

    public SettingsService Settings => Factory.Services.GetRequiredService<SettingsService>();

    /// <summary>Every setting back to its default, then the fast timers, then <paramref name="changes"/>.</summary>
    public async Task UseSettings(Dictionary<string, string>? changes = null)
    {
        var all = SettingDef.All.ToDictionary(d => d.Key, d => d.Default);
        foreach (var (k, v) in Fast) all[k] = v;
        foreach (var (k, v) in changes ?? []) all[k] = v;
        var errors = await Settings.SaveAsync(all);
        Assert.Empty(errors);
    }

    public HttpClient Http(bool cookies = false, WebApplicationFactory<Program>? factory = null) =>
        (factory ?? Factory).CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = cookies, AllowAutoRedirect = false });

    /// <summary>A new guest: POST /api/session, then a WebSocket that has said hello. <paramref name="factory"/> picks
    /// another app than the shared one (a test that shuts its own server down).</summary>
    public async Task<Gamer> NewGamer(string? cookie = null, WebApplicationFactory<Program>? factory = null, string? race = null, string? move = null, string? from = null)
    {
        var http = Http(factory: factory);
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/session");
        if (cookie != null) req.Headers.Add("Cookie", cookie);
        var res = await http.SendAsync(req);
        res.EnsureSuccessStatusCode();
        var body = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;
        var setCookie = res.Headers.GetValues("Set-Cookie").First(c => c.StartsWith("bk_player="));
        cookie = setCookie.Split(';')[0];
        var g = new Gamer(Guid.Parse(body.GetProperty("id").GetString()!), cookie) { Race = race, Move = move, From = from };
        await g.ConnectAsync(this, factory);
        return g;
    }

    public async Task<WebSocket> OpenSocket(string cookie, string origin = Origin, WebApplicationFactory<Program>? factory = null, string? from = null)
    {
        var server = (factory ?? Factory).Server;
        var client = server.CreateWebSocketClient();
        client.ConfigureRequest = r =>
        {
            r.Headers["Origin"] = origin;
            r.Headers["Cookie"] = cookie;
            if (from != null) r.Headers["X-Forwarded-For"] = from;   // what nginx adds
        };
        return await client.ConnectAsync(new Uri(server.BaseAddress, "/ws"), CancellationToken.None);
    }
}

[CollectionDefinition("app")]
public sealed class AppCollection : ICollectionFixture<TestApp>;

/// <summary>A test player with one socket. Incoming frames are queued; Next* waits for a matching one and drops the rest.</summary>
public sealed class Gamer(Guid id, string cookie) : IAsyncDisposable
{
    public Guid Id { get; } = id;
    public string Cookie { get; } = cookie;
    /// <summary>The race version this device's copy of the game reports (null: a page from before race versions).</summary>
    public string? Race { get; init; }
    /// <summary>Which other versions it says it can load (null: a page that does not say).</summary>
    public string? Move { get; init; }
    /// <summary>The network address it connects from.</summary>
    public string? From { get; set; }
    public WebSocket Ws { get; private set; } = null!;
    public WebSocketCloseStatus? CloseStatus { get; private set; }
    public JsonElement LastRoom { get; private set; }

    readonly Channel<(string? Text, byte[]? Binary)> _inbox = Channel.CreateUnbounded<(string?, byte[]?)>();
    readonly CancellationTokenSource _cts = new();
    Task? _keepAlive;

    public async Task ConnectAsync(TestApp app, WebApplicationFactory<Program>? factory = null)
    {
        Ws = await app.OpenSocket(Cookie, factory: factory, from: From);
        _ = Task.Run(ReceiveLoop);
        if (Race == null) await Send(new { t = "hello", proto = 1, build = "test" });
        else if (Move == null) await Send(new { t = "hello", proto = 1, build = "test", race = Race });
        else await Send(new { t = "hello", proto = 1, build = "test", race = Race, move = Move });
        var w = await Next("welcome");
        Assert.Equal(Id.ToString(), w.GetProperty("you").GetString());
    }

    async Task ReceiveLoop()
    {
        var buf = new byte[64 * 1024];
        try
        {
            while (Ws.State == WebSocketState.Open)
            {
                var ms = new MemoryStream();
                WebSocketReceiveResult r;
                do
                {
                    r = await Ws.ReceiveAsync(buf, _cts.Token);
                    if (r.MessageType == WebSocketMessageType.Close) { CloseStatus = r.CloseStatus; _inbox.Writer.TryComplete(); return; }
                    ms.Write(buf, 0, r.Count);
                } while (!r.EndOfMessage);
                if (r.MessageType == WebSocketMessageType.Text) _inbox.Writer.TryWrite((Encoding.UTF8.GetString(ms.ToArray()), null));
                else _inbox.Writer.TryWrite((null, ms.ToArray()));
            }
        }
        catch { }
        _inbox.Writer.TryComplete();
    }

    /// <summary>Both friends vote for the same track to guarantee a particular race.</summary>
    public async Task StartWithVote(Gamer other, string track = "davos")
    {
        await Send(new { t = "start" });
        await other.Room(r => r.Str("phase") == "track");
        await Send(new { t = "track", id = track });
        await other.Send(new { t = "track", id = track });
    }

    public Task Send(object msg) => SendRaw(JsonSerializer.Serialize(msg));

    public Task SendRaw(string text) =>
        Ws.SendAsync(Encoding.UTF8.GetBytes(text), WebSocketMessageType.Text, true, CancellationToken.None);

    public Task SendBinary(byte[] data) => Ws.SendAsync(data, WebSocketMessageType.Binary, true, CancellationToken.None);

    /// <summary>The same player on a new page that says whether it drives its karts (docs/online-protocol.md, "Ownership").</summary>
    public async Task<Gamer> NewPage(TestApp app, bool drive, bool clearName = false)
    {
        var g = new Gamer(Id, Cookie) { Ws = await app.OpenSocket(Cookie) };
        _ = Task.Run(g.ReceiveLoop);
        await g.Send(new { t = "hello", proto = 1, build = "test", drive, clearName });
        await g.Next("welcome");
        return g;
    }

    public static byte[] Snapshot(int slot, uint step, float distance)
    {
        var b = new byte[18];
        b[0] = 1;
        b[1] = (byte)slot;
        BitConverter.TryWriteBytes(b.AsSpan(2), step);
        BitConverter.TryWriteBytes(b.AsSpan(6), distance);
        b[10] = 0xAB;
        return b;
    }

    /// <summary>The next text message of type <paramref name="t"/> that matches.</summary>
    public async Task<JsonElement> Next(string t, Func<JsonElement, bool>? match = null, double seconds = 5)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(seconds));
        try
        {
            while (true)
            {
                var (text, _) = await _inbox.Reader.ReadAsync(cts.Token);
                if (text == null) continue;
                var msg = JsonDocument.Parse(text).RootElement;
                var type = msg.GetProperty("t").GetString();
                if (type == "room") LastRoom = msg.GetProperty("room");
                if (type == t && (match == null || match(msg))) return msg;
            }
        }
        catch (OperationCanceledException) { throw new TimeoutException($"No '{t}' message for player {Id} within {seconds} s"); }
        catch (ChannelClosedException) { throw new InvalidOperationException($"Socket closed while waiting for '{t}' (status {CloseStatus})"); }
    }

    /// <summary>The next room state that matches.</summary>
    public async Task<JsonElement> Room(Func<JsonElement, bool> match, double seconds = 5) =>
        (await Next("room", m => match(m.GetProperty("room")), seconds)).GetProperty("room");

    public async Task<byte[]> NextBinary(double seconds = 3)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(seconds));
        while (true)
        {
            var (_, bin) = await _inbox.Reader.ReadAsync(cts.Token);
            if (bin != null) return bin;
        }
    }

    /// <summary>True when nothing matching arrives within the wait (other frames are dropped).</summary>
    public async Task<bool> Quiet(Func<(string? Text, byte[]? Binary), bool> match, double seconds = 0.4)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(seconds));
        try
        {
            while (true)
            {
                var item = await _inbox.Reader.ReadAsync(cts.Token);
                if (item.Text != null && item.Text.Contains("\"t\":\"room\"")) LastRoom = JsonDocument.Parse(item.Text).RootElement.GetProperty("room");
                if (match(item)) return false;
            }
        }
        catch (OperationCanceledException) { return true; }
    }

    /// <summary>Sends a ping every 100 ms so the server sees this device as alive.</summary>
    public void KeepAlive()
    {
        _keepAlive ??= Task.Run(async () =>
        {
            while (!_cts.IsCancellationRequested && Ws.State == WebSocketState.Open)
            {
                try { await Send(new { t = "ping", c = 1 }); } catch { return; }
                await Task.Delay(100);
            }
        });
    }

    /// <summary>Drops the connection without saying goodbye.</summary>
    public void Abort()
    {
        _cts.Cancel();
        Ws.Abort();
    }

    public async ValueTask DisposeAsync()
    {
        try
        {
            if (Ws.State == WebSocketState.Open)
            {
                await Send(new { t = "leave" });
                _cts.CancelAfter(TimeSpan.FromSeconds(1));
                await Ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "", CancellationToken.None);
            }
        }
        catch { }
        _cts.Cancel();
        Ws.Dispose();
    }
}

public static class Json
{
    public static string? Str(this JsonElement e, string name) => e.GetProperty(name).ValueKind == JsonValueKind.Null ? null : e.GetProperty(name).GetString();
    public static int Int(this JsonElement e, string name) => e.GetProperty(name).GetInt32();
    public static IEnumerable<JsonElement> Arr(this JsonElement e, string name) => e.GetProperty(name).EnumerateArray();
    public static JsonElement MemberOf(this JsonElement room, Guid id) => room.Arr("members").First(m => m.Str("id") == id.ToString());
    public static JsonElement SlotOf(this JsonElement room, Guid id) => room.GetProperty("race").Arr("slots").First(s => s.Str("member") == id.ToString());
    public static bool IsNull(this JsonElement e, string name) => e.GetProperty(name).ValueKind == JsonValueKind.Null;
}
