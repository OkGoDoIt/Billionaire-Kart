using System.Net;
using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text.Json;

namespace BillionaireKart.Tests;

/// <summary>Everyone in a race runs the same race version, whatever is deployed meanwhile (docs/native/offline-updates.md,
/// the state table), and the native apps can play from their own origins.</summary>
[Collection("app")]
public sealed class VersionTests(TestApp app) : IAsyncLifetime
{
    const string A = "aaaaaaaaaaaaaa", B = "bbbbbbbbbbbbbb";

    public async Task InitializeAsync() { await app.UseSettings(new() { ["UpdateWaitSeconds"] = "3" }); await app.Deploy(A); }
    public Task DisposeAsync() => app.Deploy(null);

    /// <summary>The same player, seat, and cookie, with another copy of the game.</summary>
    async Task<Gamer> Back(Gamer g, string race) { g.Abort(); return await app.NewGamer(g.Cookie, race: race); }

    /// <summary>A device whose hello is turned away: what it is told, and that the socket then closes.</summary>
    async Task<string?> TurnedAway(string? race, string current = A)
    {
        await using var player = await app.NewGamer(race: current);
        using var ws = await app.OpenSocket(player.Cookie);
        object hello = race == null ? new { t = "hello", proto = 1 } : new { t = "hello", proto = 1, race };
        await ws.SendAsync(JsonSerializer.SerializeToUtf8Bytes(hello), WebSocketMessageType.Text, true, default);
        var buf = new byte[1024];
        using var cts = new CancellationTokenSource(5000);
        var r = await ws.ReceiveAsync(buf, cts.Token);
        var msg = JsonDocument.Parse(buf.AsMemory(0, r.Count)).RootElement;
        Assert.Equal("old", msg.Str("t"));
        Assert.Equal(WebSocketMessageType.Close, (await ws.ReceiveAsync(buf, cts.Token)).MessageType);
        return msg.Str("race");
    }

    static bool IsOld((string? Text, byte[]? Binary) f) => f.Text?.Contains("\"t\":\"old\"") == true;

    [Fact]
    public async Task Only_the_version_the_site_serves_gets_in()
    {
        await using var current = await app.NewGamer(race: A);
        Assert.Equal(A, JsonDocument.Parse(await app.Http().GetStringAsync("/healthz")).RootElement.Str("race"));
        Assert.Equal(A, await TurnedAway(B));
        Assert.Equal(A, await TurnedAway(null));   // a page from before race versions: it reloads itself on "old"

        // a tab left open across a deploy is told when it asks for a seat, and keeps its connection
        await app.Deploy(B);
        foreach (object ask in new object[] { new { t = "find" }, new { t = "create" }, new { t = "join", code = "BCDF" } })
        {
            await current.Send(ask);
            Assert.Equal(B, (await current.Next("old")).Str("race"));
        }
        // rolled back: the same device is current again
        await app.Deploy(A);
        await current.Send(new { t = "create" });
        await current.Room(r => r.Str("phase") == "lobby");

        // a site from before race versions: everyone, as before
        await app.Deploy(null);
        await using var legacy = await app.NewGamer();
        await using var other = await app.NewGamer(race: B);
    }

    [Fact]
    public async Task A_deploy_in_the_lobby_moves_everyone_and_the_room_waits()
    {
        var host = await app.NewGamer(race: A);
        var friend = await app.NewGamer(race: A);
        await host.Send(new { t = "create" });
        var code = (await host.Room(_ => true)).Str("code");
        await friend.Send(new { t = "join", code });
        await host.Send(new { t = "racer", id = "elon" });
        await friend.Send(new { t = "racer", id = "sam" });
        await host.Room(r => r.Arr("members").Count(m => m.Str("racer") != null) == 2);
        await host.Send(new { t = "start" });
        await host.Room(r => r.Str("phase") == "track");

        await app.Deploy(B);
        Assert.Equal(B, (await host.Next("old")).Str("race"));
        await friend.Next("old");

        // the host is back first: no race starts without the friend, whose picture of the room says "reconnecting"
        host = await Back(host, B);
        var room = await host.Room(r => r.MemberOf(host.Id).GetProperty("connected").GetBoolean());
        Assert.Equal(host.Id.ToString(), room.Str("host"));
        Assert.Equal("elon", room.MemberOf(host.Id).Str("racer"));
        Assert.False(room.MemberOf(friend.Id).GetProperty("connected").GetBoolean());
        await host.Send(new { t = "track", id = "davos" });
        Assert.True(await host.Quiet(f => f.Text?.Contains("\"phase\":\"race\"") == true, 1));
        friend = await Back(friend, B);
        await friend.Send(new { t = "track", id = "davos" });
        room = await host.Room(r => r.Str("phase") == "race");
        Assert.Equal(2, room.GetProperty("race").Arr("slots").Count(s => s.Str("member") != null));
        await host.DisposeAsync(); await friend.DisposeAsync();
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task An_older_store_guest_waits_to_move_the_room_until_the_local_driver_finishes_or_leaves(bool leave)
    {
        await app.Deploy(A, privatePlay: true, B);
        await using var driver = await app.NewGamer(race: A, move: "any");
        await using var store = await app.NewGamer(race: B, move: "none");
        await driver.Send(new { t = "create", unified = true });
        var code = (await driver.Room(_ => true)).Str("code");
        await driver.Send(new { t = "start" });
        await driver.Send(new { t = "track", id = "davos", solo = true });
        await driver.Next("solo");
        await store.Send(new { t = "join", code, name = "Maya" });
        var held = await store.Room(_ => true);
        Assert.True(held.GetProperty("watching").GetBoolean());
        Assert.True(held.GetProperty("full").GetBoolean());
        Assert.True(held.GetProperty("queued").GetBoolean());
        var progress = await driver.Room(r => r.Int("queuedCount") == 1);
        Assert.Single(progress.Arr("members"));
        Assert.False(progress.GetProperty("full").GetBoolean());
        await driver.Send(new { t = "soloStatus", lap = 2, laps = 3, paused = false });
        await store.Room(r => !r.IsNull("solo") && r.GetProperty("solo").Int("lap") == 2);
        await driver.Send(new { t = leave ? "leave" : "soloDone" });
        var room = await store.Room(r => !r.GetProperty("watching").GetBoolean());
        Assert.True(room.IsNull("solo"));
        Assert.Equal("Maya", room.MemberOf(store.Id).Str("name"));
        Assert.Equal(0, room.Int("queuedCount"));
        Assert.Equal(leave ? 1 : 2, room.Arr("members").Count());
        if (leave) Assert.Equal(store.Id.ToString(), room.Str("host"));
        else Assert.Equal(B, (await driver.Next("old")).Str("race"));
    }

    [Fact]
    public async Task A_local_driver_keeps_racing_through_an_update_then_rejoins_the_new_version()
    {
        await using var first = await app.NewGamer(race: A);
        await first.Send(new { t = "create", unified = true });
        var code = (await first.Room(_ => true)).Str("code");
        await first.Send(new { t = "start" });
        await first.Send(new { t = "track", id = "davos", solo = true });
        await first.Next("solo");
        await app.Deploy(B);
        await using var guest = await app.NewGamer(race: B);
        await guest.Send(new { t = "join", code });
        var waiting = await guest.Room(r => !r.IsNull("solo"));
        Assert.True(waiting.MemberOf(first.Id).GetProperty("connected").GetBoolean());
        Assert.True(await first.Quiet(IsOld, 0.2));

        await using var back = await Back(first, A);
        await back.Room(r => !r.IsNull("solo"));
        await back.Send(new { t = "soloDone" });
        Assert.Equal(B, (await back.Next("old")).Str("race"));
        await using var updated = await Back(back, B);
        var joined = await updated.Room(r => r.IsNull("solo") && r.Arr("members").All(m => m.GetProperty("connected").GetBoolean()));
        Assert.Equal(code, joined.Str("code"));
        Assert.Equal(2, joined.Arr("members").Count());
    }

    [Fact]
    public async Task The_room_goes_on_without_someone_who_never_comes_back()
    {
        await app.UseSettings(new() { ["UpdateWaitSeconds"] = "0.5", ["TrackPickSeconds"] = "0.2" });
        var host = await app.NewGamer(race: A);
        await using var friend = await app.NewGamer(race: A);
        await host.Send(new { t = "create" });
        var code = (await host.Room(_ => true)).Str("code");
        await friend.Send(new { t = "join", code });
        await host.Send(new { t = "racer", id = "elon" });
        await friend.Send(new { t = "racer", id = "sam" });
        await app.Deploy(B);
        host = await Back(host, B);   // the friend stays connected on the old version
        await host.Room(r => !r.MemberOf(friend.Id).GetProperty("connected").GetBoolean());
        await host.Send(new { t = "start" });
        Assert.Equal("bad", (await host.Next("err")).Str("code"));   // one connected friend cannot start alone
        await using var third = await app.NewGamer(race: B);
        await third.Send(new { t = "join", code });
        await third.Send(new { t = "racer", id = "zuck" });
        await host.Room(r => r.Arr("members").Count(m => m.Str("racer") == "zuck") == 1);
        await host.Send(new { t = "start" });
        var room = await host.Room(r => r.Str("phase") == "race");
        Assert.Equal(2, room.GetProperty("race").Arr("slots").Count(s => s.Str("member") != null));
        Assert.True(room.MemberOf(friend.Id).GetProperty("spectating").GetBoolean());
        await host.DisposeAsync();
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task Private_direct_starts_wait_for_a_version_move_only_until_its_deadline(bool cup, bool expired)
    {
        await app.UseSettings(new() { ["UpdateWaitSeconds"] = expired ? "0" : "30" });
        await using var first = await app.NewGamer(race: A);
        await using var second = await app.NewGamer(race: A);
        await first.Send(new { t = "create", unified = true, rules = new { mode = cup ? "cup" : "single", cup = cup ? "seed" : null } });
        var code = (await first.Room(_ => true)).Str("code");
        await second.Send(new { t = "join", code });
        await second.Send(new { t = "local", key = "pad" });
        await first.Room(r => r.Arr("members").Count() == 3);
        if (!cup && !expired)
        {
            await first.Send(new { t = "start" });
            await first.Room(r => r.Str("phase") == "track");
        }

        await app.Deploy(B);
        await first.Next("old");
        await second.Next("old");
        await using var host = await Back(first, B);
        var waiting = await host.Room(r => r.MemberOf(host.Id).GetProperty("connected").GetBoolean());
        Assert.False(waiting.MemberOf(second.Id).GetProperty("connected").GetBoolean());
        if (!cup && expired)
        {
            await host.Send(new { t = "start" });
            waiting = await host.Room(r => r.Str("phase") == "track");
        }
        if (!cup) Assert.Equal("shared", waiting.GetProperty("rules").Str("pick"));
        object start = cup ? new { t = "start" } : new { t = "track", pick = "shared", id = "davos" };
        await host.Send(start);
        if (expired)
        {
            var solo = await host.Room(r => r.Str("phase") == "race");
            Assert.Single(solo.GetProperty("race").Arr("slots"), s => !s.IsNull("member"));
            return;
        }

        await host.Next("room", m => m.TryGetProperty("waitingForUpdate", out var waiting) && waiting.GetBoolean());
        Assert.Equal(cup ? "lobby" : "track", host.LastRoom.Str("phase"));
        await using var guest = await Back(second, B);
        await host.Room(r => r.Arr("members").All(m => m.GetProperty("connected").GetBoolean()));
        if (cup) await host.Send(start);
        else
        {
            await host.Send(new { t = "track", pick = "vote", id = "davos" });
            await guest.Send(new { t = "track", pick = "vote", id = "davos" });
            await guest.Send(new { t = "track", pick = "vote", id = "davos", local = "pad" });
        }
        var race = (await host.Room(r => r.Str("phase") == "race")).GetProperty("race");
        Assert.Equal(3, race.Arr("slots").Count(s => !s.IsNull("member")));
    }

    [Fact]
    public async Task A_display_driving_only_local_karts_rejoins_on_the_race_version_after_a_deploy()
    {
        await using var tv = await app.NewGamer(race: A);
        await using var other = await app.NewGamer(race: A);
        await tv.Send(new { t = "create", unified = true, displayOnly = true, rules = new { mode = "cup", cup = "seed" } });
        var code = (await tv.Room(_ => true)).Str("code");
        await tv.Send(new { t = "local", key = "pad" });
        await other.Send(new { t = "join", code });
        var lobby = await tv.Room(r => r.Arr("members").Count() == 3);
        var pad = Guid.Parse(lobby.Arr("members").Single(m => m.Str("local") == "pad").Str("id")!);
        await tv.Send(new { t = "start" });
        await other.Room(r => r.Str("phase") == "race");
        await app.Deploy(B);
        tv.Abort();
        await other.Room(r => r.SlotOf(pad).Str("owner") == other.Id.ToString());
        await using var back = await app.NewGamer(tv.Cookie, race: A);
        var race = await back.Room(r => r.SlotOf(pad).Str("owner") == tv.Id.ToString());
        Assert.False(race.MemberOf(pad).GetProperty("spectating").GetBoolean());
    }

    [Fact]
    public async Task A_race_finishes_on_the_version_it_began_on()
    {
        var host = await app.NewGamer(race: A);
        var friend = await app.NewGamer(race: A);
        var third = await app.NewGamer(race: A);
        await host.Send(new { t = "create" });
        var code = (await host.Room(_ => true)).Str("code");
        await friend.Send(new { t = "join", code });
        await third.Send(new { t = "join", code });
        await host.Send(new { t = "rules", rules = new { cpus = false } });
        foreach (var (g, racer) in new[] { (host, "elon"), (friend, "sam"), (third, "zuck") }) await g.Send(new { t = "racer", id = racer });
        await host.Room(r => r.Arr("members").Count(m => m.Str("racer") != null) == 3);
        await host.Send(new { t = "start" });
        await host.Room(r => r.Str("phase") == "track");
        foreach (var voter in new[] { host, friend, third }) await voter.Send(new { t = "track", id = "davos" });
        await host.Room(r => r.Str("phase") == "race");
        host.KeepAlive();

        // the deploy: nobody in the race is told
        await app.Deploy(B);
        Assert.True(await host.Quiet(IsOld, 0.5));

        // one who drops and comes back on the race's version drives on; one who reloaded into the new version watches
        friend = await Back(friend, A);
        friend.KeepAlive();
        var room = await friend.Room(r => r.SlotOf(friend.Id).Str("owner") == friend.Id.ToString());
        third = await Back(third, B);
        room = await third.Room(r => r.Str("phase") == "race");
        Assert.True(room.MemberOf(third.Id).GetProperty("spectating").GetBoolean());
        Assert.NotEqual(third.Id.ToString(), room.SlotOf(third.Id).Str("owner"));

        // a stranger to this race needs the new version, whoever they ask to join
        Assert.Equal(B, await TurnedAway(A, B));

        // it ends as any race does; then those on the old version are told, and the results wait for them
        int SlotOf(Gamer g) => room.SlotOf(g.Id).Int("slot");
        await host.Send(new { t = "finish", slot = SlotOf(host), time = 0.5 });
        await friend.Send(new { t = "finish", slot = SlotOf(friend), time = 0.6 });
        var third3 = (await host.Room(r => r.GetProperty("race").Arr("finished").Count() == 2)).SlotOf(third.Id);
        await (third3.Str("owner") == host.Id.ToString() ? host : friend).Send(new { t = "finish", slot = SlotOf(third), time = 0.7 });
        room = await host.Room(r => r.Str("phase") == "results");
        Assert.Equal(3, room.GetProperty("last").Arr("results").Count());
        Assert.Equal(B, (await host.Next("old")).Str("race"));
        await friend.Next("old");
        await third.Room(r => r.Str("phase") == "results");
        await third.Send(new { t = "ready" });
        Assert.True(await third.Quiet(f => f.Text?.Contains("\"phase\":\"track\"") == true || f.Text?.Contains("\"phase\":\"race\"") == true, 1));
        host = await Back(host, B);
        room = await host.Room(r => r.Str("phase") == "results");
        Assert.Equal(3, room.GetProperty("last").Arr("results").Count());
        foreach (var g in new[] { host, friend, third }) await g.DisposeAsync();
    }

    [Fact]
    public async Task Find_a_race_never_leads_to_a_race_on_another_version()
    {
        await app.UseSettings(new() { ["TrackPickSeconds"] = "0.2" });
        await using var racing = await app.NewGamer(race: A);
        await racing.Send(new { t = "find" });
        await using var rival = await app.NewGamer(race: A);
        await rival.Send(new { t = "find" });
        var old = await racing.Room(r => r.Str("phase") == "race");
        racing.KeepAlive();

        // while the site stays the same, others land in it and watch until the next race
        await using var watcher = await app.NewGamer(race: A);
        await watcher.Send(new { t = "find" });
        Assert.Equal(old.Str("code"), (await watcher.Room(_ => true)).Str("code"));

        // after a deploy they could neither race nor watch: the next two meet in a room of their own
        await app.Deploy(B);
        await using var first = await app.NewGamer(race: B);
        await using var second = await app.NewGamer(race: B);
        await first.Send(new { t = "find" });
        var fresh = (await first.Room(_ => true)).Str("code");
        Assert.NotEqual(old.Str("code"), fresh);
        await second.Send(new { t = "find" });
        Assert.Equal(fresh, (await second.Room(_ => true)).Str("code"));
    }

    [Fact]
    public async Task Native_voice_downloads_serve_only_a_known_pack_without_a_session()
    {
        var dir = TestApp.Site.CreateSubdirectory("i18n/packs/voices");
        var id = new string('d', 64);
        var file = Path.Combine(dir.FullName, id + ".json");
        await File.WriteAllTextAsync(file, """{"go":"data"}""");
        try
        {
            var http = app.Http();
            http.DefaultRequestHeaders.Add("Origin", "bkapp://game");
            var response = await http.GetAsync("/api/voices/" + id);
            response.EnsureSuccessStatusCode();
            Assert.Equal("bkapp://game", response.Headers.GetValues("Access-Control-Allow-Origin").Single());
            Assert.False(response.Headers.Contains("Set-Cookie"));
            Assert.Equal("application/json", response.Content.Headers.ContentType?.MediaType);
            Assert.Equal("""{"go":"data"}""", await response.Content.ReadAsStringAsync());
            foreach (var key in new[] { id + ".json", new string('a', 64), "bundle", "version" })
                Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/api/voices/" + key)).StatusCode);
        }
        finally { File.Delete(file); }
    }

    [Theory]
    [InlineData("bkapp://game")]
    [InlineData("https://appassets.androidplatform.net")]
    public async Task An_app_plays_from_its_own_origin_with_a_token(string origin)
    {
        var http = app.Http();
        async Task<HttpResponseMessage> Ask(HttpMethod method, string path, string from, string? token = null, string? cookie = null)
        {
            var req = new HttpRequestMessage(method, path);
            req.Headers.Add("Origin", from);
            if (token != null) req.Headers.Add("X-BK-Player", token);
            if (cookie != null) req.Headers.Add("Cookie", cookie);
            return await http.SendAsync(req);
        }
        var first = await Ask(HttpMethod.Post, "/api/session", origin);
        Assert.Equal(origin, first.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.False(first.Headers.Contains("Set-Cookie"));
        Assert.False(first.Headers.Contains("Access-Control-Allow-Credentials"));
        var me = JsonDocument.Parse(await first.Content.ReadAsStringAsync()).RootElement;
        var token = me.Str("token")!;
        // the same player again, also from the cookie an earlier build of the app was given
        var again = JsonDocument.Parse(await (await Ask(HttpMethod.Post, "/api/session", origin, token)).Content.ReadAsStringAsync()).RootElement;
        Assert.Equal(me.Str("id"), again.Str("id"));
        await using var browser = await app.NewGamer(race: A);
        var moved = JsonDocument.Parse(await (await Ask(HttpMethod.Post, "/api/session", origin, browser.Cookie["bk_player=".Length..])).Content.ReadAsStringAsync()).RootElement;
        Assert.Equal(browser.Id.ToString(), moved.Str("id"));

        // a preflight for the header; a browser's page never sees a token; any other origin is refused as before
        var pre = new HttpRequestMessage(HttpMethod.Options, "/api/session");
        pre.Headers.Add("Origin", origin); pre.Headers.Add("Access-Control-Request-Method", "POST"); pre.Headers.Add("Access-Control-Request-Headers", "x-bk-player");
        Assert.Contains("x-bk-player", string.Join(",", (await http.SendAsync(pre)).Headers.GetValues("Access-Control-Allow-Headers")), StringComparison.OrdinalIgnoreCase);
        Assert.True(JsonDocument.Parse(await (await Ask(HttpMethod.Post, "/api/session", TestApp.Origin)).Content.ReadAsStringAsync()).RootElement.IsNull("token"));
        foreach (var bad in new[] { "bkapp://evil", "https://appassets.androidplatform.net.evil.test", "null" })
        {
            var r = await Ask(HttpMethod.Post, "/api/session", bad, token);
            Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode);
            Assert.False(r.Headers.Contains("Access-Control-Allow-Origin"));
        }
        Assert.Equal(HttpStatusCode.OK, (await Ask(HttpMethod.Get, "/healthz", origin)).StatusCode);

        async Task<WebSocket> Socket(string from, params string[] protocols)
        {
            var client = app.Factory.Server.CreateWebSocketClient();
            foreach (var p in protocols) client.SubProtocols.Add(p);
            client.ConfigureRequest = r => r.Headers["Origin"] = from;
            return await client.ConnectAsync(new Uri(app.Factory.Server.BaseAddress, "/ws"), default);
        }
        using var ws = await Socket(origin, "bk", "bk." + token);
        Assert.Equal("bk", ws.SubProtocol);
        await Assert.ThrowsAnyAsync<Exception>(() => Socket(origin, "bk", "bk.nonsense"));
        await Assert.ThrowsAnyAsync<Exception>(() => Socket(TestApp.Origin, "bk", "bk." + token));   // a browser's page has its cookie, or nothing
    }
}
