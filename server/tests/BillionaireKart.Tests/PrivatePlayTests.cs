using System.Net.Http.Json;
using System.Text.Json;
using BillionaireKart.Server.Rooms;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

[Collection("app")]
public sealed class PrivatePlayTests(TestApp app)
{
    static string? Pick(JsonElement room) => room.GetProperty("rules").Str("pick");

    [Theory]
    [InlineData(8)]
    [InlineData(3)]
    public async Task Only_the_paused_driver_can_continue_a_private_cup_with_complete_rounds(int size)
    {
        await app.UseSettings();
        await using var host = await app.NewGamer();
        await using var guest = await app.NewGamer();
        var tracks = app.Settings.Current.Cups["seed"];
        var grid = app.Settings.Current.Racers.Take(size).ToArray();
        await host.Send(new { t = "create", unified = true, hold = tracks[0], racer = grid[0], rules = new { mode = "cup", cup = "seed", cpus = size == 8 } });
        var code = (await host.Room(r => !r.IsNull("solo"))).Str("code");
        var places = grid.Select((racer, i) => (racer, rank: i + 1)).ToDictionary(x => x.racer, x => new[] { x.rank });
        await host.Send(new { t = "shareRace", places });
        await guest.Send(new { t = "join", code, racer = grid[1] });
        await guest.Room(r => r.Arr("members").Count() == 2);
        await guest.Send(new { t = "shareRace", start = true, places });
        await host.Send(new { t = "shareRace", start = true, places = grid.ToDictionary(x => x, _ => new[] { 1 }) });
        Assert.Equal("lineup", (await host.Next("err")).Str("code"));
        await host.Send(new { t = "shareRace", start = true, places });
        var started = await guest.Room(r => r.Str("phase") == "race");
        Assert.True(started.IsNull("solo"));
        Assert.Equal(tracks[1], started.GetProperty("race").Str("trackId"));
        var cup = started.GetProperty("cupState");
        Assert.Equal(1, cup.Int("index"));
        Assert.Equal(12, cup.GetProperty("totals").Int(grid[1]));
        Assert.Equal(grid.Order(), started.GetProperty("race").Arr("slots").Select(x => x.Str("racer")).Order());
    }

    [Fact]
    public async Task Private_discovery_needs_an_active_offer_and_a_matching_approved_request()
    {
        await app.UseSettings();
        const string home = "198.51.100.48";
        await using var host = await app.NewGamer(from: home);
        await using var guest = await app.NewGamer(from: home);
        await using var other = await app.NewGamer(from: "198.51.100.49");
        await using var old = await app.NewGamer(from: home);

        async Task<JsonElement[]> Nearby(string address)
        {
            using var http = app.Http();
            http.DefaultRequestHeaders.Add("X-Forwarded-For", address);
            using var response = await http.GetAsync("/api/nearby");
            response.EnsureSuccessStatusCode();
            Assert.True(response.Headers.CacheControl?.NoStore);
            Assert.False(response.Headers.Contains("Set-Cookie"));
            return [.. (await response.Content.ReadFromJsonAsync<JsonElement>()).Arr("rooms")];
        }

        await host.Send(new { t = "create", unified = true, name = "Private name", racer = "sam", rules = new { mode = "cup", cup = "seed" } });
        var code = (await host.Room(_ => true)).Str("code")!;
        Assert.Empty(await Nearby(home));
        await host.Send(new { t = "near", show = true, name = "Private name" });
        var flag = await host.Next("nearHost");
        var listing = Assert.Single(await Nearby(home));
        Assert.Equal(["id", "label", "mode"], listing.EnumerateObject().Select(p => p.Name));
        Assert.Equal("Private name", listing.Str("label"));
        Assert.Equal(flag.Str("label"), listing.Str("label"));
        Assert.Equal("cup", listing.Str("mode"));
        await host.Send(new { t = "name", name = "Jo" });
        Assert.Equal("Jo", (await host.Next("nearHost")).Str("label"));
        Assert.Equal("Jo", Assert.Single(await Nearby(home)).Str("label"));
        Assert.Empty(await Nearby(other.From!));
        await old.Send(new { t = "near", look = true });
        Assert.Empty((await old.Next("near")).Arr("rooms"));
        await other.Send(new { t = "near", ask = flag.Str("id") });
        Assert.Equal("expired", (await other.Next("knock")).Str("status"));

        async Task<string> Ask(Gamer who)
        {
            await who.Send(new { t = "near", ask = flag.Str("id"), name = who == guest ? "  Maya  Lee " : "" });
            var request = await host.Next("knock", r => !r.TryGetProperty("status", out _));
            var pending = await who.Next("knock", r => r.Str("status") == "pending");
            Assert.Equal(request.Str("id"), pending.Str("id"));
            Assert.Equal(request.Str("label"), pending.Str("label"));
            if (who == guest) Assert.Equal("Maya Lee", pending.Str("label"));
            else
            {
                var player = app.Factory.Services.GetRequiredService<RoomManager>().Connections[who.Id].Player;
                Assert.Equal($"{BillionaireKart.Server.Data.Handles.Title(player.HandleTitle)} #{player.HandleNumber}", pending.Str("label"));
            }
            Assert.False(pending.TryGetProperty("code", out _));
            Assert.Equal(["t", "id", "label"], request.EnumerateObject().Select(p => p.Name));
            return pending.Str("id")!;
        }

        var refused = await Ask(old);
        await host.Send(new { t = "near", reply = refused, accept = false });
        var answer = await old.Next("knock");
        Assert.Equal("declined", answer.Str("status"));
        Assert.False(answer.TryGetProperty("code", out _));
        var ask = await Ask(guest);
        await host.Send(new { t = "near", show = false });
        Assert.Equal("expired", (await guest.Next("knock")).Str("status"));
        Assert.Empty(await Nearby(home));
        await host.Send(new { t = "near", show = true });
        var newFlag = await host.Next("nearHost");
        Assert.NotEqual(flag.Str("id"), newFlag.Str("id"));
        flag = newFlag;
        var valid = await Ask(guest);
        // A different device and a stale reply must both fail to grant access.
        await old.Send(new { t = "near", reply = valid, accept = true });
        await host.Send(new { t = "near", reply = ask, accept = true });
        Assert.True(await guest.Quiet(x => x.Text?.Contains(code) == true, 0.1));
        await host.Send(new { t = "near", reply = valid, accept = true });
        Assert.Equal(code, (await guest.Next("knock", r => r.Str("status") == "accepted")).Str("code"));
        var expire = await Ask(old);
        var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[code];
        await RoomManager.WithRoom(room, r => r.TickAsync(Clock.Now + 61_000));
        Assert.Equal("expired", (await old.Next("knock", r => r.Str("id") == expire)).Str("status"));
        Assert.Empty(await Nearby(home));
    }

    [Fact]
    public async Task A_departed_legacy_host_does_not_block_a_visible_private_invitation()
    {
        await app.UseSettings(new() { ["NearbyRoomsMax"] = "1", ["RoomIdleMinutes"] = "30" });
        const string home = "198.51.100.74";
        await using var old = await app.NewGamer(from: home);
        await using var host = await app.NewGamer(from: home);
        await using var guest = await app.NewGamer(from: home);
        await old.Send(new { t = "create" });
        await old.Room(_ => true);
        await old.Send(new { t = "near", show = true });
        await old.Send(new { t = "ping", c = 1 });
        await old.Next("pong");
        await host.Send(new { t = "create", unified = true });
        var code = (await host.Room(_ => true)).Str("code");
        await host.Send(new { t = "near", show = true });
        var id = (await host.Next("nearHost")).Str("id");
        await guest.Send(new { t = "near", look = true, unified = true });
        Assert.Empty((await guest.Next("near")).Arr("rooms"));
        await guest.Send(new { t = "near", ask = id });
        Assert.Equal("expired", (await guest.Next("knock")).Str("status"));

        await old.Send(new { t = "leave" });
        Assert.Equal(id, Assert.Single((await guest.Next("near")).Arr("rooms")).Str("id"));
        await guest.Send(new { t = "near", ask = id });
        var request = await guest.Next("knock");
        Assert.Equal("pending", request.Str("status"));
        await host.Send(new { t = "near", reply = request.Str("id"), accept = true });
        Assert.Equal(code, (await guest.Next("knock")).Str("code"));
    }

    [Fact]
    public async Task One_reply_settles_a_request_on_every_device_even_after_the_creator_leaves()
    {
        await app.UseSettings();
        const string home = "198.51.100.51", away = "198.51.100.52";
        await using var creator = await app.NewGamer(from: home);
        await using var phone = await app.NewGamer(from: home);
        await using var viewer = await app.NewGamer(from: away);
        await using var tv = await app.NewGamer(from: home);
        await using var alice = await app.NewGamer(from: home);
        await using var bob = await app.NewGamer(from: away);
        await creator.Send(new { t = "create", unified = true, name = "Roger" });
        var first = await creator.Room(_ => true);
        var code = first.Str("code");
        Assert.False(first.GetProperty("rules").GetProperty("nearby").GetBoolean());
        await phone.Send(new { t = "join", code, screen = creator.Id, name = "Maya" });
        await phone.Room(_ => true);
        await viewer.Send(new { t = "watch", code });
        await viewer.Room(r => r.GetProperty("watching").GetBoolean());

        static async Task<string> Advertise(Gamer who)
        {
            await who.Send(new { t = "near", show = true });
            return (await who.Next("nearHost")).Str("id")!;
        }
        static async Task<string> Ask(Gamer who, string flag)
        {
            await who.Send(new { t = "near", ask = flag });
            var pending = await who.Next("knock");
            Assert.Equal("pending", pending.Str("status"));
            return pending.Str("id")!;
        }
        static async Task Check(string id, string? status, params Gamer[] devices)
        {
            foreach (var device in devices)
            {
                var message = await device.Next("knock");
                Assert.Equal(id, message.Str("id"));
                Assert.True(message.TryGetProperty(status == null ? "label" : "status", out _));
                Assert.False(message.TryGetProperty("code", out _));
                if (status != null) Assert.Equal(status, message.Str("status"));
            }
        }

        await creator.Send(new { t = "near", show = true, name = "Roger" });
        var flag = (await creator.Next("nearHost")).Str("id")!;
        await phone.Send(new { t = "near", show = true, name = "Maya" });
        var shared = await phone.Next("nearHost");
        Assert.Equal(flag, shared.Str("id"));
        Assert.Equal("Roger", shared.Str("label"));
        await bob.Send(new { t = "near", look = true, unified = true });
        Assert.Empty((await bob.Next("near")).Arr("rooms")); // watching on this network did not advertise
        var request = await Ask(alice, flag);
        await Check(request, null, creator, phone, viewer);
        await tv.Send(new { t = "join", code, displayOnly = true });
        await tv.Room(_ => true);
        await Check(request, null, tv);
        await creator.Send(new { t = "leave" });
        Assert.Equal("Maya", (await phone.Next("nearHost")).Str("label"));
        await phone.Room(r => r.Arr("members").All(m => m.Str("id") != creator.Id.ToString()));

        // A viewer on another network may answer. The advertiser's later answer has no effect.
        await viewer.Send(new { t = "near", reply = request, accept = true });
        await Check(request, "accepted", phone, viewer, tv);
        Assert.Equal(code, (await alice.Next("knock")).Str("code"));
        await phone.Send(new { t = "near", reply = request, accept = false });
        var remote = await Advertise(viewer);
        Assert.NotEqual(flag, remote);
        await bob.Send(new { t = "near", ask = flag });
        Assert.Equal("expired", (await bob.Next("knock")).Str("status"));
        var localAsk = await Ask(alice, flag);
        var remoteAsk = await Ask(bob, remote);
        await Check(localAsk, null, phone, viewer, tv);
        await Check(remoteAsk, null, phone, viewer, tv);

        // Replacing the display restores its queue. Hiding just one network clears just that request.
        await using var back = await app.NewGamer(tv.Cookie, from: home);
        await back.Room(_ => true);
        await Check(localAsk, null, back);
        await Check(remoteAsk, null, back);
        await phone.Send(new { t = "near", show = false });
        await Check(localAsk, "expired", phone, viewer, back, alice);
        await back.Send(new { t = "near", reply = remoteAsk, accept = false });
        await Check(remoteAsk, "declined", phone, viewer, back, bob);
        await viewer.Send(new { t = "near", reply = remoteAsk, accept = true });
        Assert.True(await bob.Quiet(x => x.Text?.Contains("knock") == true, 0.1));
    }

    [Fact]
    public async Task Phones_keep_their_karts_until_opened_as_tablets()
    {
        await app.UseSettings();
        await using var phone = await app.NewGamer();
        await using var friend = await app.NewGamer();
        await phone.Send(new { t = "create", unified = true, kind = "phone", displayOnly = true, racer = "sam" });
        var first = await phone.Room(_ => true);
        Assert.Equal("sam", first.MemberOf(phone.Id).Str("racer"));
        await friend.Send(new { t = "join", code = first.Str("code"), kind = "phone", displayOnly = true, screen = phone.Id });
        var shared = await phone.Room(r => r.Arr("members").Count() == 2);
        Assert.Equal(phone.Id.ToString(), shared.MemberOf(friend.Id).Str("screen"));
        await phone.Send(new { t = "screen", id = "display", kind = "phone" });
        Assert.Equal("screen", (await phone.Next("err")).Str("code"));
        await phone.Send(new { t = "screen", id = "display", kind = "tablet" });
        var display = await phone.Room(r => r.MemberOf(phone.Id).GetProperty("displayOnly").GetBoolean());
        Assert.Equal("Blue tablet", display.MemberOf(phone.Id).Str("label"));
        Assert.Equal(phone.Id.ToString(), display.MemberOf(friend.Id).Str("screen"));

        // A kept build that attached a TV after joining can only send the original message.
        await friend.Send(new { t = "screen", id = "display" });
        var legacy = await friend.Room(r => r.MemberOf(friend.Id).GetProperty("displayOnly").GetBoolean());
        Assert.True(legacy.MemberOf(friend.Id).IsNull("racer"));
    }

    [Fact]
    public async Task One_shared_selector_four_views_and_then_individual_votes_without_repairing()
    {
        await app.UseSettings();
        await using var tv = await app.NewGamer();
        await using var pad = await app.NewGamer();
        await using var tablet = await app.NewGamer();
        await tv.Send(new { t = "create", unified = true, displayOnly = true, kind = "TV", rules = new { cc = 100 } });
        var first = await tv.Room(_ => true);
        var code = first.Str("code");
        Assert.True(first.MemberOf(tv.Id).GetProperty("displayOnly").GetBoolean());
        Assert.Equal("Blue TV", first.MemberOf(tv.Id).Str("label"));
        using var http = app.Http();
        var link = await http.GetStringAsync($"/r/{code}?screen=Blue+TV&i=abcdefgh");
        Assert.Contains($"/play?room={code}&amp;screen=Blue%20TV&amp;i=abcdefgh", link);
        Assert.DoesNotContain("screen=", await http.GetStringAsync($"/r/{code}?screen=Blue%26room%3DFFFF"));
        Assert.Equal(100, first.GetProperty("rules").Int("cc"));
        await tv.Send(new { t = "start" });
        Assert.Equal("bad", (await tv.Next("err")).Str("code"));
        await pad.Send(new { t = "preview", code });
        Assert.Equal(0, (await pad.Next("preview")).GetProperty("room").Int("watchers"));
        await pad.Send(new { t = "join", code, screen = tv.Id, kind = "phone", racer = "sam" });
        await tv.Room(r => r.Arr("members").Count() == 2);
        foreach (var n in new[] { 2, 3, 4 })
            await tv.Send(new { t = "local", key = "p" + n, name = "Guest " + n, racer = "sam" });
        var group = await tv.Room(r => r.Arr("members").Count() == 5);
        Assert.Equal(4, group.Arr("members").Where(m => !m.IsNull("racer")).Select(m => m.Str("racer")).Distinct().Count());
        await tablet.Send(new { t = "watch", code });
        await tv.Room(r => r.Int("watchers") == 1);
        await tablet.Send(new { t = "join", code, screen = tv.Id });
        Assert.Equal("screen", (await tablet.Next("err")).Str("code"));
        await tv.Send(new { t = "rules", rules = new { cpus = false } });
        await tv.Send(new { t = "start" });
        var pick = await tablet.Room(r => r.Str("phase") == "track");
        Assert.Equal("shared", Pick(pick));
        Assert.True(pick.IsNull("until"));
        await pad.Send(new { t = "highlight", id = "davos" });
        Assert.Equal("davos", (await tv.Next("highlight")).Str("id"));
        await tv.Send(new { t = "track", id = "davos" });
        await tv.Send(new { t = "track", id = "crypto-cove" });
        var race = (await pad.Room(r => r.Str("phase") == "race")).GetProperty("race");
        Assert.Equal("davos", race.Str("trackId"));
        var slots = race.Arr("slots").ToArray();
        Assert.Equal(4, slots.Length);
        Assert.Equal(3, slots.Count(x => x.Str("owner") == tv.Id.ToString()));
        Assert.All(slots, x => Assert.Equal(x.Str("owner"), x.Str("device")));
        Assert.DoesNotContain(slots, x => x.Str("member") == tv.Id.ToString());
        foreach (var x in slots)
            await (x.Str("owner") == tv.Id.ToString() ? tv : pad).Send(new { t = "finish", slot = x.Int("slot"), time = 0.5 });
        var results = await tablet.Room(r => r.Str("phase") == "results");
        Assert.True(results.IsNull("until"));
        await tablet.Send(new { t = "join", code, kind = "iPad" });
        var joined = await tv.Room(r => r.Arr("members").Count() == 6);
        Assert.Equal(0, joined.Int("watchers"));
        Assert.Equal("vote", Pick(joined));
        await tv.Send(new { t = "rules", rules = new { cc = 200 } });
        await tablet.Room(r => r.GetProperty("rules").Int("cc") == 200);
        await tablet.Send(new { t = "ready" });
        var vote = await tv.Room(r => r.Str("phase") == "track" && Pick(r) == "vote");
        Assert.Equal(200, vote.GetProperty("rules").Int("cc"));
        Assert.True(vote.IsNull("until"));
        await pad.Send(new { t = "track", id = "davos" });
        var openingBallot = await tv.Room(r => !r.IsNull("until"));
        var deadline = openingBallot.GetProperty("until").GetInt64();
        Assert.Equal(40000, deadline - openingBallot.GetProperty("honkAt").GetInt64());
        await pad.Send(new { t = "track", id = "crypto-cove" }); // delayed second tap
        await tablet.Send(new { t = "track", id = "davos" });
        var next = await tv.Room(r => !r.MemberOf(tablet.Id).IsNull("track"));
        Assert.Equal(deadline, next.GetProperty("until").GetInt64());
        foreach (var n in new[] { 2, 3, 4 }) await tv.Send(new { t = "track", local = "p" + n, id = "davos" });
        var second = await tv.Room(r => r.Str("phase") == "race" && r.GetProperty("race").Int("n") == 2);
        Assert.False(second.GetProperty("race").GetProperty("randomPick").GetBoolean());
        Assert.Equal(5, second.GetProperty("race").Arr("slots").Count());
        Assert.Equal(5, second.Arr("members").Count(m => m.Str("track") == "davos"));
        await tv.Send(new { t = "away", on = true });
        await pad.Room(r => r.Arr("members").Count(m => m.GetProperty("away").GetBoolean()) == 4);
        await using var rejoin = await app.NewGamer(tv.Cookie);
        var restored = await rejoin.Room(r => r.Str("phase") == "race");
        Assert.Equal(group.Arr("members").Select(m => m.Str("id")), restored.Arr("members").Take(5).Select(m => m.Str("id")));
    }

    [Fact]
    public async Task A_horn_is_shared_by_one_screen_and_recovers_after_five_seconds()
    {
        await app.UseSettings();
        await using var tv = await app.NewGamer();
        await using var pad = await app.NewGamer();
        await using var tablet = await app.NewGamer();
        await using var last = await app.NewGamer();
        await tv.Send(new { t = "create", unified = true });
        var code = (await tv.Room(_ => true)).Str("code")!;
        await pad.Send(new { t = "join", code, screen = tv.Id });
        await pad.Room(_ => true);
        foreach (var other in new[] { tablet, last })
        {
            await other.Send(new { t = "join", code });
            await other.Room(_ => true);
        }
        await tv.Send(new { t = "start" });
        await tv.Room(r => r.Str("phase") == "track");
        await tv.Send(new { t = "track", id = "random" });
        var one = await pad.Room(r => !r.MemberOf(tv.Id).IsNull("track"));
        Assert.True(one.MemberOf(tv.Id).IsNull("honkAt"));
        await pad.Send(new { t = "track", id = "random" });
        await tablet.Send(new { t = "track", id = "random" });
        var ready = await tv.Room(r => r.Arr("members").Count(m => !m.IsNull("track")) == 3);
        long start = ready.GetProperty("honkAt").GetInt64();
        var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[code];
        await RoomManager.WithRoom(room, r => {
            r.Honk(tv.Id, start - 1);
            r.Honk(last.Id, start);
            Assert.Equal(0, r.Honks);
            r.Honk(tv.Id, start);
            r.Honk(tablet.Id, start);
            Assert.Equal(2, r.Honks);
            r.Honk(pad.Id, start + 4999);
            Assert.Equal(2, r.Honks);
            r.Honk(pad.Id, start + 5000);
            Assert.Equal(3, r.Honks);
            return Task.CompletedTask;
        });
        var after = await last.Room(r => r.Int("honks") == 3);
        long Next(Guid id) => after.MemberOf(id).GetProperty("honkAt").GetInt64();
        Assert.Equal(start + 10000, Next(tv.Id));
        Assert.Equal(Next(tv.Id), Next(pad.Id));
        Assert.Equal(start + 5000, Next(tablet.Id));
        Assert.Equal(ready.GetProperty("until").GetInt64(), after.GetProperty("until").GetInt64());
        await last.Send(new { t = "track", id = "random" });
        var result = (await last.Room(r => r.Str("phase") == "race")).GetProperty("race");
        Assert.True(result.GetProperty("randomPick").GetBoolean());
        Assert.NotEqual("random", result.Str("trackId"));
        Assert.Equal(result.Str("trackId"), (await tv.Room(r => r.Str("phase") == "race")).GetProperty("race").Str("trackId"));
    }

    [Fact]
    public async Task A_private_vote_waits_for_a_pick_then_uses_the_ballots_in_at_timeout()
    {
        await app.UseSettings(new() { ["PrivateTrackPickSeconds"] = "0.5" });
        await using var a = await app.NewGamer();
        await using var b = await app.NewGamer();
        await a.Send(new { t = "create", unified = true });
        var code = (await a.Room(_ => true)).Str("code");
        await b.Send(new { t = "join", code });
        await b.Room(_ => true);
        await a.Send(new { t = "start" });
        var vote = await b.Room(r => r.Str("phase") == "track");
        Assert.True(vote.IsNull("until"));
        await Task.Delay(650);
        await b.Send(new { t = "track", id = "davos", pick = "vote" });
        var timed = await a.Room(r => r.Str("phase") == "track" && !r.IsNull("until"));
        Assert.True(timed.IsNull("honkAt"));
        var race = await a.Room(r => r.Str("phase") == "race");
        Assert.Equal("davos", race.GetProperty("race").Str("trackId"));
    }

    [Fact]
    public async Task The_last_driver_can_watch_or_leave_a_screen_behind_and_restore_the_group()
    {
        await app.UseSettings();
        await using var tv = await app.NewGamer();
        await using var phone = await app.NewGamer();
        await using var viewer = await app.NewGamer();
        await tv.Send(new { t = "create", unified = true, kind = "TV", displayOnly = true });
        string code = (await tv.Room(_ => true)).Str("code")!;
        await tv.Send(new { t = "watch", code });
        var empty = await tv.Room(r => r.GetProperty("watching").GetBoolean());
        Assert.Empty(empty.Arr("members"));
        Assert.Equal(1, empty.Int("watchers"));
        await tv.Send(new { t = "join", code, kind = "TV", displayOnly = true });
        await tv.Room(r => r.Int("watchers") == 0);
        await viewer.Send(new { t = "watch", code });
        await phone.Send(new { t = "join", code, screen = tv.Id, racer = "sam" });
        await tv.Room(r => r.Arr("members").Count() == 2 && r.Int("watchers") == 1);
        await tv.Send(new { t = "watch", code }); // A phone still needs this display.
        Assert.Equal("screen", (await tv.Next("err")).Str("code"));
        await phone.Send(new { t = "start" });
        await tv.Room(r => r.Str("phase") == "track");
        await tv.Send(new { t = "back" });
        await tv.Room(r => r.Str("phase") == "lobby");
        await tv.Send(new { t = "start" });
        await tv.Room(r => r.Str("phase") == "track");
        await tv.Send(new { t = "track", id = "davos" });
        var race = (await phone.Room(r => r.Str("phase") == "race")).GetProperty("race");
        foreach (var slot in race.Arr("slots"))
            await phone.Send(new { t = "finish", slot = slot.Int("slot"), time = 0.5 });
        await viewer.Room(r => r.Str("phase") == "results");
        await phone.Send(new { t = "watch", code });
        var waiting = await viewer.Room(r => r.Int("watchers") == 2);
        Assert.Equal("lobby", waiting.Str("phase"));
        Assert.True(Assert.Single(waiting.Arr("members")).GetProperty("displayOnly").GetBoolean());
        await viewer.Send(new { t = "join", code, screen = tv.Id });
        var playing = await viewer.Room(r => !r.GetProperty("watching").GetBoolean());
        Assert.Equal(tv.Id.ToString(), playing.MemberOf(viewer.Id).Str("screen"));
        Assert.Equal(1, playing.Int("watchers"));

        await tv.Send(new { t = "leave" });
        var own = await viewer.Room(r => r.Arr("members").Count() == 1);
        Assert.Equal(viewer.Id.ToString(), own.MemberOf(viewer.Id).Str("screen"));
        await viewer.Send(new { t = "leave" });
        var alone = await phone.Room(r => !r.Arr("members").Any());
        Assert.True(alone.GetProperty("watching").GetBoolean());
    }

    [Fact]
    public async Task A_private_preview_keeps_screen_routing_but_withholds_nicknames_until_join_or_watch()
    {
        await app.UseSettings();
        await using var host = await app.NewGamer();
        await using var guest = await app.NewGamer();
        await host.Send(new { t = "create", unified = true, kind = "Mac", name = "Maya" });
        await host.Send(new { t = "local", key = "pad", name = "Jules" });
        var room = await host.Room(r => r.Arr("members").Count() == 2);
        var code = room.Str("code");
        await guest.Send(new { t = "preview", code });
        var preview = (await guest.Next("preview")).GetProperty("room");
        Assert.Equal(2, preview.Arr("members").Count());
        Assert.All(preview.Arr("members"), m => Assert.True(m.IsNull("name")));
        Assert.Equal(room.MemberOf(host.Id).Str("screenHint"), preview.MemberOf(host.Id).Str("screenHint"));
        Assert.False(app.Factory.Services.GetRequiredService<RoomManager>().MemberOf.ContainsKey(guest.Id));

        await guest.Send(new { t = "watch", code });
        var watching = await guest.Room(r => r.GetProperty("watching").GetBoolean());
        Assert.Equal("Maya", watching.MemberOf(host.Id).Str("name"));
        Assert.Equal("Jules", watching.Arr("members").Single(m => m.Str("local") == "pad").Str("name"));
        await guest.Send(new { t = "join", code, screen = host.Id });
        var joined = await guest.Room(r => !r.GetProperty("watching").GetBoolean());
        Assert.Equal(host.Id.ToString(), joined.MemberOf(guest.Id).Str("screen"));
        Assert.Equal("Maya", joined.MemberOf(host.Id).Str("name"));
        Assert.Equal("Jules", joined.Arr("members").Single(m => m.Str("local") == "pad").Str("name"));
    }

    [Fact]
    public async Task Preview_routes_legacy_codes_without_claiming_a_kart_or_disclosing_the_roster()
    {
        await app.UseSettings();
        await using var peer = await app.NewGamer();
        await using var guest = await app.NewGamer();
        foreach (bool publicRoom in new[] { false, true })
        {
            await peer.Send(new { t = publicRoom ? "find" : "create" });
            var code = (await peer.Room(r => r.GetProperty("public").GetBoolean() == publicRoom)).Str("code");
            await guest.Send(new { t = "preview", code });
            var preview = (await guest.Next("preview")).GetProperty("room");
            Assert.Equal(code, preview.Str("code"));
            Assert.Equal(publicRoom, preview.GetProperty("public").GetBoolean());
            Assert.False(preview.TryGetProperty("members", out _));
        }
        var rooms = app.Factory.Services.GetRequiredService<RoomManager>();
        string pad;
        do pad = System.Security.Cryptography.RandomNumberGenerator.GetString(Wire.RoomCodeLetters, 4);
        while (!rooms.ReserveControllerCode(pad));
        try
        {
            await guest.Send(new { t = "preview", code = pad });
            Assert.Equal("controller", (await guest.Next("err")).Str("code"));
            Assert.False(rooms.MemberOf.ContainsKey(guest.Id));
        }
        finally { rooms.ReleaseControllerCode(pad); }
    }

    [Fact]
    public async Task A_legacy_store_build_cannot_move_a_unified_room_onto_its_old_menus()
    {
        await app.UseSettings();
        const string current = "fedecccccccccc", legacy = "aabbccdddddddd";
        await app.Deploy(current, legacy);
        try
        {
            await using var web = await app.NewGamer(race: current, move: "any");
            await using var store = await app.NewGamer(race: legacy, move: "none");
            await web.Send(new { t = "create", unified = true });
            var code = (await web.Room(_ => true)).Str("code");
            await store.Send(new { t = "join", code });
            Assert.Equal("version", (await store.Next("err")).Str("code"));
            await web.Send(new { t = "start" });
            Assert.Equal("shared", Pick(await web.Room(r => r.Str("phase") == "track")));
            await store.Send(new { t = "create" });
            var oldCode = (await store.Room(_ => true)).Str("code");
            await web.Send(new { t = "join", code = oldCode });
            Assert.Equal(legacy, (await web.Next("old")).Str("race"));
        }
        finally { await app.Deploy(null); }
    }

    [Fact]
    public async Task Local_presets_follow_the_same_seat_across_devices_reconnects_and_cup_rounds()
    {
        await app.UseSettings();
        await using var host = await app.NewGamer();
        await using var friend = await app.NewGamer();
        await host.Send(new { t = "create", unified = true, racer = "sam", rules = new { mode = "cup", cup = "seed", cpus = false } });
        var initial = await host.Room(_ => true);
        var code = initial.Str("code");
        foreach (var handle in new object[] { new { title = 1000, number = 7 }, new { title = 6, number = 0 },
                     new { title = 6, number = 10000 }, new { title = "6", number = 1 }, new { title = 6 } })
        {
            await host.Send(new { t = "local", key = "bad", handle });
            Assert.Equal("bad", (await host.Next("err")).Str("code"));
        }
        await host.Send(new { t = "local", key = "pad", racer = "elon", handle = new { title = 0, number = 1 } });
        var lobby = await host.Room(r => r.Arr("members").Any(x => x.Str("local") == "pad"));
        Assert.Equal(2, lobby.Arr("members").Count());
        var seat = lobby.Arr("members").Single(x => x.Str("local") == "pad");
        var id = seat.GetProperty("id").GetGuid();
        Assert.True(seat.IsNull("name"));
        Assert.Equal(1, seat.GetProperty("handle").Int("number"));
        await host.Send(new { t = "local", key = "pad", name = "Kit" });
        await host.Room(r => r.MemberOf(id).Str("name") == "Kit");

        // The same input key on another device addresses a different seat.
        await friend.Send(new { t = "join", code });
        await friend.Send(new { t = "local", key = "pad", handle = new { title = 6, number = 42 } });
        var group = await friend.Room(r => r.Arr("members").Count() == 4);
        Assert.Equal(1, group.MemberOf(id).GetProperty("handle").Int("number"));
        Assert.Equal(42, group.Arr("members").Single(x => x.Str("local") == "pad" && x.Str("device") == friend.Id.ToString()).GetProperty("handle").Int("number"));
        await host.Send(new { t = "start" });
        var first = await host.Room(r => r.Str("phase") == "race");
        foreach (var slot in first.GetProperty("race").Arr("slots"))
            await (slot.Str("owner") == host.Id.ToString() ? host : friend).Send(new { t = "finish", slot = slot.Int("slot"), time = 0.5 });
        await host.Room(r => r.Str("phase") == "results");
        await host.Send(new { t = "local", key = "pad", handle = new { title = 1098, number = 9999 } });
        var edited = await friend.Room(r => r.MemberOf(id).GetProperty("handle").Int("number") == 9999);
        Assert.Equal("Kit", edited.MemberOf(id).Str("name"));
        Assert.Equal("elon", edited.MemberOf(id).Str("racer"));
        Assert.Equal(initial.MemberOf(host.Id).GetProperty("handle").GetRawText(), edited.MemberOf(host.Id).GetProperty("handle").GetRawText());
        await host.Send(new { t = "local", key = "pad", name = "" });
        await friend.Room(r => r.MemberOf(id).IsNull("name"));
        await using var back = await app.NewGamer(host.Cookie);
        await back.Room(_ => true);
        await back.Send(new { t = "ready" });
        var next = await friend.Room(r => r.Str("phase") == "race");
        Assert.Equal("elon", next.SlotOf(id).Str("racer"));
        Assert.True(next.MemberOf(id).IsNull("name"));
        Assert.Equal(1098, next.MemberOf(id).GetProperty("handle").Int("title"));
        Assert.Equal(9999, next.MemberOf(id).GetProperty("handle").Int("number"));
    }

    [Fact]
    public async Task A_shared_screen_cup_runs_all_four_rounds_without_CPUs_and_keeps_its_viewer()
    {
        await app.UseSettings();
        await using var host = await app.NewGamer();
        await using var viewer = await app.NewGamer();
        await host.Send(new { t = "create", unified = true, racer = "sam", rules = new { mode = "cup", cup = "seed" } });
        var code = (await host.Room(_ => true)).Str("code")!;
        await viewer.Send(new { t = "watch", code });
        await host.Send(new { t = "local", key = "pad", racer = "elon" });
        await host.Room(r => r.Int("watchers") == 1 && r.Arr("members").Count() == 2);
        await host.Send(new { t = "rules", rules = new { cpus = false } });
        await host.Send(new { t = "start" });
        var tracks = app.Settings.Current.Cups["seed"];
        Assert.Equal(4, tracks.Count);
        for (int i = 0; i < tracks.Count; i++)
        {
            var current = await viewer.Room(r => r.Str("phase") == "race" && r.GetProperty("race").Int("n") == i + 1);
            var race = current.GetProperty("race");
            Assert.Equal(tracks[i], race.Str("trackId"));
            Assert.Equal(i, current.GetProperty("cupState").Int("index"));
            Assert.True(current.GetProperty("watching").GetBoolean());
            var slots = race.Arr("slots").ToArray();
            Assert.Equal(2, slots.Length);
            foreach (var slot in slots)
            {
                Assert.Equal(host.Id.ToString(), slot.Str("owner"));
                Assert.False(slot.IsNull("member"));
                await host.Send(new { t = "finish", slot = slot.Int("slot"), time = slot.Str("racer") == "sam" ? 0.4 : 0.6 });
            }
            var results = await viewer.Room(r => r.Str("phase") == "results");
            var cup = results.GetProperty("cupState");
            Assert.Empty(cup.Arr("available"));
            Assert.Equal(15 * (i + 1), cup.GetProperty("totals").Int("sam"));
            Assert.Equal(12 * (i + 1), cup.GetProperty("totals").Int("elon"));
            if (i == 0)
            {
                await viewer.Send(new { t = "join", code });
                Assert.Equal("full", (await viewer.Next("err")).Str("code"));
            }
            await host.Send(new { t = "ready" });
        }
        var done = await viewer.Room(r => r.Str("phase") == "lobby");
        Assert.Equal(60, done.GetProperty("cupState").GetProperty("totals").Int("sam"));
        Assert.Equal(1, done.Int("watchers"));
        Assert.Equal(2, done.Arr("members").Count());
        await host.Send(new { t = "local", key = "pad", remove = true });
        await host.Send(new { t = "watch", code });
        await viewer.Room(r => r.Int("watchers") == 2 && !r.Arr("members").Any());
        var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[code];
        await RoomManager.WithRoom(room, r => r.TickAsync(Clock.Now + 86_400_000));
        Assert.False(room.Closed);
        await viewer.Send(new { t = "join", code, racer = "elon" });
        var back = await viewer.Room(r => !r.GetProperty("watching").GetBoolean());
        Assert.Equal(code, back.Str("code"));
        Assert.Equal(viewer.Id.ToString(), back.Str("host"));
        Assert.Equal(1, back.Int("watchers"));
    }

    [Fact]
    public async Task Solo_is_decided_at_confirmation_and_an_invitation_can_be_used_mid_race()
    {
        await app.UseSettings();
        var manager = app.Factory.Services.GetRequiredService<RoomManager>();
        await using var host = await app.NewGamer();
        await using var guest = await app.NewGamer();
        await host.Send(new { t = "create", unified = true, racer = "sam" });
        var code = (await host.Room(_ => true)).Str("code")!;
        await host.Send(new { t = "start", solo = true });
        await host.Room(r => r.Str("phase") == "track");

        // The second device arrives after the host opened the picker. A stale tap
        // must neither leave it behind nor cast a ballot. The guest then leaves.
        var choice = new { t = "track", id = "davos", pick = "shared", solo = true };
        await guest.Send(new { t = "join", code });
        await guest.Room(r => Pick(r) == "vote");
        await host.Send(choice);
        await host.Room(r => Pick(r) == "vote");
        await guest.Send(new { t = "leave" });
        await host.Room(r => Pick(r) == "shared" && r.Arr("members").Count() == 1);
        await host.Send(choice);
        var local = await host.Next("solo");
        Assert.Equal(code, local.Str("code"));
        Assert.Equal("davos", local.Str("trackId"));
        var waiting = await host.Room(r => !r.IsNull("solo"));
        Assert.Equal(host.Id.ToString(), waiting.GetProperty("solo").Str("owner"));
        Assert.Equal("lobby", waiting.Str("phase"));
        Assert.True(waiting.IsNull("race") && waiting.IsNull("until"));
        Assert.Null(manager.Rooms[code].Race);

        // The same friend reopens the original link. They can pick a kart,
        // but cannot change the rules, end the solo run, or start another race.
        await guest.Send(new { t = "join", code, name = "Maya" });
        await host.Room(r => r.Arr("members").Count() == 2);
        await guest.Send(new { t = "soloDone" });
        await guest.Send(new { t = "rules", rules = new { cc = 50 } });
        await guest.Send(new { t = "start" });
        await guest.Send(new { t = "name", name = "Maya 2" });
        var held = await host.Room(r => r.MemberOf(guest.Id).Str("name") == "Maya 2");
        Assert.Equal(waiting.GetProperty("rules").Int("cc"), held.GetProperty("rules").Int("cc"));
        Assert.False(held.IsNull("solo"));
        await host.Send(new { t = "soloDone" });
        await guest.Room(r => r.IsNull("solo") && r.Str("phase") == "lobby");
        await guest.Send(new { t = "leave" });
        await host.Room(r => r.IsNull("solo") && r.Arr("members").Count() == 1);

        // Even an empty second display needs the live race.
        await host.Send(new { t = "start", solo = true });
        await host.Room(r => r.Str("phase") == "track");
        await guest.Send(new { t = "join", code, displayOnly = true });
        await guest.Room(r => r.Str("phase") == "track");
        await host.Send(choice);
        var race = (await guest.Room(r => r.Str("phase") == "race")).GetProperty("race");
        foreach (var slot in race.Arr("slots"))
            await host.Send(new { t = "finish", slot = slot.Int("slot"), time = 0.5 });
        await guest.Room(r => r.Str("phase") == "results");
        await guest.Send(new { t = "leave" });
        await host.Room(r => r.Str("phase") == "results" && r.Arr("members").Count() == 1);
        await host.Send(new { t = "ready", replay = true, solo = true });
        Assert.Equal("davos", (await host.Next("solo")).Str("trackId"));
        var replay = await host.Room(r => !r.IsNull("solo"));
        Assert.True(replay.IsNull("last") && replay.IsNull("race"));
    }

    [Fact]
    public async Task A_recent_drop_keeps_the_network_grid_but_older_seats_can_rejoin_a_local_race_at_the_finish()
    {
        await app.UseSettings(new() { ["SeatHoldSeconds"] = "10" });
        await using var host = await app.NewGamer();
        await using var friend = await app.NewGamer();
        await using var tv = await app.NewGamer();
        await host.Send(new { t = "create", unified = true });
        var code = (await host.Room(_ => true)).Str("code")!;
        await friend.Send(new { t = "join", code, name = "Maya" });
        await tv.Send(new { t = "join", code, displayOnly = true });
        await host.Room(r => r.Arr("members").Count() == 3);
        friend.Abort();
        tv.Abort();
        await host.Room(r => r.Arr("members").Count(m => m.GetProperty("connected").GetBoolean()) == 1);
        await host.Send(new { t = "start", solo = true });
        await host.Send(new { t = "track", id = "davos", pick = "shared", solo = true });
        var grid = (await host.Room(r => r.Str("phase") == "race")).GetProperty("race");
        foreach (var slot in grid.Arr("slots"))
            await host.Send(new { t = "finish", slot = slot.Int("slot"), time = 0.5 });
        await host.Room(r => r.Str("phase") == "results");

        var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[code];
        await RoomManager.WithRoom(room, r =>
        {
            foreach (var m in r.Members.Where(m => !m.Connected)) m.DisconnectedAt -= 11_000;
            return r.TickAsync(Clock.Now);
        });
        await host.Send(new { t = "ready", replay = true, solo = true });
        await host.Next("solo");
        await using var back = await app.NewGamer(friend.Cookie);
        var waiting = await back.Room(r => !r.IsNull("solo"));
        Assert.Equal(3, waiting.Arr("members").Count());
        Assert.Equal("Maya", waiting.MemberOf(friend.Id).Str("name"));
        await host.Send(new { t = "soloDone" });
        await back.Room(r => r.Str("phase") == "lobby" && r.IsNull("solo"));
    }

    [Fact]
    public async Task A_local_cup_can_move_courses_reconnect_and_free_the_lobby_after_a_drop()
    {
        await app.UseSettings();
        await using var driver = await app.NewGamer();
        await using var guest = await app.NewGamer();
        await driver.Send(new { t = "create", unified = true, rules = new { mode = "cup", cup = "seed" } });
        var code = (await driver.Room(_ => true)).Str("code")!;
        await driver.Send(new { t = "start", solo = true });
        var waiting = await driver.Room(r => !r.IsNull("solo"));
        Assert.True(waiting.IsNull("cupState"));
        Assert.True(waiting.GetProperty("solo").IsNull("lap"));

        // A late arrival sees the latest lap immediately, without any kart feed.
        var progress = new { t = "soloStatus", lap = 2, laps = 3, paused = true };
        await driver.Send(progress);
        await driver.Room(r => r.GetProperty("solo").GetProperty("paused").GetBoolean());
        await guest.Send(new { t = "join", code });
        var status = (await guest.Room(_ => true)).GetProperty("solo");
        Assert.Equal(2, status.Int("lap"));
        Assert.Equal(3, status.Int("laps"));
        Assert.True(status.GetProperty("paused").GetBoolean());
        Assert.Equal("racing", status.Str("stage"));

        // Non-owner, duplicate, and malformed updates must not trigger a broadcast.
        await guest.Send(new { t = "soloStatus", lap = 1, laps = 3, paused = false });
        await guest.Send(new { t = "name", name = "Maya" });
        Assert.Equal("Maya", (await guest.Room(_ => true)).MemberOf(guest.Id).Str("name"));
        await driver.Send(progress);
        await driver.Send(new { t = "soloStatus", lap = 4, laps = 3, paused = false });
        await driver.Send(new { t = "soloStatus", lap = 1, laps = 3, paused = "no" });
        await driver.Send(new { t = "soloStatus", lap = 1, laps = 3, paused = false, stage = "unknown" });
        await driver.Send(new { t = "soloStatus", lap = 3, laps = 3, paused = false, stage = "results" });
        var results = (await guest.Room(_ => true)).GetProperty("solo");
        Assert.Equal("results", results.Str("stage"));
        Assert.False(results.GetProperty("paused").GetBoolean());

        await driver.Send(new { t = "soloTrack", id = "bliss-hills" });
        var next = (await guest.Room(r => r.GetProperty("solo").Str("trackId") == "bliss-hills")).GetProperty("solo");
        Assert.True(next.IsNull("lap") && next.IsNull("laps"));
        Assert.Equal("racing", next.Str("stage"));
        // The writer can close before Detach gets the room lock. A tick in
        // that gap must preserve the same reconnect grace as a normal drop.
        var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[code];
        await RoomManager.WithRoom(room, async r =>
        {
            r.Find(driver.Id)!.Conn!.Close(System.Net.WebSockets.WebSocketCloseStatus.NormalClosure, "offline");
            await r.TickAsync(Clock.Now + 100);
            Assert.NotNull(r.Solo);
        });
        driver.Abort();
        await guest.Room(r => !r.MemberOf(driver.Id).GetProperty("connected").GetBoolean());
        await using var back = await app.NewGamer(driver.Cookie);
        Assert.Equal("bliss-hills", (await back.Room(_ => true)).GetProperty("solo").Str("trackId"));
        await guest.Room(r => r.MemberOf(driver.Id).GetProperty("connected").GetBoolean());
        back.Abort();
        await guest.Room(r => !r.MemberOf(driver.Id).GetProperty("connected").GetBoolean());
        await RoomManager.WithRoom(room, r => r.TickAsync(Clock.Now + 16_000));
        await guest.Room(r => r.IsNull("solo"));
        await guest.Send(new { t = "start" });
        var race = await guest.Room(r => r.Str("phase") == "race");
        Assert.Equal(0, race.GetProperty("cupState").Int("index"));
    }

    [Fact]
    public async Task New_viewers_can_opt_into_a_seat_at_results_without_displacing_anyone()
    {
        await app.UseSettings(new() { ["MaxMembersPerRoom"] = "2" });
        await using var driver = await app.NewGamer();
        await using var first = await app.NewGamer();
        await using var second = await app.NewGamer();
        await using var spectator = await app.NewGamer();
        await driver.Send(new { t = "create", unified = true, racer = "sam" });
        var code = (await driver.Room(_ => true)).Str("code")!;
        await driver.Send(new { t = "start" });
        await driver.Send(new { t = "track", id = "davos" });
        var race = (await driver.Room(r => r.Str("phase") == "race")).GetProperty("race");

        await spectator.Send(new { t = "watch", code, queue = true });
        await spectator.Room(r => r.GetProperty("queued").GetBoolean());
        await spectator.Send(new { t = "watch", code });
        await spectator.Room(r => !r.GetProperty("queued").GetBoolean());
        await first.Send(new { t = "watch", code, queue = true, kind = "phone", screen = Guid.NewGuid(), name = " Maya " });
        await first.Room(r => r.GetProperty("queued").GetBoolean());
        await second.Send(new { t = "watch", code, queue = true });
        var watching = await driver.Room(r => r.Int("queuedCount") == 2);
        Assert.Equal(3, watching.Int("watchers"));
        Assert.Single(watching.Arr("members"));
        Assert.False(watching.GetProperty("queued").GetBoolean());

        foreach (var slot in race.Arr("slots"))
            await driver.Send(new { t = "finish", slot = slot.Int("slot"), time = 0.5 });
        var seated = await first.Room(r => r.Str("phase") == "results");
        Assert.False(seated.GetProperty("watching").GetBoolean());
        Assert.Equal(first.Id.ToString(), seated.MemberOf(first.Id).Str("screen"));
        Assert.Equal("Maya", seated.MemberOf(first.Id).Str("name"));
        Assert.Equal(0, seated.Int("queuedCount"));
        Assert.Equal(2, seated.Int("watchers"));
        Assert.DoesNotContain(seated.GetProperty("last").Arr("results"), r => r.Str("member") == first.Id.ToString());
        foreach (var other in new[] { second, spectator })
        {
            var full = await other.Room(r => r.Str("phase") == "results");
            Assert.True(full.GetProperty("watching").GetBoolean());
            Assert.False(full.GetProperty("queued").GetBoolean());
        }

        // Lost the connection before the finish. Replaying the invitation on
        // return should take a newly available seat immediately, exactly once.
        await first.Send(new { t = "leave" });
        await second.Room(r => r.Arr("members").Count() == 1);
        await second.Send(new { t = "watch", code, queue = true });
        var late = await second.Room(r => !r.GetProperty("watching").GetBoolean());
        Assert.Equal(2, late.Arr("members").Count());
        await second.Send(new { t = "watch", code, queue = true });
        Assert.False((await second.Room(_ => true)).GetProperty("watching").GetBoolean());
    }

    [Fact]
    public async Task A_single_driver_with_a_viewer_can_race_replay_and_share_a_cup()
    {
        await app.UseSettings();
        await using var a = await app.NewGamer();
        await using var b = await app.NewGamer();
        await a.Send(new { t = "create", unified = true, racer = "sam", rules = new { cpus = false } });
        var code = (await a.Room(_ => true)).Str("code");
        await b.Send(new { t = "watch", code });
        await a.Room(r => r.Int("watchers") == 1);
        await a.Send(new { t = "start", solo = true });
        await a.Room(r => r.Str("phase") == "track");
        await a.Send(new { t = "track", id = "davos", pick = "shared", solo = true });
        var race = (await b.Room(r => r.Str("phase") == "race")).GetProperty("race");
        Assert.Equal(8, race.Arr("slots").Count());
        Assert.Single(race.Arr("slots"), x => !x.IsNull("member"));
        foreach (var x in race.Arr("slots")) await a.Send(new { t = "finish", slot = x.Int("slot"), time = 0.5 });
        await a.Room(r => r.Str("phase") == "results");
        await a.Send(new { t = "ready", replay = true, solo = true });
        var replay = await b.Room(r => r.Str("phase") == "race" && r.GetProperty("race").Int("n") == 2);
        Assert.Equal("davos", replay.GetProperty("race").Str("trackId"));
        await b.Send(new { t = "leave" });
        await a.Send(new { t = "create", unified = true, racer = "sam", rules = new { mode = "cup", cup = "seed" } });
        code = (await a.Room(r => r.Str("phase") == "lobby" && r.Str("code") != code)).Str("code");
        await b.Send(new { t = "watch", code });
        await a.Room(r => r.Int("watchers") == 1);
        await a.Send(new { t = "start", solo = true });
        var cup = (await b.Room(r => r.Str("phase") == "race" && r.Str("code") == code)).GetProperty("race");
        foreach (var x in cup.Arr("slots")) await a.Send(new { t = "finish", slot = x.Int("slot"), time = 0.5 });
        var points = (await b.Room(r => r.Str("phase") == "results")).GetProperty("cupState");
        var next = points.Arr("available").First().GetString()!;
        await b.Send(new { t = "join", code, racer = "sam" });
        var joined = await a.Room(r => r.Arr("members").Count() == 2);
        Assert.Equal(next, joined.MemberOf(b.Id).Str("racer"));
        await a.Send(new { t = "ready" });
        var round = await b.Room(r => r.Str("phase") == "race" && r.GetProperty("cupState").Int("index") == 1);
        Assert.Equal(points.GetProperty("totals").Int(next), round.GetProperty("cupState").GetProperty("totals").Int(next));
    }

    [Fact]
    public async Task Two_phones_vote_while_their_display_is_gone_and_share_again_on_reconnect()
    {
        await app.UseSettings();
        await using var tv = await app.NewGamer();
        await using var a = await app.NewGamer();
        await using var b = await app.NewGamer();
        await tv.Send(new { t = "create", unified = true, displayOnly = true });
        var code = (await tv.Room(_ => true)).Str("code");
        foreach (var phone in new[] { a, b })
        {
            await phone.Send(new { t = "join", code, screen = tv.Id });
            await phone.Room(_ => true);
        }
        await a.Send(new { t = "start" });
        Assert.Equal("shared", Pick(await b.Room(r => r.Str("phase") == "track")));
        tv.Abort();
        var split = await a.Room(r => !r.MemberOf(tv.Id).GetProperty("connected").GetBoolean());
        Assert.Equal("vote", Pick(split));
        Assert.True(split.IsNull("until"));
        await a.Send(new { t = "track", id = "davos", pick = "shared" }); // the old selector's confirmation
        await a.Send(new { t = "track", id = "crypto-cove", pick = "vote" });
        var ballot = await b.Room(r => !r.MemberOf(a.Id).IsNull("track"));
        Assert.Equal("crypto-cove", ballot.MemberOf(a.Id).Str("track"));
        Assert.False(ballot.IsNull("until"));

        await using var back = await app.NewGamer(tv.Cookie);
        var shared = await back.Room(_ => true);
        Assert.Equal("shared", Pick(shared));
        Assert.True(shared.IsNull("until"));
        Assert.True(shared.MemberOf(a.Id).IsNull("track"));
        await b.Send(new { t = "track", id = "crypto-cove", pick = "vote" }); // this ballot was in flight
        await b.Send(new { t = "track", id = "davos", pick = "shared" });
        var grid = await back.Room(r => r.Str("phase") == "race");
        Assert.Equal("davos", grid.GetProperty("race").Str("trackId"));
        await back.Send(new { t = "loaded", showing = true });
        await a.Room(r => r.MemberOf(tv.Id).GetProperty("showing").GetBoolean());
        await using var relaunch = await app.NewGamer(tv.Cookie);
        var again = await relaunch.Room(_ => true);
        Assert.False(again.MemberOf(tv.Id).GetProperty("showing").GetBoolean());
        Assert.Equal(tv.Id.ToString(), again.MemberOf(a.Id).Str("screen"));
        Assert.False(again.MemberOf(tv.Id).GetProperty("hints").GetBoolean(), "an older screen never said that it shows hints");
        await relaunch.Send(new { t = "loaded", showing = true, hints = true });
        await a.Room(r => r.MemberOf(tv.Id) is var m && m.GetProperty("showing").GetBoolean() && m.GetProperty("hints").GetBoolean());
        // After an explicit leave the former driver can come back as a spectator.
        await b.Send(new { t = "leave" });
        await b.Send(new { t = "watch", code });
        await b.Room(r => r.GetProperty("watching").GetBoolean());
    }

    [Fact]
    public async Task Reclaim_only_the_seat_needed_for_a_local_control_or_a_display_changing_to_a_driver()
    {
        await app.UseSettings(new() { ["MaxMembersPerRoom"] = "4", ["SeatHoldSeconds"] = "1" });
        await using var screen = await app.NewGamer();
        await using var group = await app.NewGamer();
        await screen.Send(new { t = "create", unified = true, displayOnly = true });
        var code = (await screen.Room(_ => true)).Str("code")!;
        await group.Send(new { t = "join", code });
        foreach (var key in new[] { "p2", "p3", "p4" }) await group.Send(new { t = "local", key });
        await screen.Room(r => r.GetProperty("full").GetBoolean());
        group.Abort();
        await screen.Room(r => !r.MemberOf(group.Id).GetProperty("connected").GetBoolean());
        await screen.Send(new { t = "local", key = "kbd" });
        Assert.Equal("full", (await screen.Next("err")).Str("code"));
        var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[code];
        await RoomManager.WithRoom(room, r => {
            foreach (var m in r.Members.Where(m => m.Device == group.Id)) m.DisconnectedAt -= 2000;
            return r.TickAsync(Clock.Now);
        });
        var available = await screen.Room(r => !r.GetProperty("full").GetBoolean());
        Assert.Equal(4, available.Arr("members").Count(m => m.GetProperty("reclaimable").GetBoolean()));
        await screen.Send(new { t = "local", key = "kbd" });
        var one = await screen.Room(r => r.Arr("members").Any(m => m.Str("local") == "kbd"));
        Assert.Equal(3, one.Arr("members").Count(m => m.GetProperty("reclaimable").GetBoolean()));
        await screen.Send(new { t = "screen", id = "own" });
        var two = await screen.Room(r => !r.MemberOf(screen.Id).GetProperty("displayOnly").GetBoolean());
        Assert.Equal(2, two.Arr("members").Count(m => m.GetProperty("reclaimable").GetBoolean()));
        await using var back = await app.NewGamer(group.Cookie);
        var restored = await back.Room(_ => true);
        Assert.Equal(4, restored.Arr("members").Count());
        Assert.Equal(2, restored.Arr("members").Count(m => m.Str("device") == group.Id.ToString()));
        Assert.All(restored.Arr("members"), m => Assert.False(m.GetProperty("reclaimable").GetBoolean()));
        Assert.True(restored.GetProperty("full").GetBoolean());
    }

    [Fact]
    public async Task A_screen_hint_is_stable_before_sharing_and_cannot_follow_a_reused_label()
    {
        await app.UseSettings();
        await using var mac = await app.NewGamer();
        await using var tablet = await app.NewGamer();
        await using var phone = await app.NewGamer();
        await using var guest = await app.NewGamer();
        await mac.Send(new { t = "create", unified = true, kind = "Mac" });
        var solo = await mac.Room(_ => true);
        var code = solo.Str("code")!;
        var hint = solo.MemberOf(mac.Id).Str("screenHint");
        Assert.Matches("^[0-9a-f]{10}$", hint);
        Assert.True(solo.MemberOf(mac.Id).IsNull("label"));
        using var http = app.Http();
        Assert.Contains($"/play?room={code}&amp;screen={hint}", await http.GetStringAsync($"/r/{code}?screen={hint}"));
        await tablet.Send(new { t = "join", code, kind = "iPad" });
        var separate = await tablet.Room(_ => true);
        Assert.All(separate.Arr("members"), m => Assert.True(m.IsNull("label")));
        Assert.NotEqual(hint, separate.MemberOf(tablet.Id).Str("screenHint"));

        await mac.Send(new { t = "local", key = "p2" });
        var firstSplit = await mac.Room(r => r.Arr("members").Count() == 3);
        Assert.All(firstSplit.Arr("members").Where(m => m.Str("device") == mac.Id.ToString()), m =>
        {
            Assert.Equal("Blue Mac", m.Str("label"));
            Assert.Equal(hint, m.Str("screenHint"));
        });
        await mac.Send(new { t = "local", key = "p3" });
        await phone.Send(new { t = "join", code, screen = mac.Id });
        await mac.Room(r => r.Arr("members").Count() == 5);
        var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[code];
        async Task Drop(Gamer device)
        {
            device.Abort();
            await mac.Room(r => !r.MemberOf(device.Id).GetProperty("connected").GetBoolean());
            await RoomManager.WithRoom(room, r =>
            {
                r.Find(device.Id)!.DisconnectedAt -= 31_000;
                return r.TickAsync(Clock.Now);
            });
            // The grid is not full. A full screen still needs a refresh when the place opens.
            await mac.Room(r => r.MemberOf(device.Id).GetProperty("reclaimable").GetBoolean());
        }
        await Drop(phone);
        await guest.Send(new { t = "join", code, screen = mac.Id });
        var replaced = await guest.Room(_ => true);
        Assert.Equal(4, replaced.Arr("members").Count(m => m.Str("screen") == mac.Id.ToString()));
        Assert.DoesNotContain(replaced.Arr("members"), m => m.Str("id") == phone.Id.ToString());
        foreach (var key in new[] { "p2", "p3" }) await mac.Send(new { t = "local", key, remove = true });
        await mac.Room(r => r.Arr("members").Count() == 3);
        await Drop(guest);
        await mac.Send(new { t = "screen", id = tablet.Id });
        var moved = await mac.Room(r => r.MemberOf(mac.Id).Str("screen") == tablet.Id.ToString());
        Assert.Equal(guest.Id.ToString(), moved.MemberOf(guest.Id).Str("screen"));
        Assert.Equal("Blue Mac", moved.MemberOf(mac.Id).Str("label"));
        await mac.Send(new { t = "leave" });
        await tablet.Room(r => !r.Arr("members").Any(m => m.Str("id") == mac.Id.ToString()));
        await using var other = await app.NewGamer();
        await other.Send(new { t = "join", code, displayOnly = true, kind = "Mac" });
        var display = (await other.Room(_ => true)).MemberOf(other.Id);
        Assert.Equal("Blue Mac", display.Str("label"));
        Assert.NotEqual(hint, display.Str("screenHint"));
    }

    [Fact]
    public async Task Cancelling_a_solo_flyover_preserves_the_groups_no_CPU_cup()
    {
        await app.UseSettings();
        await using var a = await app.NewGamer();
        await using var b = await app.NewGamer();
        await using var viewer = await app.NewGamer();
        await a.Send(new { t = "create", unified = true, rules = new { mode = "cup", cup = "seed", cpus = false } });
        var code = (await a.Room(_ => true)).Str("code");
        await b.Send(new { t = "join", code });
        await viewer.Send(new { t = "watch", code });
        await viewer.Room(r => r.Arr("members").Count() == 2);
        await a.Send(new { t = "start" });
        var first = (await viewer.Room(r => r.Str("phase") == "race")).GetProperty("race");
        foreach (var slot in first.Arr("slots"))
            await (slot.Str("owner") == a.Id.ToString() ? a : b).Send(new { t = "finish", slot = slot.Int("slot"), time = 0.2 });
        await viewer.Room(r => r.Str("phase") == "results");

        await app.UseSettings(new() { ["RaceStartLeadSeconds"] = "8" });
        b.Abort();
        await viewer.Room(r => !r.MemberOf(b.Id).GetProperty("connected").GetBoolean());
        await a.Send(new { t = "ready" });
        var solo = await viewer.Room(r => r.Str("phase") == "race");
        Assert.Equal(8, solo.GetProperty("race").Arr("slots").Count());
        Assert.True(solo.GetProperty("rules").GetProperty("cpus").GetBoolean());
        a.Abort();
        var cancelled = await viewer.Room(r => r.Str("phase") == "results");
        Assert.False(cancelled.GetProperty("rules").GetProperty("cpus").GetBoolean());

        await using var again = await app.NewGamer(a.Cookie);
        await using var other = await app.NewGamer(b.Cookie);
        await viewer.Room(r => r.Arr("members").All(m => m.GetProperty("connected").GetBoolean()));
        await again.Send(new { t = "ready" });
        var retry = await viewer.Room(r => r.Str("phase") == "race");
        Assert.Equal(1, retry.GetProperty("cupState").Int("index"));
        Assert.Equal(2, retry.GetProperty("race").Arr("slots").Count());
    }

    [Fact]
    public async Task A_drop_during_the_next_cup_flyover_keeps_the_last_results_and_retries_that_round()
    {
        await app.UseSettings();
        await using var driver = await app.NewGamer();
        await using var viewer = await app.NewGamer();
        await using var rival = await app.NewGamer();
        await driver.Send(new { t = "create", unified = true, rules = new { mode = "cup", cup = "seed" } });
        var code = (await driver.Room(_ => true)).Str("code");
        await viewer.Send(new { t = "watch", code });
        await viewer.Room(r => r.GetProperty("watching").GetBoolean());
        await rival.Send(new { t = "join", code });
        await rival.Room(_ => true);
        await driver.Send(new { t = "start" });
        var grid = (await driver.Room(r => r.Str("phase") == "race")).GetProperty("race");
        foreach (var slot in grid.Arr("slots"))
            await (slot.Str("owner") == driver.Id.ToString() ? driver : rival).Send(new { t = "finish", slot = slot.Int("slot"), time = 0.2 });
        var first = await viewer.Room(r => r.Str("phase") == "results");
        await rival.Send(new { t = "leave" });
        await viewer.Room(r => r.Arr("members").Count() == 1);
        await app.UseSettings(new() { ["RaceStartLeadSeconds"] = "8" });
        await driver.Send(new { t = "ready" });
        var second = await viewer.Room(r => r.Str("phase") == "race");
        // A departed driver becomes an AI. No ninth racer appears in the standings.
        Assert.Equal(grid.Arr("slots").Select(s => s.Str("racer")).Order(),
            second.GetProperty("race").Arr("slots").Select(s => s.Str("racer")).Order());
        driver.Abort();
        var waiting = await viewer.Room(r => !r.MemberOf(driver.Id).GetProperty("connected").GetBoolean());
        Assert.Equal("results", waiting.Str("phase"));
        Assert.Equal(0, waiting.GetProperty("cupState").Int("index"));
        Assert.Equal(first.GetProperty("cupState").GetProperty("totals").GetRawText(), waiting.GetProperty("cupState").GetProperty("totals").GetRawText());
        await using var again = await app.NewGamer(driver.Cookie);
        await again.Room(_ => true);
        await again.Send(new { t = "ready" });
        var retry = await viewer.Room(r => r.Str("phase") == "race");
        Assert.Equal(1, retry.GetProperty("cupState").Int("index"));
        Assert.Equal(second.GetProperty("race").Str("trackId"), retry.GetProperty("race").Str("trackId"));
    }
}
