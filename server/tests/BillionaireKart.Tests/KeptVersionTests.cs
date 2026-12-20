using System.Net.WebSockets;
using System.Text.Json;
using BillionaireKart.Server.Rooms;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>A store build of the game cannot change its version, so a room with such a player runs on theirs, and everyone
/// who can change loads it first (docs/native/offline-updates.md, the second state table: the numbers here are its rows).</summary>
[Collection("app")]
public sealed class KeptVersionTests(TestApp app) : IAsyncLifetime
{
    /// <summary>Now: what the site serves. Kept, Older: what two store builds carry. Gone: a version the site has no more.</summary>
    const string Now = "cccccccccccccc", Kept = "aaaaaaaaaaaaaa", Older = "99999999999999", Gone = "11111111111111", Next = "dddddddddddddd";

    readonly List<Gamer> _all = [];

    public async Task InitializeAsync()
    {
        await app.UseSettings(new() { ["UpdateWaitSeconds"] = "3", ["PublicWaitSeconds"] = "20" });
        await app.Deploy(Now, Kept, Older);
    }

    public async Task DisposeAsync()
    {
        foreach (var g in _all) await g.DisposeAsync();
        await app.Deploy(null);
    }

    async Task<Gamer> New(string race, string? move, string? cookie = null) { var g = await app.NewGamer(cookie, race: race, move: move); _all.Add(g); return g; }
    /// <summary>Someone with the store build of that version.</summary>
    Task<Gamer> Store(string race = Kept) => New(race, "none");
    /// <summary>A browser, or an app that can load any version.</summary>
    Task<Gamer> Mover(string race = Now) => New(race, "any");

    [Fact]
    public async Task Only_compatible_unseated_players_are_available_to_form_a_pair()
    {
        var a = await Store();
        var b = await Store(Older);
        var web = await Mover();
        Assert.Equal(1, (await a.Next("presence", p => p.Int("online") == 2)).Int("available"));
        Assert.Equal(2, (await web.Next("presence", p => p.Int("online") == 2)).Int("available"));
        await a.Send(new { t = "find" });
        await a.Room(_ => true);
        Assert.Equal(1, (await b.Next("presence", p => p.Int("waiting") == 1)).Int("available"));
        await web.Send(new { t = "create" });
        await web.Room(_ => true);
        await a.Next("presence", p => p.Int("online") == 2 && p.Int("available") == 0);
    }

    [Fact]
    public async Task Reviewed_builds_can_match_race_and_reconnect_on_their_own_files()
    {
        foreach (var race in new[] { Kept, Older })
            File.WriteAllText(Path.Combine(TestApp.Site.FullName, "v", race, "rules.txt"), Kept);
        await app.Deploy(Kept, Kept, Older);
        var host = await Store(Kept);
        var guest = await Store(Older);
        Assert.Equal(1, (await host.Next("presence", p => p.Int("online") == 1)).Int("available"));
        Assert.Equal(await Find(host), await Find(guest));

        // Fresh connections leave public room broadcasts out of the private room checks.
        host = await Store(Kept);
        guest = await Store(Older);
        var code = await Create(host);
        await Join(guest, code, "sam");
        await host.Room(r => Here(r, guest) && r.MemberOf(guest.Id).Str("racer") == "sam");
        await host.Send(new { t = "rules", rules = new { cpus = false } });
        await host.StartWithVote(guest, "silicon-valley");
        var room = await host.Room(r => r.Str("phase") == "race");
        host.KeepAlive();
        await Task.Delay(200); // Dropping before startAt cancels the grid by design.
        await Drop(guest);
        // The second build retires during the race. Its driver can still finish.
        await app.Deploy(Kept, Kept);
        guest = await Back(guest, Older);
        await guest.Room(r => r.Str("phase") == "race" && Here(r, guest) && r.SlotOf(guest.Id).Str("owner") == guest.Id.ToString());
        await Finish(host, room, 0.2);
        await Finish(guest, room, 0.3);
        var results = await host.Room(r => r.Str("phase") == "results");
        Assert.Equal(2, results.GetProperty("last").Arr("results").Count());
        Assert.Equal(Kept, (await guest.Next("old")).Str("race"));
    }

    /// <summary>The same player on another copy of the game, as after a move.</summary>
    async Task<Gamer> Back(Gamer g, string race) { g.Abort(); return await New(race, g.Move, g.Cookie); }

    /// <summary>The connection drops, and the server has seen it. During a race the others' screens cannot tell: someone on
    /// another version shows as not here to them, connected or not.</summary>
    async Task Drop(Gamer g)
    {
        g.Abort();
        var rooms = app.Factory.Services.GetRequiredService<RoomManager>();
        for (var until = DateTime.UtcNow.AddSeconds(5); rooms.MemberOf.GetValueOrDefault(g.Id)?.Find(g.Id)?.Conn != null; await Task.Delay(5))
            Assert.True(DateTime.UtcNow < until, "the server did not notice a dropped connection");
    }

    static async Task<string> Create(Gamer g, string racer = "elon")
    {
        await g.Send(new { t = "create" });
        var code = (await g.Room(_ => true)).Str("code")!;
        await g.Send(new { t = "racer", id = racer });
        await g.Room(r => r.MemberOf(g.Id).Str("racer") == racer);
        return code;
    }
    static async Task<JsonElement> Join(Gamer g, string code, string? racer = null)
    {
        await g.Send(new { t = "join", code });
        var room = await g.Room(r => r.Str("code") == code);
        if (racer != null) { await g.Send(new { t = "racer", id = racer }); room = await g.Room(r => r.MemberOf(g.Id).Str("racer") == racer); }
        return room;
    }
    static async Task<string> Find(Gamer g) { await g.Send(new { t = "find" }); return (await g.Room(_ => true)).Str("code")!; }

    /// <summary>Told to load <paramref name="race"/>, and where it is: in its folder, or the site itself.</summary>
    static async Task Told(Gamer g, string race)
    {
        var old = await g.Next("old");
        Assert.Equal(race, old.Str("race"));
        Assert.Equal(race is Kept or Older ? $"/v/{race}/" : null, old.TryGetProperty("at", out var at) ? at.GetString() : null);
    }
    static Task<bool> NotTold(Gamer g, double seconds = 0.4) => g.Quiet(f => f.Text?.Contains("\"t\":\"old\"") == true, seconds);
    static bool Here(JsonElement room, Gamer g) => room.MemberOf(g.Id).GetProperty("connected").GetBoolean();

    async Task<JsonElement> TurnedAway(object hello, string? cookie = null)
    {
        using var ws = await app.OpenSocket(cookie ?? (await Mover()).Cookie);
        await ws.SendAsync(JsonSerializer.SerializeToUtf8Bytes(hello), WebSocketMessageType.Text, true, default);
        var buf = new byte[1024];
        using var cts = new CancellationTokenSource(5000);
        var msg = JsonDocument.Parse(buf.AsMemory(0, (await ws.ReceiveAsync(buf, cts.Token)).Count)).RootElement;
        Assert.Equal("old", msg.Str("t"));
        Assert.Equal(WebSocketMessageType.Close, (await ws.ReceiveAsync(buf, cts.Token)).MessageType);
        return msg;
    }

    /// <summary>K1, K2, K3, K18, K21, K22: who gets in, and what the others are told.</summary>
    [Fact]
    public async Task A_kept_version_gets_in_and_any_other_is_told_where_to_go()
    {
        var store = await Store();
        await Store(Now);                              // a store build that is current is nothing special
        var tab = await Mover(Kept);                   // an old tab that happens to have a kept version
        Assert.Equal([Older, Kept], JsonDocument.Parse(await app.Http().GetStringAsync("/healthz")).RootElement.Arr("kept").Select(k => k.GetString()!).Order());

        // not kept (any more), or a copy that only knows the site's own version: told that one, as ever
        foreach (var hello in new object[] { new { t = "hello", proto = 1, race = Gone, move = "none" }, new { t = "hello", proto = 1, race = Gone, move = "any" },
            new { t = "hello", proto = 1, race = Kept }, new { t = "hello", proto = 1, race = Kept, move = "site" }, new { t = "hello", proto = 1 } })
        {
            var old = await TurnedAway(hello);
            Assert.Equal(Now, old.Str("race"));
            Assert.False(old.TryGetProperty("at", out _));
        }

        // the old tab opens a room of its own: that is on the current version. The store player's is on theirs
        await tab.Send(new { t = "create" });
        await Told(tab, Now);
        var code = await Create(store);
        Assert.True(await NotTold(store));

        // an even older tab with a link to that room is sent straight to its version, not to the current one first
        Assert.Equal($"/v/{Kept}/", (await TurnedAway(new { t = "hello", proto = 1, race = Gone, move = "any", to = code })).Str("at"));
        Assert.Equal(Now, (await TurnedAway(new { t = "hello", proto = 1, race = Gone, move = "site", to = code })).Str("race"));

        // a folder that holds another version than its name says, or too little, is not a kept version
        File.WriteAllText(Path.Combine(TestApp.Site.FullName, "v", Older, "race.txt"), Gone + "\n");
        File.Delete(Path.Combine(TestApp.Site.FullName, "v", Kept, "index.html"));
        for (int i = 0; i < 100 && JsonDocument.Parse(await app.Http().GetStringAsync("/healthz")).RootElement.Arr("kept").Any(); i++) await Task.Delay(20);
        Assert.Equal(Now, (await store.Next("old")).Str("race"));   // the app says "Update needed"
        Directory.Delete(Path.Combine(TestApp.Site.FullName, "v"), true);
    }

    /// <summary>K4, K9, K11, K12, K13, K28.</summary>
    [Fact]
    public async Task A_store_players_room_takes_everyone_who_can_come_to_their_version()
    {
        var store = await Store();
        var code = await Create(store);

        // a browser joins: it has the seat at once, moves, and is back in it. The store player is never told a thing
        var friend = await Mover();
        Assert.False(Here(await Join(friend, code), friend));
        await Told(friend, Kept);
        friend = await Back(friend, Kept);
        Assert.True(Here(await friend.Room(_ => true), friend));
        var second = await Store();
        Assert.True(Here(await Join(second, code), second));
        Assert.True(await NotTold(store) && await NotTold(friend, 0.1));

        // two who cannot come: another store build, and an app that only follows the site. Both keep the room they have
        foreach (var (g, says) in new[] { (await Store(Older), "version"), (await New(Now, "site"), "version"), (await New(Now, null), "no_room") })
        {
            var own = await Create(g);
            await g.Send(new { t = "join", code });
            Assert.Equal(says, (await g.Next("err")).Str("code"));
            await g.Send(new { t = "name", name = "Still here" });
            Assert.Equal(own, (await g.Room(r => r.MemberOf(g.Id).Str("name") == "Still here")).Str("code"));
        }

        // nobody goes back while one store player is left. When the last one goes, the others do
        var late = await Mover();
        await Join(late, code);
        await Told(late, Kept);
        await store.Send(new { t = "leave" });
        Assert.True(await NotTold(friend));
        await second.Send(new { t = "leave" });
        await Told(friend, Now);
        // one who was on the way to the kept version just then arrives, and is sent back too
        late = await Back(late, Kept);
        await Told(late, Now);
        friend = await Back(friend, Now); late = await Back(late, Now);
        Assert.True(Here(await friend.Room(r => Here(r, late)), friend));
    }

    /// <summary>K13 the other way round: whoever was there first.</summary>
    [Fact]
    public async Task A_store_player_is_not_let_into_a_room_that_cannot_follow()
    {
        var app1 = await New(Now, "site");
        var code = await Create(app1);
        var store = await Store();
        await store.Send(new { t = "join", code });
        Assert.Equal("version", (await store.Next("err")).Str("code"));
        // an app that can follow only the site, whose seat is in a room that has gone to a kept version, gives up the seat
        var host = await Mover();
        code = await Create(host);
        var other = await New(Now, "any");
        await Join(other, code, "sam");
        await Join(store, code);
        await Told(other, Kept);
        await Drop(other);
        var back = await New(Now, "site", other.Cookie);
        var room = await store.Room(r => r.Arr("members").Count() == 2);
        Assert.DoesNotContain(room.Arr("members"), m => m.Str("id") == back.Id.ToString());
        await back.Send(new { t = "join", code });
        Assert.Equal("version", (await back.Next("err")).Str("code"));
    }

    /// <summary>K5, K27: the host moves with everyone else and keeps what is theirs, and the room waits, once.</summary>
    [Fact]
    public async Task A_store_player_joins_and_the_room_moves_to_their_version()
    {
        var host = await Mover();
        var friend = await Mover();
        var code = await Create(host);
        await Join(friend, code, "sam");
        await host.Send(new { t = "start" });
        await host.Room(r => r.Str("phase") == "track");

        var store = await Store();
        await Join(store, code, "zuck");
        await Told(host, Kept); await Told(friend, Kept);
        await store.Send(new { t = "track", id = "silicon-valley" });
        host = await Back(host, Kept);
        var room = await host.Room(r => Here(r, host));
        Assert.Equal((host.Id.ToString(), "elon"), (room.Str("host"), room.MemberOf(host.Id).Str("racer")));
        await host.Send(new { t = "track", id = "silicon-valley" });
        Assert.True(await host.Quiet(f => f.Text?.Contains("\"phase\":\"race\"") == true, 1));   // not without the friend
        // the friend's page never arrives, though it knocks again: the wait is not started over
        friend = await Back(friend, Now);
        await Told(friend, Kept);
        room = await host.Room(r => r.Str("phase") == "race", 4);
        Assert.Equal(new[] { host.Id.ToString(), store.Id.ToString() }.Order(), room.GetProperty("race").Arr("slots").Select(s => s.Str("member")).Where(m => m != null).Order()!);
        Assert.Equal("sam", room.MemberOf(friend.Id).Str("racer"));
    }

    static async Task Finish(Gamer g, JsonElement room, double time) => await g.Send(new { t = "finish", slot = room.SlotOf(g.Id).Int("slot"), time });

    /// <summary>K6, K7, K8, K10, K16, K17, K29: a race ends on the version it began on, whoever comes and goes meanwhile.</summary>
    [Fact]
    public async Task A_race_and_a_cup_go_on_while_a_store_player_comes_and_goes()
    {
        var host = await Mover();
        var friend = await Mover();
        var code = await Create(host);
        await Join(friend, code, "sam");
        await host.Send(new { t = "rules", rules = new { mode = "cup", cup = "seed", cpus = false } });
        await host.Send(new { t = "start" });
        var room = await host.Room(r => r.Str("phase") == "race");
        host.KeepAlive(); friend.KeepAlive();

        // a store player joins during the first race: nobody is told, and they wait
        var store = await Store();
        Assert.False(Here(await Join(store, code, "zuck"), store));
        Assert.True(await NotTold(host) && await NotTold(friend, 0.1));
        await Finish(host, room, 0.2); await Finish(friend, room, 0.3);
        room = await host.Room(r => r.Str("phase") == "results");
        await Told(host, Kept); await Told(friend, Kept);
        Assert.True(Here(await store.Room(r => r.Str("phase") == "results"), store));
        host = await Back(host, Kept); friend = await Back(friend, Kept);
        host.KeepAlive(); friend.KeepAlive(); store.KeepAlive();
        Assert.Equal(2, (await host.Room(r => Here(r, host))).GetProperty("last").Arr("results").Count());
        foreach (var g in new[] { host, friend, store }) await g.Send(new { t = "ready" });

        // the second race of the cup is on the kept version, with the points of the first
        room = await host.Room(r => r.Str("phase") == "race");
        Assert.Equal(1, room.GetProperty("cupState").Int("index"));
        Assert.Equal(15, room.GetProperty("cupState").GetProperty("totals").Int("elon"));
        Assert.Equal(3, room.GetProperty("race").Arr("slots").Count(s => s.Str("member") != null));

        // the site is updated: not their business. Someone who reloads into it comes back through the kept version, and drives on
        await app.Deploy(Next, Now, Kept, Older);
        Assert.True(await NotTold(host));
        friend = await Back(friend, Next);
        await Told(friend, Kept);
        friend = await Back(friend, Kept);
        friend.KeepAlive();
        room = await friend.Room(r => r.SlotOf(friend.Id).Str("owner") == friend.Id.ToString());
        Assert.False(room.MemberOf(friend.Id).GetProperty("spectating").GetBoolean());
        // a new friend moves at once, and watches
        var late = await Mover(Next);
        await Join(late, code);
        await Told(late, Kept);
        late = await Back(late, Kept);
        room = await late.Room(r => r.Str("phase") == "race");
        Assert.True(Here(room, late) && room.MemberOf(late.Id).GetProperty("spectating").GetBoolean());

        // the store player leaves in the middle of the race: it still ends first, and then everyone goes back
        await store.Send(new { t = "leave" });
        Assert.True(await NotTold(host));
        await Finish(host, host.LastRoom, 0.2); await Finish(friend, host.LastRoom, 0.3);
        var left = host.LastRoom.GetProperty("race").Arr("slots").First(s => s.Str("member") == store.Id.ToString());
        await (left.Str("owner") == host.Id.ToString() ? host : friend).Send(new { t = "finish", slot = left.Int("slot"), time = 0.4 });
        await host.Room(r => r.Str("phase") == "results");
        await Told(host, Next); await Told(friend, Next); await Told(late, Next);
    }

    /// <summary>K10: a seat held for someone who has gone keeps the room where it is, and moves nobody.</summary>
    [Fact]
    public async Task Nobody_is_moved_for_a_store_player_who_has_gone()
    {
        var host = await Mover();
        var friend = await Mover();
        var code = await Create(host);
        await Join(friend, code, "sam");
        await host.Send(new { t = "rules", rules = new { cpus = false } });
        await host.StartWithVote(friend, "silicon-valley");
        var room = await host.Room(r => r.Str("phase") == "race");
        host.KeepAlive(); friend.KeepAlive();
        var store = await Store();
        await Join(store, code, "zuck");
        await Drop(store);
        await host.Room(r => r.Arr("members").Count() == 3 && !Here(r, store));
        await Finish(host, room, 0.2); await Finish(friend, room, 0.3);
        await host.Room(r => r.Str("phase") == "results");
        Assert.True(await NotTold(host) && await NotTold(friend, 0.1));

        // back again: now the room goes to their version, and stays there over the next drop
        store = await New(Kept, "none", store.Cookie);
        await Told(host, Kept); await Told(friend, Kept);
        host = await Back(host, Kept);
        await Drop(store);
        await host.Room(r => r.Arr("members").Any(m => m.Str("id") == store.Id.ToString()) && !Here(r, store));
        Assert.True(await NotTold(host));
        Assert.True(Here(host.LastRoom, host));
    }

    /// <summary>K28: a page that has not left yet when the store player goes stays where it is, and is told afresh when another comes.</summary>
    [Fact]
    public async Task A_move_that_has_lost_its_point_is_called_off()
    {
        var host = await Mover();
        var code = await Create(host);
        for (int i = 0; i < 2; i++)
        {
            var store = await Store();
            await Join(store, code);
            await Told(host, Kept);
            await host.Room(r => !Here(r, host));
            await store.Send(new { t = "leave" });
            await host.Room(r => Here(r, host));   // this is what the page goes by
            Assert.True(await NotTold(host));
        }
    }

    /// <summary>K17, K18.</summary>
    [Fact]
    public async Task A_deploy_moves_nobody_in_a_room_with_a_store_player_until_their_version_is_dropped()
    {
        await app.Deploy(Kept, Kept, Older);   // the store build is as new as the site
        var store = await Store();
        var friend = await Mover(Kept);
        var code = await Create(store);
        await Join(friend, code, "sam");
        await app.Deploy(Now, Kept, Older);
        Assert.True(await NotTold(store) && await NotTold(friend, 0.1));
        Assert.True(Here(await Join(await Mover(Kept), code), friend));

        await app.Deploy(Now, Older);          // off the list: an update is in the store by now
        await Told(store, Now); await Told(friend, Now);
        await store.Send(new { t = "leave" });
        Assert.Equal(Now, (await TurnedAway(new { t = "hello", proto = 1, race = Kept, move = "none" }, store.Cookie)).Str("race"));
        friend = await Back(friend, Now);
        Assert.True(Here(await friend.Room(_ => true), friend));
    }

    /// <summary>K14, K15: where Find a Race leads.</summary>
    [Fact]
    public async Task Find_a_race_gives_a_store_player_company_and_leaves_the_rest_alone()
    {
        // with no store player about, nobody is ever told anything
        var a = await Mover(); var b = await Mover(); var c = await Mover();
        var group = await Find(a);
        Assert.Equal(group, await Find(b));
        Assert.True(await NotTold(a, 0.2) && await NotTold(b, 0.2));

        // people still waiting for a race are company for a store player: they move
        var store = await Store();
        Assert.Equal(group, await Find(store));
        await Told(a, Kept); await Told(b, Kept);
        a = await Back(a, Kept); b = await Back(b, Kept);
        Assert.Equal(3, (await store.Room(r => Here(r, a) && Here(r, b))).Arr("members").Count());

        // that room has company, so the next person is not made to change: a room of their own, where others join them
        var current = await Find(c);
        Assert.Equal(group, current);          // nobody else to race: better a move than an empty room
        await Told(c, Kept);
        await c.Send(new { t = "leave" }); c = await Back(c, Now);
        var site = await New(Now, "site");     // one that cannot change opens a room on the current version …
        current = await Find(site);
        Assert.NotEqual(group, current);
        Assert.Equal(current, await Find(c));  // … and now there is one: no reason to move
        Assert.True(await NotTold(c));

        // two store players of one version meet; one of another version cannot be in either room, and waits in a third
        var same = await Store();
        Assert.Equal(group, await Find(same));
        var other = await Store(Older);
        var lone = await Find(other);
        Assert.DoesNotContain(lone, new[] { group, current });

        // a store player who waits alone is who the next person is sent to, before any group. The seat is taken at once,
        // so the one after that is not sent there as well
        var d = await Mover(); var e = await Mover();
        Assert.Equal(lone, await Find(d));
        await Told(d, Older);
        Assert.Equal(current, await Find(e));
        Assert.True(await NotTold(e));
        // it could not load that version: it says so and gets a current room, with no second try at a kept one
        await d.Send(new { t = "leave" });
        await d.Send(new { t = "find", stay = true });
        Assert.Equal(current, (await d.Room(r => r.Str("code") != lone)).Str("code"));
        Assert.True(await NotTold(d));
        // an old tab headed for a race is sent straight to the version it will need
        Assert.Equal(Older, (await TurnedAway(new { t = "hello", proto = 1, race = Gone, move = "any", to = "find" })).Str("race"));
    }

    /// <summary>K14, the rest: a store player joins someone left alone in a race, without breaking up a group.</summary>
    [Fact]
    public async Task Find_a_race_does_not_interrupt_a_group()
    {
        await app.UseSettings(new() { ["UpdateWaitSeconds"] = "3", ["PublicWaitSeconds"] = "0.2", ["TrackPickSeconds"] = "0.1" });
        var a = await Mover();
        var room = await Find(a);
        var rival = await Mover();
        Assert.Equal(room, await Find(rival));
        await a.Room(r => r.Str("phase") == "race");
        a.KeepAlive();
        await Task.Delay(200);   // leave after startAt, once one remaining driver can carry on
        await rival.Send(new { t = "leave" });
        await a.Room(r => r.Arr("members").Count() == 1);
        var store = await Store();
        Assert.Equal(room, await Find(store));   // only A left, so the store player can join for the next race
        Assert.True(await NotTold(a));
        await store.Send(new { t = "leave" });

        var b = await Mover();
        Assert.Equal(room, await Find(b));       // a group now, in the middle of a race
        var own = await Find(store);
        Assert.NotEqual(room, own);
        Assert.True(await NotTold(a, 0.2) && await NotTold(b, 0.2));
        Assert.True(store.LastRoom.IsNull("until"));
        Assert.Equal(own, await Find(await Store()));
        await store.Room(r => r.Str("phase") == "race");
        store.KeepAlive();
        Assert.Equal(room, await Find(await Mover()));     // and nobody is sent into the middle of that race while others are about
    }

    [Fact]
    public async Task A_held_seat_cannot_bring_a_newer_racer_into_a_kept_build()
    {
        var host = await Mover();
        var code = await Create(host, "murdoch");
        await Drop(host);
        // Nobody online needs to change versions. The returning host is already on the store build.
        var store = await Store();
        await Join(store, code, "sam");
        host = await Back(host, Kept);
        var room = await host.Room(r => Here(r, host));
        Assert.Equal(code, room.Str("code"));
        Assert.True(room.MemberOf(host.Id).IsNull("racer"));
        await host.Send(new { t = "racer", id = "elon" });
        await host.Room(r => r.MemberOf(host.Id).Str("racer") == "elon");
        await host.StartWithVote(store, "silicon-valley");
        room = await host.Room(r => r.Str("phase") == "race");
        Assert.Equal("elon", room.SlotOf(host.Id).Str("racer"));
    }

    [Theory]
    [InlineData("138aa968b1666d", true)]   // 1980 still shows “Host picks”
    [InlineData("1e378dd726a393", false)]  // 1994 always votes
    public async Task The_registered_game_sets_the_track_choice_and_the_catalog_even_after_a_site_rollback(string version, bool legacy)
    {
        await app.Deploy(version, version);
        var host = await Store(version);
        var guest = await Mover(version);
        await Join(guest, await Create(host), "sam");
        await host.Room(r => r.MemberOf(guest.Id).Str("racer") == "sam");
        await host.Send(new { t = "rules", rules = new { cc = "100" } });
        Assert.Equal("bad", (await host.Next("err")).Str("code"));
        await host.Send(new { t = "rules", rules = new { cc = 100, pick = "host" } });
        var room = await guest.Room(r => r.GetProperty("rules").Int("cc") == 100);
        Assert.Equal(legacy ? "host" : "vote", room.GetProperty("rules").Str("pick"));
        await host.Send(new { t = "start" });
        await host.Room(r => r.Str("phase") == "track");
        await host.Send(new { t = "track", id = "davos" });  // newer than the test catalog
        Assert.Equal("bad", (await host.Next("err")).Str("code"));
        await host.Send(new { t = "track", id = "silicon-valley" });
        if (!legacy)
        {
            await guest.Room(r => r.Str("phase") == "track" && r.MemberOf(host.Id).Str("track") == "silicon-valley");
            await guest.Send(new { t = "track", id = "silicon-valley" });
        }
        var race = (await guest.Room(r => r.Str("phase") == "race")).GetProperty("race");
        Assert.Equal("silicon-valley", race.Str("trackId"));
        Assert.DoesNotContain(race.Arr("slots"), s => s.Str("racer") == "murdoch");
    }

    [Fact]
    public async Task An_empty_track_pool_leaves_the_room_usable_on_its_store_version()
    {
        var a = await Store();
        var b = await Store();
        await Join(b, await Create(a), "sam");
        await a.Room(r => r.MemberOf(b.Id).Str("racer") == "sam");
        await app.UseSettings(new() { ["Tracks"] = "davos" });   // added after this store build
        await a.StartWithVote(b, "random");
        await a.Room(r => r.Str("phase") == "track");
        await a.Room(r => r.Str("phase") == "lobby");
        await b.Room(r => r.Str("phase") == "lobby");
        await app.UseSettings();
        await a.StartWithVote(b, "silicon-valley");
        Assert.Equal("silicon-valley", (await a.Room(r => r.Str("phase") == "race")).GetProperty("race").Str("trackId"));
    }

    /// <summary>Rule 8: a track or a racer added since is not in a kept version.</summary>
    [Fact]
    public async Task A_room_on_a_kept_version_has_the_tracks_and_racers_of_its_day()
    {
        await app.UseSettings(new() { ["UpdateWaitSeconds"] = "3", ["PublicTrackOfferCount"] = "12", ["PublicWaitSeconds"] = "0.2" });
        var host = await Mover();
        var code = await Create(host, "murdoch");
        var store = await Store();
        await Join(store, code);
        Assert.True((await store.Room(r => r.MemberOf(host.Id).IsNull("racer"))).MemberOf(host.Id).IsNull("racer"));
        await store.Send(new { t = "racer", id = "murdoch" });
        Assert.Equal("bad", (await store.Next("err")).Str("code"));

        // a cup that has such a track since gets another in its place
        await store.Send(new { t = "racer", id = "sam" });
        host = await Back(host, Kept);
        await host.Send(new { t = "racer", id = "elon" });
        // the tracks that it has can be picked, the newest too, and one that it lacks cannot
        await host.Room(r => r.Arr("members").All(m => m.Str("racer") != null));
        await host.Send(new { t = "start" });
        await host.Room(r => r.Str("phase") == "track");
        await host.Send(new { t = "track", id = "apple-park" });
        await host.Room(r => r.MemberOf(host.Id).Str("track") == "apple-park");
        await host.Send(new { t = "track", id = "davos" });
        Assert.Equal("bad", (await host.Next("err")).Str("code"));
        // Back to the lobby for a cup, keeping the room on the store player's version.
        await host.Send(new { t = "leave" });
        await store.Room(r => r.Arr("members").Count() == 1 && r.Str("phase") == "lobby");
        await Join(host, code, "elon");
        await host.Send(new { t = "rules", rules = new { mode = "cup", cup = "offshore", cpus = true } });
        await host.Room(r => r.GetProperty("rules").Str("cup") == "offshore" && r.Arr("members").All(m => m.Str("racer") != null));
        await host.Send(new { t = "start" });
        var cup = await host.Room(r => r.Str("phase") == "race");
        var race = cup.GetProperty("race");
        Assert.DoesNotContain(race.Str("trackId"), TestApp.NotKept);
        Assert.Equal(race.Str("trackId"), cup.GetProperty("cupState").Arr("tracks").First().GetString());
        Assert.DoesNotContain(race.Arr("slots"), s => s.Str("racer") == "murdoch");

        var waiting = await Store();
        var mover = await Mover();
        Assert.Equal(await Find(waiting), await Find(mover));
        await Told(mover, Kept);
        var pending = await waiting.Room(r => r.Arr("members").Count() == 2);
        Assert.True(pending.IsNull("until"));   // the seat is held, but a racer loading the kept version cannot vote
        mover = await Back(mover, Kept);
        var ready = await waiting.Room(r => Here(r, mover));
        Assert.False(ready.IsNull("until"));
        var offer = (await waiting.Room(r => r.Str("phase") == "track")).Arr("offer").Select(t => t.GetString()!).ToList();
        Assert.NotEmpty(offer);
        Assert.Empty(offer.Intersect(TestApp.NotKept));
    }
}
