using System.Text.Json;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

[Collection("app")]
public sealed class WatchingTests(TestApp app)
{
    RoomManager Rooms => app.Factory.Services.GetRequiredService<RoomManager>();
    static bool Watching(JsonElement room) => room.GetProperty("watching").GetBoolean();

    static async Task Refused(Gamer g, object message, string code = "bad")
    {
        await g.Send(message);
        Assert.Equal(code, (await g.Next("err")).Str("code"));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Losing_the_other_driver_during_the_flyover_returns_everyone_to_the_room(bool isPublic)
    {
        await app.UseSettings(new() { ["RaceStartLeadSeconds"] = "30", ["TrackPickSeconds"] = "30" });
        try
        {
            await using var a = await app.NewGamer();
            await using var b = await app.NewGamer();
            await using var view = await app.NewGamer();
            await a.Send(new { t = isPublic ? "find" : "create" });
            var code = (await a.Room(_ => true)).Str("code")!;
            await b.Send(new { t = "join", code });
            if (isPublic)
            {
                await a.Room(r => r.Str("phase") == "track");
                foreach (var g in new[] { a, b }) await g.Send(new { t = "track", id = "random" });
            }
            else
            {
                await a.Send(new { t = "rules", rules = new { mode = "cup", cup = "seed" } });
                await a.Send(new { t = "racer", id = "elon" });
                await b.Send(new { t = "racer", id = "sam" });
                await a.Room(r => r.Arr("members").Count(m => !m.IsNull("racer")) == 2);
                await a.Send(new { t = "start" });
            }
            await a.Room(r => r.Str("phase") == "race");
            await view.Send(new { t = "watch", code });
            await view.Room(Watching);

            // A hidden page is still a driver. Someone arriving now only watches until the next race.
            await a.Send(new { t = "ping", c = 1, drive = false });
            await a.Send(new { t = "away", on = true });
            Assert.Equal("race", (await view.Room(r => r.MemberOf(a.Id).GetProperty("away").GetBoolean())).Str("phase"));
            await using var late = await app.NewGamer();
            await late.Send(new { t = "join", code });
            Assert.True((await late.Room(_ => true)).MemberOf(late.Id).GetProperty("spectating").GetBoolean());
            await late.Send(new { t = "ev", e = new { k = "hit" } });
            await late.Send(new { t = "ping", c = 2 });
            await late.Next("pong");
            await b.Send(new { t = "ev", e = new { k = "hit" } });
            Assert.Equal(b.Id.ToString(), (await view.Next("ev")).Str("from"));

            if (isPublic)
            {
                await late.Send(new { t = "leave" });
                await a.Room(r => r.Arr("members").Count() == 3);
                await a.Room(r => r.Arr("members").Count() == 2);
                b.Abort();
            }
            else await b.Send(new { t = "leave" });

            var lobby = await a.Room(r => r.Str("phase") == "lobby");
            Assert.True(lobby.IsNull("race") && lobby.IsNull("until") && lobby.IsNull("cupState") && lobby.IsNull("last"));
            Assert.All(lobby.Arr("members"), m =>
            {
                Assert.True(m.IsNull("track"));
                Assert.False(m.GetProperty("spectating").GetBoolean());
                Assert.False(m.GetProperty("away").GetBoolean());
            });
            Assert.True(Watching(await view.Room(r => r.Str("phase") == "lobby")));
            Assert.Empty(Rooms.Rooms[code].Find(a.Id)!.Raced);
            if (!isPublic) Assert.False((await late.Room(r => r.Str("phase") == "lobby")).MemberOf(late.Id).GetProperty("spectating").GetBoolean());
        }
        finally { await app.UseSettings(); }
    }

    [Fact]
    public async Task A_public_viewer_follows_full_races_without_owning_a_kart_or_affecting_results()
    {
        await app.UseSettings(new() { ["MaxMembersPerRoom"] = "2", ["OwnerSilenceSeconds"] = "30", ["TrackPickSeconds"] = "30" });
        try
        {
            await using var a = await app.NewGamer();
            await using var b = await app.NewGamer();
            await using var view = await app.NewGamer();
            await a.Send(new { t = "find" });
            var code = (await a.Room(_ => true)).Str("code")!;
            await Refused(view, new { t = "watch" }, "no_race");  // nobody racing yet
            await b.Send(new { t = "find" });
            await a.Room(r => r.Str("phase") == "track");
            await a.Send(new { t = "track", id = "random" });
            await b.Send(new { t = "track", id = "random" });
            var race = await a.Room(r => r.Str("phase") == "race");
            Assert.False(Watching(race));
            await Refused(a, new { t = "watch", code });   // a driver cannot change roles during a race
            int slot = race.SlotOf(a.Id).Int("slot");
            var saved = Gamer.Snapshot(slot, 17, 2);
            await a.SendBinary(saved);
            Assert.Equal(saved, await b.NextBinary());

            var count = Rooms.ConnectedCount;
            await view.Send(new { t = "watch" });
            var live = await view.Room(Watching);
            Assert.Equal(code, live.Str("code"));
            Assert.Equal(count - 1, Rooms.ConnectedCount);
            Assert.False(Rooms.MemberOf.ContainsKey(view.Id));
            Assert.Equal(2, live.Arr("members").Count());
            Assert.True(JsonElement.DeepEquals(race.GetProperty("race"), live.GetProperty("race")));
            await view.Send(new { t = "loaded", showing = true });
            Assert.Equal(saved, await view.NextBinary());
            var frame = Gamer.Snapshot(slot, 18, 3);
            await a.SendBinary(frame);
            Assert.Equal(frame, await view.NextBinary());
            await a.Send(new { t = "ev", e = new { k = "hit" } });
            Assert.Equal(a.Id.ToString(), (await view.Next("ev")).Str("from"));

            await view.SendBinary(Gamer.Snapshot(slot, 99, 90));
            await Refused(view, Array.Empty<int>());
            await Refused(view, new { t = "join", code });
            await Refused(view, new { t = "ev", e = new { k = "hit" } });
            await Refused(view, new { t = "finish", slot, time = 0.1 });
            await view.Send(new { t = "loaded" });
            Assert.Equal(frame, await view.NextBinary());   // no forged snapshot
            Assert.True(await a.Quiet(f => f.Binary != null || f.Text?.Contains("\"t\":\"ev\"") == true, 0.1));

            foreach (var s in race.GetProperty("race").Arr("slots"))
                await (s.Str("owner") == a.Id.ToString() ? a : b).Send(new { t = "finish", slot = s.Int("slot"), time = 0.1 });
            var results = await view.Room(r => r.Str("phase") == "results");
            Assert.True(Watching(results));
            Assert.DoesNotContain(results.GetProperty("last").Arr("results"), r => r.Str("member") == view.Id.ToString());
            using var scope = app.Factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<KartDb>();
            Assert.Equal(0, (await db.Players.AsNoTracking().SingleAsync(p => p.Id == view.Id)).Races);
            await Refused(view, new { t = "ready" });
            await Refused(view, new { t = "join", code }, "full");
            foreach (var driver in new[] { a, b }) await driver.Send(new { t = "ready" });
            Assert.True(Watching(await view.Room(r => r.Str("phase") == "track")));
            await Refused(view, new { t = "track", id = "random" });
            foreach (var driver in new[] { a, b }) await driver.Send(new { t = "track", id = "random" });
            var next = await view.Room(r => r.Str("phase") == "race");
            Assert.True(Watching(next));
            Assert.Equal(2, next.GetProperty("race").Int("n"));
            foreach (var driver in new[] { a, b }) await driver.Send(new { t = "leave" });
            Assert.Equal("no_room", (await view.Next("err")).Str("code"));
            Assert.Null(Rooms.Connections[view.Id].Watching);
        }
        finally { await app.UseSettings(); }
    }

    [Fact]
    public async Task A_friend_can_watch_by_code_reconnect_and_take_a_free_seat()
    {
        await app.UseSettings(new() { ["MaxMembersPerRoom"] = "2" });
        try
        {
            await using var a = await app.NewGamer();
            await using var b = await app.NewGamer();
            await using var c = await app.NewGamer();
            await a.Send(new { t = "create" });
            var code = (await a.Room(_ => true)).Str("code")!;
            await b.Send(new { t = "join", code });
            await b.Room(r => r.Arr("members").Count() == 2);
            await a.Send(new { t = "watch", code });
            Assert.Equal(b.Id.ToString(), Assert.Single((await a.Room(Watching)).Arr("members")).Str("id"));
            Assert.False(Rooms.MemberOf.ContainsKey(a.Id));
            a.Abort();
            await using var back = await app.NewGamer(a.Cookie);
            await back.Send(new { t = "watch", code = code.ToLowerInvariant() });
            await back.Room(Watching);
            await Refused(back, new { t = "start" });
            await Refused(back, new { t = "rules", rules = new { cc = 50 } });
            await Refused(back, new { t = "racer", id = "elon" });
            await c.Send(new { t = "join", code });
            await back.Room(r => Watching(r) && r.Arr("members").Count() == 2);
            await Refused(back, new { t = "join", code }, "full");
            await c.Send(new { t = "leave" });
            await back.Room(r => Watching(r) && r.Arr("members").Count() == 1);
            await back.Send(new { t = "join", code, name = "Sam" });
            var joined = await back.Room(r => !Watching(r));
            Assert.Equal("Sam", joined.MemberOf(a.Id).Str("name"));
            Assert.Equal(code, Rooms.MemberOf[a.Id].Code);
            await back.Send(new { t = "racer", id = "elon" });
            await b.Send(new { t = "racer", id = "sam" });
            await b.Room(r => r.Arr("members").Count(m => !m.IsNull("racer")) == 2);
            await b.Send(new { t = "start" });
            await b.Room(r => r.Str("phase") == "track");
            foreach (var driver in new[] { b, back }) await driver.Send(new { t = "track", id = "davos" });
            await b.Room(r => r.Str("phase") == "race");
            await Refused(c, new { t = "watch" }, "no_race");  // no discovery of a private race
            await Refused(c, new { t = "watch", code = "?" }, "no_room");
            await c.Send(new { t = "watch", code });
            var live = await c.Room(Watching);
            Assert.Equal("race", live.Str("phase"));
            Assert.Equal(a.Id.ToString(), live.SlotOf(a.Id).Str("owner"));
            await c.Send(new { t = "leave" });
            await c.Send(new { t = "ping", c = 1 });
            await c.Next("pong");
            await b.Send(new { t = "ev", e = new { k = "hit" } });
            await back.Next("ev");
            Assert.True(await c.Quiet(f => f.Text?.Contains("\"t\":\"ev\"") == true, 0.1));
        }
        finally { await app.UseSettings(); }
    }

    [Fact]
    public async Task A_viewer_can_take_a_reclaimable_seat_while_the_member_list_still_looks_full()
    {
        await app.UseSettings(new() { ["MaxMembersPerRoom"] = "2", ["SeatHoldSeconds"] = "1", ["FriendsSeatHoldMinutes"] = "20" });
        try
        {
            await using var a = await app.NewGamer();
            await using var b = await app.NewGamer();
            await using var view = await app.NewGamer();
            await a.Send(new { t = "create" });
            var code = (await a.Room(_ => true)).Str("code")!;
            await b.Send(new { t = "join", code });
            await a.Room(r => r.GetProperty("full").GetBoolean());
            await view.Send(new { t = "watch", code });
            Assert.True((await view.Room(Watching)).GetProperty("full").GetBoolean());
            b.Abort();
            var dropped = await view.Room(r => !r.MemberOf(b.Id).GetProperty("connected").GetBoolean());
            Assert.True(dropped.GetProperty("full").GetBoolean());
            await Refused(view, new { t = "join", code }, "full");

            var open = await view.Room(r => !r.GetProperty("full").GetBoolean());
            Assert.True(Watching(open));
            Assert.Equal(open.Int("capacity"), open.Arr("members").Count());
            Assert.True(await view.Quiet(f => f.Text?.Contains("\"t\":\"room\"") == true, 0.3));
            await view.Send(new { t = "join", code });
            var seated = await view.Room(r => !Watching(r));
            Assert.True(seated.GetProperty("full").GetBoolean());
            Assert.Equal(new[] { a.Id, view.Id }, seated.Arr("members").Select(m => m.GetProperty("id").GetGuid()));
        }
        finally { await app.UseSettings(); }
    }

    [Fact]
    public async Task A_private_viewer_keeps_the_invitation_open_when_every_driver_leaves()
    {
        await app.UseSettings(new() { ["RoomIdleMinutes"] = "1" });
        await using var a = await app.NewGamer();
        await using var b = await app.NewGamer();
        await using var c = await app.NewGamer();
        await a.Send(new { t = "create" });
        var code = (await a.Room(_ => true)).Str("code")!;
        var room = Rooms.Rooms[code];
        Task Later() => RoomManager.WithRoom(room, r => r.TickAsync(Clock.Now + 120_000));
        await a.Send(new { t = "rules", rules = new { cc = 100 } });
        await a.Send(new { t = "watch", code });
        var alone = await a.Room(Watching);
        Assert.Empty(alone.Arr("members"));
        Assert.True(alone.IsNull("host"));
        await Later();
        Assert.False(room.Closed);
        await b.Send(new { t = "watch", code });
        Assert.Empty((await b.Room(Watching)).Arr("members"));
        await a.Send(new { t = "join", code });
        Assert.Equal(a.Id.ToString(), (await a.Room(r => !Watching(r))).Str("host"));
        await a.Send(new { t = "racer", id = "elon" });
        await c.Send(new { t = "join", code });
        await c.Send(new { t = "racer", id = "sam" });
        await b.Room(r => r.Arr("members").Count(m => !m.IsNull("racer")) == 2);
        await c.Send(new { t = "start" });
        await b.Room(r => r.Str("phase") == "track");
        foreach (var driver in new[] { a, c }) await driver.Send(new { t = "track", id = "davos" });
        await b.Room(r => r.Str("phase") == "race");
        foreach (var driver in new[] { a, c }) await driver.Send(new { t = "leave" });
        var reset = await b.Room(r => !r.Arr("members").Any());
        Assert.True(Watching(reset));
        Assert.Equal("lobby", reset.Str("phase"));
        Assert.True(reset.IsNull("race"));
        Assert.Equal(100, reset.GetProperty("rules").Int("cc"));
        await Later();
        Assert.False(room.Closed);
        await b.Send(new { t = "leave" });
        await b.Send(new { t = "ping", c = 1 });
        await b.Next("pong");
        await Later();
        Assert.True(room.Closed);
        Assert.False(Rooms.Rooms.ContainsKey(code));
    }

    [Fact]
    public async Task Watch_live_can_follow_a_public_race_on_a_kept_version()
    {
        const string current = "cccccccccccccc", kept = "aaaaaaaaaaaaaa";
        await app.UseSettings();
        await app.Deploy(current, kept);
        try
        {
            await using var a = await app.NewGamer(race: kept, move: "none");
            await using var b = await app.NewGamer(race: kept, move: "none");
            await using var view = await app.NewGamer(race: current, move: "any");
            await a.Send(new { t = "find" });
            var code = (await a.Room(_ => true)).Str("code");
            await Refused(view, new { t = "watch", follow = true }, "no_race");
            await b.Send(new { t = "find" });
            await a.Room(r => r.Str("phase") == "track");
            await a.Send(new { t = "track", id = "random" });
            await b.Send(new { t = "track", id = "random" });
            await a.Room(r => r.Str("phase") == "race");
            await Refused(view, new { t = "watch" }, "no_race");
            await view.Send(new { t = "watch", follow = true });
            var hint = await view.Next("watchMove");
            Assert.Equal((code, kept), (hint.Str("code"), hint.Str("race")));
            Assert.Null(Rooms.Connections[view.Id].Watching);
            Assert.False(Rooms.MemberOf.ContainsKey(view.Id));
        }
        finally { await app.Deploy(null); }
    }

    [Fact]
    public async Task A_viewer_cannot_move_the_room_to_another_version()
    {
        const string current = "cccccccccccccc", kept = "aaaaaaaaaaaaaa";
        await app.UseSettings();
        await app.Deploy(current, kept);
        try
        {
            await using var a = await app.NewGamer(race: current, move: "any");
            await using var store = await app.NewGamer(race: kept, move: "none");
            await using var view = await app.NewGamer(race: current, move: "any");
            await a.Send(new { t = "create" });
            var code = (await a.Room(_ => true)).Str("code")!;
            await Refused(store, new { t = "watch", code }, "version");
            await view.Send(new { t = "watch", code });
            await view.Room(Watching);
            Assert.Equal(current, Rooms.Rooms[code].Version);
            await store.Send(new { t = "join", code });
            Assert.Equal("version", (await view.Next("err")).Str("code"));
            Assert.Null(Rooms.Connections[view.Id].Watching);
            // An older browser still gets a version error. Only an unseated browser
            // asking to follow the room gets a hint, with no reservation or join.
            await Refused(view, new { t = "watch", code }, "version");
            await using var fixedViewer = await app.NewGamer(race: current, move: "none");
            await Refused(fixedViewer, new { t = "watch", code, follow = true }, "version");
            await view.Send(new { t = "watch", code, follow = true });
            var hint = await view.Next("watchMove");
            Assert.Equal((code, kept), (hint.Str("code"), hint.Str("race")));
            Assert.Null(Rooms.Connections[view.Id].Watching);
            Assert.False(Rooms.MemberOf.ContainsKey(view.Id));
            await using var spectator = await app.NewGamer(race: kept, move: "any");
            await spectator.Send(new { t = "watch", code });
            Assert.Equal(2, (await spectator.Room(Watching)).Arr("members").Count());
            await spectator.Send(new { t = "leave" });
            await spectator.Send(new { t = "ping", c = 1 });
            await spectator.Next("pong");
            Assert.Null(Rooms.Connections[spectator.Id].Watching);
            Assert.False(Rooms.MemberOf.ContainsKey(spectator.Id));
            Assert.Equal(kept, Rooms.Rooms[code].Version);
            await store.Send(new { t = "leave" });
            await a.Room(r => r.Arr("members").Count() == 1);
            await view.Send(new { t = "watch", code });
            await view.Room(Watching);
            await view.Send(new { t = "join", code });
            Assert.Contains((await view.Room(r => !Watching(r))).Arr("members"), m => m.Str("id") == view.Id.ToString());
        }
        finally { await app.Deploy(null); }
    }
}
