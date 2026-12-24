using System.Net;
using System.Text;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>Who told whom: a link's code is followed from the one who sent it to the one who opened it, and time in a friends' room ties people together.</summary>
[Collection("app")]
public sealed class NetworkTests(TestApp app)
{
    async Task<T> Db<T>(Func<KartDb, Task<T>> ask)
    {
        using var scope = app.Factory.Services.CreateScope();
        return await ask(scope.ServiceProvider.GetRequiredService<KartDb>());
    }
    Task<Network> Load() => Db(Network.Load);

    async Task Visit(Guid visitor, string? cookie, int minutesAgo, object context, params (string Name, object Props)[] events)
    {
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), at = now - minutesAgo * 60_000L;
        var v = JsonSerializer.SerializeToNode(context)!.AsObject();
        v["visitor"] = visitor.ToString(); v["visit"] = Guid.NewGuid().ToString(); v["started"] = at;
        var body = new { v, sent = now, live = false, e = events.Select((x, i) => new { n = x.Name, t = at + 1000 * (i + 1), s = i + 1, p = x.Props }) };
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "text/plain") };
        req.Headers.Add("Origin", TestApp.Origin);
        req.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36");
        if (cookie != null) req.Headers.Add("Cookie", cookie);
        Assert.Equal(HttpStatusCode.NoContent, (await app.Http().SendAsync(req)).StatusCode);
    }

    static string Code() => Guid.NewGuid().ToString("N")[..10];

    [Fact]
    public async Task A_link_is_followed_to_whoever_opened_it_and_rooms_tie_friends_together()
    {
        await app.UseSettings(new() { ["ResultsSeconds"] = "1" });
        await using var host = await app.NewGamer();
        await using var friend = await app.NewGamer();
        await using var stranger = await app.NewGamer();
        Guid hostAt = Guid.NewGuid(), friendAt = Guid.NewGuid(), neighborAt = Guid.NewGuid(), readerAt = Guid.NewGuid(), strangerAt = Guid.NewGuid();
        string hostOwn = Code(), friendOwn = Code(), invite = Code(), sent = Code(), share = "Net" + Code();

        // The host shares a result. WhatsApp asks for its picture, and a person who opens the link keeps its code on the way into the game.
        var form = new MultipartFormDataContent { { new StringContent(share), "id" }, { new StringContent("race"), "mode" }, { new StringContent("elon"), "racer" }, { new StringContent("davos"), "track" }, { new StringContent("100"), "cc" }, { new StringContent("Beat me"), "title" }, { new StringContent("At Davos"), "description" } };
        form.Add(new ByteArrayContent([0xFF, 0xD8, 0xFF, 0xE0]), "image", "card.jpg");
        Assert.Equal(HttpStatusCode.Created, (await app.Http().SendAsync(new HttpRequestMessage(HttpMethod.Post, "/api/shares") { Content = form, Headers = { { "Cookie", host.Cookie } } })).StatusCode);
        async Task<string> Open(string agent) { var req = new HttpRequestMessage(HttpMethod.Get, $"/s/{share}?i={sent}"); req.Headers.TryAddWithoutValidation("User-Agent", agent); return await (await app.Http().SendAsync(req)).Content.ReadAsStringAsync(); }
        await Open("WhatsApp/2.26.50.10 A");
        Assert.Contains($"&i={sent}", (await Open("Mozilla/5.0 (iPhone) Safari/604.1")).Replace("\\u0026", "&"));
        Assert.Equal(["WhatsApp", null], await Db(db => db.LinkViews.Where(x => x.ShareId == share && x.Code == sent).OrderBy(x => x.Id).Select(x => x.App).ToListAsync()));

        // The host sends a room link; the friend opens it, and they race. The friend's copy of the address brings a neighbor, the shared result a reader.
        await host.Send(new { t = "create" });
        var code = (await host.Room(_ => true)).Str("code")!;
        await friend.Send(new { t = "join", code });
        await host.Room(r => r.Arr("members").Count() == 2);
        await host.Send(new { t = "racer", id = "elon" });
        await friend.Send(new { t = "racer", id = "sam" });
        await host.Room(r => r.Arr("members").All(m => !m.IsNull("racer")));
        await host.Send(new { t = "rules", rules = new { mode = "single", cc = 100, level = "hard", cpus = true, pick = "vote" } });
        await host.Send(new { t = "start" });
        await host.Room(r => r.Str("phase") == "track");
        await host.Send(new { t = "track", id = "davos" }); await friend.Send(new { t = "track", id = "davos" });
        var race = await host.Room(r => r.Str("phase") == "race");
        await Task.Delay(200);
        for (int s = 0; s < 6; s++) await host.Send(new { t = "finish", slot = s, time = 0.4 });
        await host.Send(new { t = "finish", slot = race.SlotOf(host.Id).Int("slot"), time = 0.2 });
        await friend.Send(new { t = "finish", slot = race.SlotOf(friend.Id).Int("slot"), time = 0.3 });
        await host.Room(r => r.Str("phase") == "results");
        await friend.Send(new { t = "leave" });
        await host.Room(r => r.Arr("members").Count() == 1);
        await host.Send(new { t = "leave" });
        for (int i = 0; i < 50 && await Db(db => db.RoomStays.CountAsync(s => s.Code == code && s.LeftAt != null)) < 2; i++) { await Task.Delay(50); await app.Factory.Services.GetRequiredService<RoomLog>().FlushAsync(); }
        var stays = await Db(db => db.RoomStays.AsNoTracking().Where(s => s.PlayerId == host.Id || s.PlayerId == friend.Id).OrderBy(s => s.JoinedAt).ToListAsync());
        Assert.Equal([(host.Id, true), (friend.Id, false)], stays.Select(s => (s.PlayerId, s.Host)));
        Assert.All(stays, s => { Assert.False(s.Public); Assert.NotNull(s.LeftAt); Assert.Equal([1], s.Races); });

        await Visit(hostAt, host.Cookie, 120, new { landing = "home", code = hostOwn }, ("invite", new { room = code, code = invite, how = "shared" }), ("share", new { how = "shared", id = share, code = sent }));
        await Visit(friendAt, friend.Cookie, 60, new { landing = "room", room = code, via = invite, code = friendOwn }, ("race_start", new { race = 1, track = "davos", mode = "race" }));
        await Visit(neighborAt, null, 40, new { landing = "home", via = friendOwn, code = Code() });
        await Visit(readerAt, null, 30, new { landing = "challenge", share, via = sent, code = Code() });
        // Someone the game itself put in a race with the host: no friend of theirs
        await Visit(strangerAt, stranger.Cookie, 20, new { landing = "home", code = Code() });
        await Db(async db =>
        {
            var room = Guid.NewGuid(); var at = DateTimeOffset.UtcNow.AddMinutes(-15);
            foreach (var p in new[] { host.Id, stranger.Id }) db.RoomStays.Add(new RoomStay { Id = Guid.NewGuid(), Room = room, Code = "ZZZZ", Public = true, PlayerId = p, JoinedAt = at, LeftAt = at.AddMinutes(5), Races = [1] });
            return await db.SaveChangesAsync();
        });
        Assert.Equal("friend", await Db(db => db.AnalyticsVisits.Where(v => v.VisitorId == neighborAt).Select(v => v.Channel).SingleAsync()));

        var b = await app.Book(); Person h = b.Of(host.Id), f = b.Of(friendAt), n = b.Of(neighborAt), r = b.Of(readerAt), x = b.Of(stranger.Id);
        Assert.Equal((h, Told.Room, f, Told.Link, h, Told.Shared), (f.By, f.ByHow, n.By, n.ByHow, r.By, r.ByHow));
        Assert.Null(h.By); Assert.Equal(2, h.Brought.Count);
        Tie With(Person one, Person other) => one.Bonds.Single(t => t.Who == other).Tie; var tie = With(h, f);
        Assert.Equal((1, 1, 1, "1 day together, 1 race"), (tie.Rooms, tie.Days, tie.Races, string.Join(", ", tie.Why.Split(", ").Take(2))));
        Assert.True(tie.Closeness > With(h, r).Closeness && tie.Closeness < 100); Assert.False(With(h, x).Real);
        var net = b.Network; Assert.Equal([n.Id, f.Id, h.Id, r.Id], net.Path(net.Of(n.Id)!, net.Of(r.Id)!)!.Select(p => p.Id)); Assert.Null(net.Path(net.Of(h.Id)!, net.Of(x.Id)!));
        var shared = b.Shares.Single(s => s.Id == share); Assert.Equal(h, shared.By); Assert.Equal([r], shared.Opened); Assert.Equal([r], shared.Brought); Assert.Equal(["WhatsApp"], shared.Sent);

        // The admin's pages say so.
        var admin = await app.Admin;
        foreach (var shown in new[] { h.Name, "together" }) Assert.Contains(shown, await admin.Read($"/admin/people/all/{h.Id}+{f.Id}".Replace("+", "%2B")));
        Assert.Contains("Between them", await admin.Read($"/admin/people/all/{h.Id}%2B{n.Id}")); Assert.Contains("Never met", await admin.Read($"/admin/people/all/{f.Id}%2B{x.Id}"));
        Assert.Contains("one person now", await admin.Read($"/admin/people/all/{h.Id}%2B{hostAt}")); Assert.Contains("not here any more", await admin.Read($"/admin/people/all/{h.Id}%2B{Guid.NewGuid()}"));
        Assert.Contains(f.Name, await admin.Read("/admin/explore/map")); Assert.Contains("WhatsApp", await admin.Read("/admin/growth/shared/" + share));

        // The admin's own name for someone shows everywhere the admin looks, whichever of their browsers it is, and nowhere else.
        async Task Call(Guid visitor, string name) { await app.Book(); await admin.Press($"/admin/people/all/{visitor}", "name", new() { ["id"] = visitor.ToString(), [name.Length > 0 ? "name" : "clear"] = name.Length > 0 ? name : "yes" }); }
        await Call(friendAt, "  Dana   from climbing ");
        await Call(neighborAt, "Dana’s neighbor");
        await Visit(Guid.NewGuid(), friend.Cookie, 5, new { landing = "home", code = Code() });
        await app.Book(); foreach (var page in new[] { $"/admin/people/all/{friend.Id}", $"/admin/people/all/{h.Id}%2B{f.Id}", "/admin/explore/map", "/admin/people/all", $"/admin/people/all/{hostAt}" }) Assert.Contains("Dana from climbing", await admin.Read(page));
        Assert.Contains("Dana’s neighbor", await admin.Read("/admin/people/all"));
        await using (var again = await app.NewGamer(friend.Cookie))
        {
            await again.Send(new { t = "create" });
            var mine = await again.Room(_ => true);
            Assert.DoesNotContain("Dana", mine.GetRawText());
            // the names they type with friends are kept too: the one used most, and all of them on their page
            await again.Send(new { t = "name", name = "Danimal" });
            await again.Room(m => m.MemberOf(friend.Id).Str("name") == "Danimal");
            await app.Book(); Assert.Contains("as “Danimal”", await admin.Read("/admin/racing/online"));
            await again.Send(new { t = "leave" });
        }
        await using (var again = await app.NewGamer(friend.Cookie))
            foreach (var typed in new[] { "danimal", "Dee" })
            {
                await again.Send(new { t = "create" });
                await again.Room(m => m.GetProperty("members").GetArrayLength() == 1);
                await again.Send(new { t = "name", name = typed });
                await again.Room(m => m.MemberOf(friend.Id).Str("name") == typed);
                await again.Send(new { t = "leave" });
                await Task.Delay(100);
            }
        await app.Factory.Services.GetRequiredService<RoomLog>().FlushAsync();
        b = await app.Book(); Assert.Equal(["danimal", "Dee"], b.Of(friendAt).Typed);   // the one used most first, however it is written
        Assert.Equal(("Dana from climbing", NameKind.Mine), (b.Of(friendAt).Name, b.Of(friendAt).NameIs)); Assert.Contains("Dee", await admin.Read($"/admin/people/all/{friendAt}"));
        await Call(friendAt, ""); b = await app.Book(); Assert.Equal(("danimal", NameKind.Typed), (b.Of(friendAt).Name, b.Of(friendAt).NameIs));
        // nothing the game reads has any of it
        Assert.DoesNotContain("animal", await app.Http().GetStringAsync("/api/stats"));
        await Call(friendAt, "Dana from climbing");
        await Call(neighborAt, "");
        Assert.DoesNotContain("Dana’s neighbor", await admin.Read("/admin/people/all"));

        // The friend deletes their data: nothing of it is left to tie them to anyone.
        var delete = new HttpRequestMessage(HttpMethod.Post, "/api/player/delete") { Content = new StringContent(JsonSerializer.Serialize(new { visitor = friendAt }), Encoding.UTF8, "application/json"), Headers = { { "Cookie", friend.Cookie }, { "Origin", TestApp.Origin } } };
        Assert.Equal(HttpStatusCode.NoContent, (await app.Http().SendAsync(delete)).StatusCode);
        var log = app.Factory.Services.GetRequiredService<RoomLog>();
        var late = log.Joined(Guid.NewGuid(), "BCDF", false, friend.Id, false);
        log.Named(late, "late nickname");
        await log.FlushAsync();
        Assert.False(await Db(db => db.RoomStays.AnyAsync(s => s.PlayerId == friend.Id)));
        Assert.False(await Db(db => db.KnownPeople.AnyAsync(k => k.PlayerId == friend.Id || k.VisitorId == friendAt)));
        b = await app.Book();
        Assert.Null(b.Find(friend.Id.ToString())); Assert.Null(b.Find(friendAt.ToString()));
        Assert.Null(b.Of(neighborAt).By); Assert.Single(b.Of(host.Id).Brought);
        await app.UseSettings();
    }

    /// <summary>Everybody who was in a room at the same time, and nobody who came later.</summary>
    [Fact]
    public async Task A_time_in_a_room_is_a_part_of_the_visit_and_says_who_was_there()
    {
        await app.UseSettings(); await using var a = await app.NewGamer(); await using var c = await app.NewGamer(); await using var late = await app.NewGamer(); var now = DateTimeOffset.UtcNow; Guid[] who = [Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid()]; var ids = new[] { a.Id, c.Id, late.Id };
        await Db(async db =>
        {
            var room = Guid.NewGuid();
            for (int i = 0; i < 3; i++) { db.AnalyticsVisits.Add(new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = who[i], PersonId = who[i], PlayerId = ids[i], StartedAt = now.AddMinutes(-60), LastSeenAt = now.AddMinutes(-10), Opened = true }); db.RoomStays.Add(new RoomStay { Id = Guid.NewGuid(), Room = room, Code = "RRRR", PlayerId = ids[i], JoinedAt = now.AddMinutes(i == 2 ? -20 : -50), LeftAt = now.AddMinutes(i == 2 ? -15 : -30) }); }
            return await db.SaveChangesAsync();
        });
        var b = await app.Book(); var stay = Assert.Single(b.Of(who[0]).Visits.Single().Stays); Assert.Equal("RRRR", stay.Code); Assert.Equal([b.Of(who[1])], stay.With); Assert.Empty(b.Of(who[2]).Visits.Single().Stays.Single().With);
        await Db(db => db.RoomStays.Where(s => s.Code == "RRRR").ExecuteDeleteAsync());
    }

    /// <summary>Two groups of friends who share one link stay two groups.</summary>
    [Fact]
    public async Task One_tie_between_two_groups_does_not_make_them_one()
    {
        await app.UseSettings();
        var ids = Enumerable.Range(0, 8).Select(_ => Guid.NewGuid()).ToArray();
        await Db(async db =>
        {
            var at = DateTimeOffset.UtcNow.AddDays(-1);
            for (int i = 0; i < 8; i++) db.Players.Add(new Player { Id = ids[i], HandleTitle = 1, HandleNumber = 9000 + i, CreatedAt = at, LastSeenAt = at });
            await db.SaveChangesAsync();
            void Meet(int races, params int[] who) { var room = Guid.NewGuid(); foreach (int i in who) db.RoomStays.Add(new RoomStay { Id = Guid.NewGuid(), Room = room, Code = "YYYY", PlayerId = ids[i], JoinedAt = at, LeftAt = at.AddMinutes(30), Races = [.. Enumerable.Range(1, races)] }); }
            Meet(8, 0, 1, 2, 3); Meet(8, 4, 5, 6, 7); Meet(1, 3, 4);
            foreach (var id in ids) db.AnalyticsVisits.Add(new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = Guid.NewGuid(), PlayerId = id, StartedAt = at, LastSeenAt = at, Opened = true, Context = "{}" });
            return await db.SaveChangesAsync();
        });
        var net = await Load();
        var groups = ids.Select(i => net.Of(i)!.Group).ToArray();
        Assert.Single(groups[..4].Distinct()); Assert.Single(groups[4..].Distinct()); Assert.NotEqual(groups[0], groups[4]);
        await Db(db => db.Players.Where(p => ids.Contains(p.Id)).ExecuteDeleteAsync());
        await Db(db => db.RoomStays.Where(s => ids.Contains(s.PlayerId)).ExecuteDeleteAsync());
        await Db(db => db.AnalyticsVisits.Where(v => v.PlayerId != null && ids.Contains(v.PlayerId.Value)).ExecuteDeleteAsync());
    }

    /// <summary>Word of mouth is guessed from where a friend was when the newcomer first came, and not from where they are now.</summary>
    [Fact]
    public async Task A_neighbor_and_a_travelers_host_are_guessed_and_stay_guessed()
    {
        await app.UseSettings();
        Guid traveler = Guid.NewGuid(), neighbor = Guid.NewGuid(), host = Guid.NewGuid(), late = Guid.NewGuid(), elsewhere = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;
        await Db(async db =>
        {
            void Play(Guid who, double hoursAgo, string city, string provider, string connection = "wifi") => db.AnalyticsVisits.Add(new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = who, PersonId = who, StartedAt = now.AddHours(-hoursAgo), LastSeenAt = now.AddHours(-hoursAgo).AddMinutes(10), Opened = true, Channel = "direct", Country = "PT", City = city, Provider = provider, Connection = connection, Context = "{}" });
            Play(traveler, 200, "Guess Harbor", "Harbor Cable"); Play(neighbor, 190, "Guess Harbor", "Harbor Cable");
            Play(traveler, 100, "Guess Hills", "Hills Fiber"); Play(host, 98, "Guess Hills", "Hills Fiber");
            Play(late, 20, "Guess Harbor", "Harbor Cable");                         // a week after anyone had played there
            Play(elsewhere, 97, "Guess Hills", "Hills Carrier", "cellular");        // on a carrier, which says nothing
            Play(traveler, 1, "Guess Far", "Far Fiber"); Play(traveler, 2, "Guess Hills", "Hills Carrier", "cellular");   // and the friend plays on
            return await db.SaveChangesAsync();
        });
        var net = await Load(); var t = net.Of(traveler)!;
        Assert.Equal((t, Told.Maybe, t, Told.Maybe), (net.Of(neighbor)!.By, net.Of(neighbor)!.How, net.Of(host)!.By, net.Of(host)!.How));
        Assert.Null(net.Of(late)!.By); Assert.Null(net.Of(elsewhere)!.By);
        Guid[] all = [traveler, neighbor, host, late, elsewhere];
        await Db(db => db.AnalyticsVisits.Where(v => all.Contains(v.VisitorId)).ExecuteDeleteAsync());
    }
}
