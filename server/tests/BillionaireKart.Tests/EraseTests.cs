using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Web;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>"Delete my online data": everything of one player goes, nothing of anyone else's does, and a race that is
/// under way still counts for the people left in it.</summary>
[Collection("app")]
public sealed class EraseTests(TestApp app)
{
    const string Chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
    static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4, 0xFF, 0xD9];

    async Task<T> Db<T>(Func<KartDb, Task<T>> ask)
    {
        using var scope = app.Factory.Services.CreateScope();
        return await ask(scope.ServiceProvider.GetRequiredService<KartDb>());
    }

    async Task<HttpResponseMessage> Post(string path, HttpContent? body, string? cookie)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, path) { Content = body };
        req.Headers.Add("Origin", TestApp.Origin);
        req.Headers.TryAddWithoutValidation("User-Agent", Chrome);
        if (cookie != null) req.Headers.Add("Cookie", cookie);
        return await app.Http().SendAsync(req);
    }

    static StringContent Body(object o) => new(JsonSerializer.Serialize(o), Encoding.UTF8, "application/json");

    /// <summary>One visit that starts one online race with <paramref name="with"/>. Returns the visit's id.</summary>
    async Task<Guid> Visit(Guid visitor, string? cookie, params Guid[] with)
    {
        Guid visit = Guid.NewGuid();
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var res = await Post("/api/tally", Body(new { v = new { visitor, visit, started = now }, sent = now, live = true, e = new[] { new { n = "race_start", t = now, s = 1, p = new { track = "davos", online = true, with } } } }), cookie);
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
        return visit;
    }

    async Task Share(string id, string cookie)
    {
        var f = new MultipartFormDataContent { { new StringContent(id), "id" }, { new StringContent("race"), "mode" }, { new StringContent("sam"), "racer" }, { new StringContent("davos"), "track" }, { new StringContent("150"), "cc" }, { new StringContent("Beat me"), "title" }, { new StringContent("A headline"), "description" } };
        f.Add(new ByteArrayContent(Jpeg), "image", "card.jpg");
        Assert.Equal(HttpStatusCode.Created, (await Post("/api/shares", f, cookie)).StatusCode);
    }

    static async Task<JsonElement> NextRace(Gamer a, Gamer b)
    {
        await a.Room(r => r.Str("phase") == "track");
        await a.Send(new { t = "track", id = "random" });
        await b.Send(new { t = "track", id = "random" });
        var race = await a.Room(r => r.Str("phase") == "race");
        await Task.Delay(200);
        return race;
    }

    [Fact]
    public async Task Deleting_a_player_takes_everything_of_theirs_and_nothing_of_anyone_elses()
    {
        await app.UseSettings(new() { ["RaceMaxSeconds"] = "4" });
        await using var keeper = await app.NewGamer();
        await using var leaver = await app.NewGamer();

        // A rated race against each other, and a second one under way.
        await keeper.Send(new { t = "find" });
        await keeper.Room(r => r.GetProperty("public").GetBoolean());
        await leaver.Send(new { t = "find" });
        var race = await NextRace(keeper, leaver);
        await leaver.Send(new { t = "finish", slot = race.SlotOf(leaver.Id).Int("slot"), time = 0.07 });   // a time no other test finishes in: they share the database, and an equal record on the same track would outlive this one
        for (int s = 0; s < 6; s++) await keeper.Send(new { t = "finish", slot = s, time = 0.2 + s * 0.01 });
        await keeper.Send(new { t = "finish", slot = race.SlotOf(keeper.Id).Int("slot"), time = 0.9 });
        await keeper.Room(r => r.Str("phase") == "results");
        await keeper.Send(new { t = "ready" });
        await leaver.Send(new { t = "ready" });
        race = await NextRace(keeper, leaver);

        // A shared result each; visits on two devices each side, one of the leaver's from before they ever went online.
        string gone = "Gone" + Guid.NewGuid().ToString("N")[..8], kept = "Kept" + Guid.NewGuid().ToString("N")[..8];
        await Share(gone, leaver.Cookie);
        await Share(kept, keeper.Cookie);
        Guid phone = Guid.NewGuid(), laptop = Guid.NewGuid(), other = Guid.NewGuid(), stranger = Guid.NewGuid();
        await Visit(phone, null);
        await Visit(phone, leaver.Cookie, keeper.Id);
        await Visit(laptop, null);
        await Visit(laptop, leaver.Cookie, keeper.Id);
        var keepersVisit = await Visit(other, keeper.Cookie, leaver.Id, stranger);
        // a race the leaver had against CPUs only
        var alone = await Db(async db =>
        {
            var r = new Race { RoomCode = "BCDF", TrackId = "davos", Cc = 150, StartedAt = DateTimeOffset.UtcNow, EndedAt = DateTimeOffset.UtcNow };
            r.Results.Add(new RaceResult { Slot = 0, Racer = "sam", PlayerId = leaver.Id, Rank = 1, TimeSeconds = 90 });
            r.Results.Add(new RaceResult { Slot = 1, Racer = "elon", CpuLevel = BillionaireKart.Server.Rooms.CpuLevel.Normal, Rank = 2, TimeSeconds = 91 });
            db.Races.Add(r);
            await db.SaveChangesAsync();
            return r.Id;
        });
        var before = await Db(db => db.Players.AsNoTracking().FirstAsync(p => p.Id == keeper.Id));

        // Nobody in particular asks, or someone with a made-up device: nothing happens. Another site cannot ask at all.
        Assert.Equal(HttpStatusCode.NoContent, (await Post("/api/player/delete", null, null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Post("/api/player/delete", Body(new { visitor = Guid.NewGuid() }), "bk_player=forged")).StatusCode);
        var foreign = new HttpRequestMessage(HttpMethod.Post, "/api/player/delete") { Headers = { { "Origin", "https://elsewhere.example" }, { "Cookie", leaver.Cookie } } };
        Assert.Equal(HttpStatusCode.Forbidden, (await app.Http().SendAsync(foreign)).StatusCode);
        Assert.True(await Db(db => db.Players.AnyAsync(p => p.Id == leaver.Id)));

        // The website's front page has the leaver's time on it: the fastest on that track.
        var fastest = await Db(db => db.RaceResults.Where(r => r.PlayerId == leaver.Id && r.Rank == 1 && r.RaceId != alone).Select(r => new { r.Race.TrackId, r.TimeSeconds }).SingleAsync());
        JsonElement? Record(JsonElement s) => s.Arr("records").Where(r => r.Str("track") == fastest.TrackId).Select(r => (JsonElement?)r).FirstOrDefault();
        app.Factory.Services.GetRequiredService<StatsService>().Forget();
        var stats = JsonDocument.Parse(await app.Http().GetStringAsync("/api/stats")).RootElement;
        Assert.Equal(fastest.TimeSeconds, Record(stats)!.Value.GetProperty("seconds").GetDouble());

        var res = await Post("/api/player/delete", Body(new { visitor = phone }), leaver.Cookie);
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
        Assert.Contains(res.Headers.GetValues("Set-Cookie"), c => c.StartsWith("bk_player=;"));

        stats = JsonDocument.Parse(await app.Http().GetStringAsync("/api/stats")).RootElement;
        Assert.NotEqual(fastest.TimeSeconds, Record(stats)?.GetProperty("seconds").GetDouble());

        // Everything of the leaver's is gone, on every device.
        Assert.False(await Db(db => db.Players.AnyAsync(p => p.Id == leaver.Id)));
        Assert.Equal(0, await Db(db => db.AnalyticsVisits.CountAsync(v => v.VisitorId == phone || v.VisitorId == laptop || v.PlayerId == leaver.Id)));
        Assert.Equal(0, await Db(db => db.AnalyticsEvents.CountAsync(e => e.VisitorId == phone || e.VisitorId == laptop)));
        Assert.Equal(HttpStatusCode.NotFound, (await app.Http().GetAsync($"/api/shares/{gone}")).StatusCode);
        Assert.Equal(0, await Db(db => db.Races.CountAsync(r => r.Id == alone)));

        // The keeper's things are all there, minus the leaver's id.
        Assert.Equal(HttpStatusCode.OK, (await app.Http().GetAsync($"/api/shares/{kept}")).StatusCode);
        var props = await Db(db => db.AnalyticsEvents.Where(e => e.VisitId == keepersVisit).Select(e => e.Props).SingleAsync());
        Assert.DoesNotContain(leaver.Id.ToString(), props);
        Assert.Contains(stranger.ToString(), props);

        // The race under way goes on without them and still counts for the keeper.
        await keeper.Room(r => r.Arr("members").Count() == 1);
        await keeper.Send(new { t = "finish", slot = race.SlotOf(keeper.Id).Int("slot"), time = 0.3 });
        await keeper.Room(r => r.Str("phase") == "results", 8);
        var after = await Db(db => db.Players.AsNoTracking().FirstAsync(p => p.Id == keeper.Id));
        Assert.Equal(before.Races + 1, after.Races);
        Assert.True(after.Mu > before.Mu);
        var races = await Db(db => db.Races.AsNoTracking().Include(r => r.Results).Where(r => r.Results.Any(x => x.PlayerId == keeper.Id)).ToListAsync());
        Assert.Equal(2, races.Count);
        Assert.All(races, r =>
        {
            Assert.Equal(8, r.Results.Count);
            var unnamed = Assert.Single(r.Results, x => x.PlayerId == null && x.CpuLevel == null);
            Assert.Null(unnamed.TimeSeconds);
            Assert.Null(unnamed.ValuationAfter);
            Assert.Null(unnamed.MuBefore);
        });

        // The old cookie (still on their other device) opens nothing and names nobody; asking again is harmless; playing again starts afresh.
        await Assert.ThrowsAnyAsync<Exception>(() => app.OpenSocket(leaver.Cookie));
        var late = await Visit(laptop, leaver.Cookie);
        Assert.Null(await Db(db => db.AnalyticsVisits.Where(v => v.Id == late).Select(v => v.PlayerId).SingleAsync()));
        Assert.Equal(HttpStatusCode.NoContent, (await Post("/api/player/delete", Body(new { visitor = laptop }), leaver.Cookie)).StatusCode);
        Assert.False(await Db(db => db.AnalyticsVisits.AnyAsync(v => v.Id == late)));
        await using var afresh = await app.NewGamer(leaver.Cookie);
        Assert.NotEqual(leaver.Id, afresh.Id);

        // The admin sees the races still, and can do the same for someone who wrote in.
        var admin = await app.Admin;
        var known = await app.Book(); var race1 = known.Meets.Concat(known.Unseen).First(m => m.Rated?.Id == races[0].Id); Assert.Contains("Somebody removed", await admin.Read($"/admin/racing/online/{race1.Key}"));
        await admin.Press("/admin/people/all", "remove", new() { ["id"] = keeper.Id.ToString(), ["sure"] = "yes" });
        Assert.False(await Db(db => db.Players.AnyAsync(p => p.Id == keeper.Id)));
        Assert.False(await Db(db => db.Shares.AnyAsync(s => s.Id == kept)));
        Assert.Equal(0, await Db(db => db.AnalyticsVisits.CountAsync(v => v.VisitorId == other)));
        Assert.Equal(0, await Db(db => db.Races.CountAsync(r => races.Select(x => x.Id).Contains(r.Id))));   // nobody who needs them is left
        await app.UseSettings();
    }

    /// <summary>Someone who wrote in: all of them goes, on every device and under every name, and nobody else. The game's own button, which can only prove one device and one player, takes no more than those.</summary>
    [Fact]
    public async Task The_admin_deletes_the_whole_person_and_nobody_else()
    {
        await app.UseSettings();
        await using var one = await app.NewGamer(); await using var two = await app.NewGamer(); await using var friend = await app.NewGamer(); await using var gamer = await app.NewGamer(); await using var passedOn = await app.NewGamer();
        Guid phone = Guid.NewGuid(), laptop = Guid.NewGuid(), tablet = Guid.NewGuid(), install = Guid.NewGuid(), theirs = Guid.NewGuid(), sibling = Guid.NewGuid(), cousin = Guid.NewGuid(), offline = Guid.NewGuid(), kept = Guid.NewGuid(), left = Guid.NewGuid();
        var admin = await app.Admin;
        async Task<string> Delete(Guid id) { await app.Book(); return (await admin.Press($"/admin/people/all/{id}", "remove", new() { ["id"] = id.ToString(), ["sure"] = "yes" })).Says; }
        Task<int> Visits(params Guid[] who) => Db(db => db.AnalyticsVisits.CountAsync(v => who.Contains(v.VisitorId)));

        await Visit(phone, one.Cookie); await Visit(phone, one.Cookie); await Visit(laptop, two.Cookie); await Visit(tablet, null); await Visit(sibling, two.Cookie); await Visit(cousin, passedOn.Cookie); await Visit(laptop, passedOn.Cookie);
        var beside = await Visit(theirs, friend.Cookie, one.Id, two.Id);
        string shared = "Gone" + Guid.NewGuid().ToString("N")[..8], staying = "Kept" + Guid.NewGuid().ToString("N")[..8];
        await Share(shared, one.Cookie); await Share(staying, friend.Cookie);
        await Db(async db =>
        {
            await SamePerson.ApartAsync(db, laptop, sibling); await SamePerson.ApartAsync(db, laptop, cousin);   // one played on a player of the laptop's before them, and one has gone on with another since
            await SamePerson.CombineAsync(db, [phone, laptop, tablet]);
            await db.AnalyticsVisits.Where(v => v.VisitorId == sibling).ExecuteUpdateAsync(u => u.SetProperty(v => v.StartedAt, DateTimeOffset.UtcNow.AddDays(-3)));
            await db.AnalyticsVisits.Where(v => v.VisitorId == cousin).ExecuteUpdateAsync(u => u.SetProperty(v => v.StartedAt, DateTimeOffset.UtcNow.AddMinutes(1)));
            db.KnownPeople.Add(new KnownPerson { VisitorId = tablet, Name = "Wren Writer", SetAt = DateTimeOffset.UtcNow }); db.KnownPeople.Add(new KnownPerson { VisitorId = theirs, PlayerId = friend.Id, Name = "Fern Friend", SetAt = DateTimeOffset.UtcNow });
            // a driven browser that carried their player: in no figure, but theirs
            db.AnalyticsVisits.Add(new AnalyticsVisit { Id = install, VisitorId = install, PersonId = install, PlayerId = one.Id, Automated = true, StartedAt = DateTimeOffset.UtcNow, LastSeenAt = DateTimeOffset.UtcNow, Context = "{\"webdriver\":true}" });
            // and the cousin's own browser was driven once, with that player: that one visit makes it no test of theirs
            db.AnalyticsVisits.Add(new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = cousin, PersonId = cousin, PlayerId = one.Id, Automated = true, StartedAt = DateTimeOffset.UtcNow.AddDays(-1), LastSeenAt = DateTimeOffset.UtcNow.AddDays(-1), Context = "{\"webdriver\":true}" });
            var room = Guid.NewGuid(); foreach (var p in new[] { one.Id, two.Id, friend.Id }) db.RoomStays.Add(new RoomStay { Id = Guid.NewGuid(), Room = room, Code = "WWWW", PlayerId = p, JoinedAt = DateTimeOffset.UtcNow, LeftAt = DateTimeOffset.UtcNow });
            Race Raced(params Guid[] who) { var r = new Race { RoomCode = "WWWW", TrackId = "davos", Cc = 150, StartedAt = DateTimeOffset.UtcNow, EndedAt = DateTimeOffset.UtcNow }; foreach (var (p, i) in who.Select((p, i) => (p, i))) r.Results.Add(new RaceResult { Slot = i, Racer = "sam", PlayerId = p, Rank = i + 1, TimeSeconds = 90 + i }); db.Races.Add(r); return r; }
            Raced(one.Id, two.Id); Raced(two.Id, friend.Id);
            foreach (var x in new[] { tablet, theirs, left }) db.KeptPictures.Add(new KeptPicture { Name = "Wren, day by day", Address = $"/admin/explore/own?m=visits&by=day&who={x}", At = DateTimeOffset.UtcNow });
            return await db.SaveChangesAsync();
        });
        Task<bool> Pictured(Guid who) => Db(db => db.KeptPictures.AnyAsync(k => k.Address.Contains(who.ToString())));

        const string All = "4 devices, 2 online names, and 6 visits";
        Assert.Equal($"Deleted everything about Wren Writer: {All}.", await Delete(two.Id));
        Assert.Equal(0, await Visits(phone, laptop, tablet, install)); Assert.Equal((false, true), (await Pictured(tablet), await Pictured(theirs)));
        Guid[] both = [one.Id, two.Id];
        Assert.Equal((0, 0, 0, 0, 0), await Db(async db => (await db.Players.CountAsync(p => both.Contains(p.Id)), await db.RoomStays.CountAsync(s => both.Contains(s.PlayerId)), await db.RaceResults.CountAsync(r => r.PlayerId != null && both.Contains(r.PlayerId.Value)),
            await db.Shares.CountAsync(s => s.Id == shared), await db.PersonLinks.CountAsync(l => l.A == phone || l.B == phone || l.A == laptop || l.B == laptop || l.A == tablet || l.B == tablet))));
        Assert.False(await Db(db => db.KnownPeople.AnyAsync(k => k.VisitorId == tablet)));
        // the friend, the sibling, and the cousin are all there, and say nothing of who is gone
        Assert.Equal((1, 1, 1, 1, 1), await Db(async db => (await db.Players.CountAsync(p => p.Id == friend.Id), await db.RoomStays.CountAsync(s => s.PlayerId == friend.Id), await db.RaceResults.CountAsync(r => r.PlayerId == friend.Id), await db.Shares.CountAsync(s => s.Id == staying), await db.KnownPeople.CountAsync(k => k.VisitorId == theirs))));
        Assert.Equal((1, 1, 2), (await Visits(theirs), await Visits(sibling), await Visits(cousin)));
        Assert.True(await Db(db => db.Players.AnyAsync(p => p.Id == passedOn.Id)));   // the cousin's now
        Assert.Null(await Db(db => db.AnalyticsVisits.Where(v => v.VisitorId == sibling).Select(v => v.PlayerId).SingleAsync()));
        var props = await Db(db => db.AnalyticsEvents.Where(e => e.VisitId == beside).Select(e => e.Props).SingleAsync());
        Assert.All(both, id => Assert.DoesNotContain(id.ToString(), props));

        // Somebody who never went online has no player to find them by
        await Visit(offline, null); await app.Book();
        // asked for twice at once, it is done once, and the other one is told so
        var twice = await Task.WhenAll(Enumerable.Range(0, 2).Select(async _ => { using var scope = app.Factory.Services.CreateScope(); return (await scope.ServiceProvider.GetRequiredService<PlayerEraser>().ErasePersonAsync(offline, null))?.ToString(); }));
        Assert.Equal([null, "1 device and 1 visit"], twice.Order()); Assert.Equal("This person is not here any more.", await Delete(offline));
        Assert.Equal(0, await Visits(offline));

        // The game's own button: this device and this player, and not the others the admin knows of
        await Visit(kept, null); await Visit(left, gamer.Cookie); await Db(async db => { await SamePerson.CombineAsync(db, [kept, left]); return true; });
        Assert.Equal(HttpStatusCode.NoContent, (await Post("/api/player/delete", Body(new { visitor = left }), gamer.Cookie)).StatusCode);
        Assert.Equal((0, 1), (await Visits(left), await Visits(kept)));
        Assert.False(await Db(db => db.Players.AnyAsync(p => p.Id == gamer.Id))); Assert.Equal((false, true), (await Pictured(left), await Pictured(theirs)));
        await Db(db => db.KeptPictures.ExecuteDeleteAsync());
    }
}
