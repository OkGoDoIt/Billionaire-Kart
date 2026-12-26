using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using BillionaireKart.Server.Settings;
using BillionaireKart.Server.Web;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

[Collection("app")]
public sealed class AnalyticsTests(TestApp app)
{
    const string Chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
    const string iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";

    static HttpRequestMessage Batch(object body, string userAgent = Chrome, string? cookie = null, string? from = null)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = new StringContent(body as string ?? JsonSerializer.Serialize(body), Encoding.UTF8, "text/plain") };
        req.Headers.Add("Origin", TestApp.Origin);
        req.Headers.TryAddWithoutValidation("User-Agent", userAgent);
        if (cookie != null) req.Headers.Add("Cookie", cookie);
        if (from != null) req.Headers.Add("X-Forwarded-For", from);   // what nginx adds
        return req;
    }

    async Task<T> Db<T>(Func<KartDb, Task<T>> ask)
    {
        using var scope = app.Factory.Services.CreateScope();
        return await ask(scope.ServiceProvider.GetRequiredService<KartDb>());
    }

    [Fact]
    public async Task TestFlight_says_the_latest_counts_and_how_many_places_are_left()
    {
        var admin = await app.Admin;
        Assert.Contains("TestFlight was never checked.", await admin.Read("/admin/growth/apps/testflight"));
        var hour = DateTimeOffset.UtcNow.AddMinutes(-10);
        var latest = new TestFlightSnapshot { CheckedAt = hour, SignedUp = 9998, Pending = 2, Installed = 8000, LinkEnabled = true, ViaLink = 7500 };
        await Db(async db =>
        {
            db.TestFlightSnapshots.AddRange(new() { CheckedAt = hour.AddDays(-2), SignedUp = 100 }, new() { CheckedAt = hour.AddDays(-1), SignedUp = 9500, Installed = 7000 }, latest);
            return await db.SaveChangesAsync();
        });
        try
        {
            await app.Book();
            var page = await admin.Read("/admin/growth/apps/testflight");
            foreach (var shown in new[] { "9,998 people signed up, and 8,000 installed it.", "Two are invited and have not answered.", "No places are left of 10,000." }) Assert.Contains(shown, page);
            Assert.Equal(0, latest.Remaining); latest.Pending = 0; latest.LinkLimit = 7501; Assert.Equal(1, latest.Remaining); latest.LinkLimit = 7000; Assert.Equal(0, latest.Remaining);
        }
        finally { await Db(db => db.TestFlightSnapshots.ExecuteDeleteAsync()); }
    }

    [Fact]
    public async Task A_visits_story_tells_every_drop_every_return_and_the_failed_attempt()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds();
        var v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started = sent - 90_000 };
        var batch = new
        {
            v, sent, live = true,
            e = new object[]
            {
                new { s = 1, n = "online_connect", t = sent - 80_000, p = new { ok = true } },
                new { s = 2, n = "online_lost", t = sent - 70_000, p = new { racing = true } },
                new { s = 3, n = "lap", t = sent - 69_800 },
                new { s = 4, n = "online_back", t = sent - 69_000, p = new { after = 1 } },
                new { s = 5, n = "online_lost", t = sent - 50_000, p = new { racing = true } },
                new { s = 6, n = "online_connect", t = sent - 40_000, p = new { ok = false, racing = true } },
                new { s = 7, n = "online_back", t = sent - 39_000 },
                new { s = 8, n = "online_lost", t = sent - 30_000, p = new { racing = true } },
                new { s = 9, n = "online_lost", t = sent - 20_000, p = new { racing = true } },
                new { s = 10, n = "online_back", t = sent - 10_000, p = new { after = 10 } }
            }
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(batch))).StatusCode);
        var events = await Db(db => db.AnalyticsEvents.Where(e => e.VisitId == v.visit).OrderBy(e => e.Seq).ToListAsync());
        var story = Story.Tell(events, now);
        Assert.Equal(5, story.Count(line => line.Kind == "bad")); // four drops and the failed attempt
        Assert.Equal(3, story.Count(line => line.Kind == "good"));
    }

    [Fact]
    public async Task A_race_is_finished_at_the_line_though_the_player_leaves_before_the_results()
    {
        await app.UseSettings();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds(), started = sent - 600_000;
        string campaign = Guid.NewGuid().ToString("N");
        // each race on a visit of its own: two laps, driven as far as `laps`, with nothing after them
        async Task<Guid> Race(int laps, int players = 1, object? end = null)
        {
            var visit = Guid.NewGuid();
            var e = new List<object> { new { n = "boot", s = 1, t = started, p = new { ms = 900 } }, new { n = "race_start", s = 2, t = started + 1000, p = new { race = 1, track = "davos", mode = "race", laps = 2, players } } };
            for (int lap = 1; lap <= laps; lap++) e.Add(new { n = "lap", s = 2 + lap, t = started + lap * 40_000, p = new { race = 1, track = "davos", mode = "race", laps = 2, players, lap, rank = 5, at = lap * 40.5 } });
            if (end != null) e.Add(new { n = "race_end", s = 9, t = started + 85_000, p = end });
            var v = new { visitor = Guid.NewGuid(), visit, started, utm_campaign = campaign, landing = "home", device = "desktop" };
            Assert.Equal(HttpStatusCode.NoContent, (await app.Http().SendAsync(Batch(new { v, sent, e }))).StatusCode);
            return visit;
        }
        var crossed = await Race(2); var left = await Race(1); var shared = await Race(2, players: 2);
        var full = await Race(2, end: new { race = 1, mode = "race", outcome = "finished", rank = 4, time = 80.123, progress = 1, fps = 60 });
        var quit = await Race(2, end: new { race = 1, mode = "race", outcome = "quit", rank = 5, progress = 1 });   // to the menu while the others came in
        async Task<(string, double?, double?, double?)> How(Guid visit) => await Db(async db =>
        {
            var r = await db.Database.SqlQuery<Ended>($"SELECT outcome AS \"Outcome\", place AS \"Place\", seconds AS \"Seconds\", progress AS \"Progress\" FROM analytics_races WHERE visit_id = {visit}").SingleAsync();
            return (r.Outcome, r.Place, r.Seconds, r.Progress);
        });
        Assert.Equal(("finished", 5d, 81d, 1d), await How(crossed)); Assert.Equal(("finished", 4d, 80.123, 1d), await How(full)); Assert.Equal(("finished", 5d, 81d, 1d), await How(quit));
        Assert.Equal(("closed", null, null, null), await How(left)); Assert.Equal(("closed", null, null, null), await How(shared));   // two on one screen: the results say who finished

        var b = await app.Book(); RaceRun Run(Guid visit) => b.Visits.Single(v => v.Id == visit).Races.Single(); var all = b.About(new[] { crossed, left, shared, full, quit }.Select(v => Run(v).V!.Visitor));
        Assert.Equal(("finished", 5, 81d), (Run(crossed).End, Run(crossed).Place, Run(crossed).Seconds)); Assert.Equal(("closed", null, null), (Run(left).End, Run(left).Place, Run(left).Seconds));
        Assert.Equal((5, (3, 5), (2, 5)), (all.N("races"), all.Share("finished"), all.Share("early")));
        Assert.Contains("Finished 5th", await (await app.Admin).Read($"/admin/people/all/{Run(crossed).P!.Key}@visit-{crossed}"));
    }

    [Fact]
    public async Task A_short_visit_and_a_race_left_early_are_told_to_the_second()
    {
        long sent = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), started = sent - 600_000;
        async Task<string> Page(int active, bool site, params (string N, object P)[] did)
        {
            Guid visitor = Guid.NewGuid(), visit = Guid.NewGuid(); var e = did.Select((x, i) => new { n = x.N, s = i + 1, t = started + (i + 1) * 10_000, p = x.P }).ToList();
            Assert.Equal(HttpStatusCode.NoContent, (await app.Http().SendAsync(Batch(new { v = new { visitor, visit, started, landing = "home", device = "desktop", site }, sent, active, e }))).StatusCode);
            var b = await app.Book(); var admin = await app.Admin; return System.Net.WebUtility.HtmlDecode(Regex.Replace(await admin.Read($"/admin/people/all/{b.Of(visitor).Key}") + await admin.Read($"/admin/people/all/{b.Of(visitor).Key}@visit-{visit}"), "<[^>]+>", ""));
        }
        (string, object) start = ("race_start", new { race = 1, track = "davos", mode = "race", laps = 3, players = 1 }), go = ("race_progress", new { race = 1, percent = 5, race_time = 9.2 }), away = ("away", new { race = 1, racing = true, progress = .2, race_time = 38.4 }), back = ("back", new { after = 5 });
        var closed = await Page(72, false, start, go, away); Assert.Contains("for 1 min 12 s", closed); Assert.Contains("1 min 12 s in the game", closed); Assert.Contains("Closed the game on lap 1 of Davos Circuit, after 38 s", closed); Assert.Contains("Drove for 38 s", closed);
        // who came back drove on, and nobody knows for how long
        var lost = await Page(12, false, start, go, away, back); Assert.Contains("for 12 s", lost); Assert.Contains("after at least 38 s", lost); Assert.Contains("Drove for at least 38 s", lost);
        // given up, with a look away before and after
        var quit = await Page(200, false, start, go, away, back, ("race_end", new { race = 1, outcome = "quit", progress = .4, race_time = 95.6 }), ("away", new { }), back); Assert.Contains("for 3 min 20 s", quit); Assert.Contains("Gave up on lap 2 of Davos Circuit, after 1 min 36 s", quit); Assert.Contains("Drove for 1 min 36 s", quit);
        Assert.Contains("before the start", await Page(5, false, start, ("away", new { race = 1, progress = 0, race_time = 0 })));
        // of the website, without the time they were away from it
        var read = await Page(0, true, ("page", new { name = "front" }), ("away", new { }), back, ("away", new { })); Assert.Contains("for 35 s", read); Assert.Contains("Only saw the website for 35 s", read);
    }

    [Fact]
    public void Every_racer_has_the_color_that_the_game_gives_them()
    {
        Assert.All(SettingDef.SplitList(SettingDef.ByKey["Racers"].Default), id => Assert.Matches("^#[0-9a-f]{6}$", Colors.Of("racer", id, 0))); Assert.Equal("#d8322a", Colors.Of("racer", "elon", 3)); Assert.Equal("var(--other)", Colors.Of("racer", Counted.Others, 0));
    }
    sealed record Ended(string Outcome, double? Place, double? Seconds, double? Progress);

    [Fact]
    public async Task A_visit_is_said_to_begin_where_it_did_and_reading_the_website_is_no_playing()
    {
        await app.UseSettings();
        using var http = app.Http();
        long sent = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), started = sent - 600_000;
        string code = Guid.NewGuid().ToString("N"), qr = code[..10], result = code[10..20]; var all = new List<(Guid Visit, Guid Visitor, string Began)>();
        async Task Visit(string began, string? page, string landing, bool site, string? via, params (string Name, object Props)[] events)
        {
            var v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started, landing, site, via, first_page = page }; all.Add((v.visit, v.visitor, began));
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e = events.Select((x, i) => new { n = x.Name, s = i + 1, t = started + i * 1000, p = x.Props }) }))).StatusCode);
        }
        var front = ("page", new { name = "front" }); var game = ("game_open", new { route = "play" }); var play = ("press", new { play = true }); var start = ("race_start", new { race = 1, track = "davos" });
        await Visit("front", "front", "home", true, null, front);
        await Visit("front", "front", "home", true, null, front, play);
        await Visit("front", "front", "home", false, null, front, ("page", new { name = "guide" }), play, game, start, ("race_end", new { race = 1, outcome = "finished", rank = 2 }), ("race_start", new { race = 2, track = "davos" }));
        await Visit("quiz", null, "home", true, null, ("page", new { name = "quiz" }), ("page", new { name = "license" }));   // from before the first page was told
        await Visit("play", "play", "home", false, null, game, ("qr", new { code = qr }), ("share", new { code = result, how = "qr" }), front, play);
        await Visit("roomqr", "room", "room", false, qr, game, start);
        await Visit("room", "room", "room", false, "otherlink1", game);
        await Visit("resultqr", "challenge", "challenge", false, result, game);
        await Visit("pad", "pad", "pad", true, null, ("page", new { name = "pad" }));
        await Visit("pad", "pad", "pad", false, null, ("boot", new { }), ("page", new { name = "pad" }));
        var b = await app.Book();
        foreach (var (visit, _, began) in all) Assert.Equal(began, b.Visits.Single(v => v.Id == visit).Landed);
        var figures = b.About(all.Select(a => a.Visitor));
        Assert.Equal((10, 5, 2), (figures.N("found"), figures.N("people"), figures.N("racers")));
        Assert.Equal((3, 1), (b.About(all.Select(a => a.Visitor), "landed:front").N("found"), b.About(all.Select(a => a.Visitor), "landed:front").N("people")));
        Assert.Equal("again 1, found 5, opened 3, started 1", figures.By("found", "far"));
    }

    [Fact]
    public async Task A_beacon_that_comes_late_neither_closes_the_game_again_nor_takes_the_first_link()
    {
        await app.UseSettings();
        using var http = app.Http();
        long sent = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), started = sent - 2 * 86_400_000;
        var visitor = Guid.NewGuid(); var events = new List<object>();
        var v = new { visitor, visit = Guid.NewGuid(), started, device = "phone", entry = new { kind = "racer", racer = "demis", track = "bliss-hills" } };
        void Emit(string n, object p) => events.Add(new { n, s = events.Count + 1, t = started + events.Count * 1000L, p });
        // a quick race begins before the game says that it is up
        Emit("page", new { name = "front" }); Emit("press", new { on = "front", play = true, entry = "racer" }); Emit("race_start", new { race = 1, track = "bliss-hills", guide = true, action = "entry" }); Emit("boot", new { ms = 900 });
        Emit("race_end", new { race = 1, outcome = "finished", rank = 1 }); Emit("share", new { how = "cancelled" }); Emit("share", new { how = "saved" }); Emit("race_start", new { race = 2, track = "davos", guide = true, action = "next" });
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e = events }))).StatusCode);
        // the page before it was left with a report of its own still on the way
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v = new { visitor, v.visit, started, site = true, first_page = "front" }, sent, e = events.Take(1) }))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v = new { visitor, visit = Guid.NewGuid(), started = sent - 60_000, standalone = true }, sent, e = new[] { new { n = "boot", s = 1, t = sent - 50_000 } } }))).StatusCode);

        Assert.Contains("demis", await Db(db => db.AnalyticsVisits.Where(x => x.Id == v.visit).Select(x => x.Context).SingleAsync()));
        var b = await app.Book(); var p = b.Of(visitor); var first = p.Visits[0];
        Assert.True(first.Opened); Assert.Equal((2, 2, "again"), (p.Visits.Count, p.Days.Count, Dims.Steps[Reach.Of(p.Visits, p.Races).Far]));
        Assert.Equal(["page:front", "play", "boot", "end", "share:"], first.Moments.Select(m => m.What)); Assert.Equal((0.9, "Home Screen"), (first.Load, p.Visits[1].App));
        Assert.True(first.Races[0].First); Assert.Same(first.Races[1], first.Races[0].Next);
    }

    [Fact]
    public async Task Human_only_races_count_as_races_but_do_not_affect_AI_difficulty()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds(), started = sent - 600_000;
        var campaign = Guid.NewGuid().ToString("N");
        var v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started, utm_campaign = campaign, device = "phone" };
        var events = new List<object> { new { n = "screen", t = started, s = 1, p = new { name = "main" } } };
        void Race(int race, string mode, string level, int rank, int? field = null, int? humans = null, bool online = false)
        {
            long t = started + race * 90_000L;
            events.Add(new { n = "race_start", t, s = race * 2, p = new { race, track = "davos", mode, level, cc = 150, field, humans, online } });
            events.Add(new { n = "race_end", t = t + 60_000, s = race * 2 + 1, p = new { race, outcome = "finished", rank } });
        }
        Race(1, "race", "normal", 1, 2, 2);
        Race(2, "timetrial", "normal", 1);
        Race(3, "cup", "easy", 2, 8, 2);
        Race(4, "race", "easy", 1); // older builds did not count humans or karts
        Race(5, "race", "hard", 1, 8, 2, online: true);
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e = events }))).StatusCode);

        var b = await app.Book(); var figures = b.About([v.visitor]);
        Assert.Equal((5, (3, 4)), (figures.N("races"), figures.Share("won")));
        Assert.Equal("easy 2, hard 1", figures.By("races", "skill"));   // and two that had no AI racers
        Assert.Equal((1, 2), b.About([v.visitor], "skill:easy").Share("won"));
        var page = await (await app.Admin).Read($"/admin/racing/all?who={b.Of(v.visitor).Key}&skill=easy"); Assert.Contains("Relaxed", page); Assert.DoesNotContain("Competitive AI", page);
    }

    [Fact]
    public async Task A_person_is_counted_once_however_many_browsers_they_have()
    {
        await app.UseSettings();
        var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        string browser = $"bk_browser={Guid.NewGuid():N}";
        async Task<Guid> Visit(int minutesAgo, string? track, string? cookie = null, bool test = false)
        {
            var visitor = Guid.NewGuid();
            long sent = now.ToUnixTimeMilliseconds(), started = sent - minutesAgo * 60_000L;
            var v = new { visitor, visit = Guid.NewGuid(), started, device = "phone", webdriver = test };
            var events = new List<object> { new { n = "screen", t = started, s = 1, p = new { name = "main" } } };
            if (track != null) events.Add(new { n = "race_start", t = started + 120_000, s = 2, p = new { race = 1, track } });
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e = events }, cookie: cookie))).StatusCode);
            return visitor;
        }

        var web = await Visit(55, "davos", browser);
        var again = await Visit(45, "davos", browser);
        var phone = await Visit(35, "bliss-hills");
        var other = await Visit(25, "davos"); var idle = await Visit(15, null); var idler = await Visit(10, null);
        var robot = await Visit(5, "davos", test: true);
        var before = await Visit(3 * 24 * 60, "apple-park", browser);
        Guid[] all = [web, again, before, phone, other, idle, idler, robot];
        var b = await app.Book(); Assert.Same(b.Of(web), b.Of(again)); Assert.Equal((5, 3), (b.About(all).N("people"), b.About(all).N("racers"))); Assert.Null(b.Find(robot.ToString()));
        await Db(async db => { await SamePerson.CombineAsync(db, [web, phone]); return true; });
        b = await app.Book(); var figures = b.About(all);
        Assert.Equal((7, 4, 5, 2), (figures.N("visits"), figures.N("people"), figures.N("races"), figures.N("racers")));
        Assert.Equal((4, 1), (figures.N("fresh"), figures.N("back")));   // each was new once, and only the first came on another day
        Assert.Equal("apple-park 1, bliss-hills 1, davos 2", figures.By("racers", "track"));
        Assert.Equal((2, 3), (b.About(all, "track:davos").N("people"), b.About(all, "track:davos").N("races")));
        Assert.Equal(4, b.Of(phone).Visits.Count);
        await Db(async db => { await SamePerson.SeparateAsync(db, phone); return true; });
        Assert.Equal(3, (await app.Book()).About(all).N("racers"));
    }

    [Fact]
    public async Task A_batch_is_stored_once_and_placed_in_time_and_the_admin_reads_it()
    {
        await app.UseSettings();
        var http = app.Http();
        await using var gamer = await app.NewGamer();
        Guid visitor = Guid.NewGuid(), visit = Guid.NewGuid();
        // a game whose clock runs an hour fast: what matters is how long before the sending each thing happened
        long sent = DateTimeOffset.UtcNow.AddHours(1).ToUnixTimeMilliseconds();
        var batch = new
        {
            v = new { visitor, visit, started = sent - 120_000, landing = "room", device = "phone", platform = "ios", browser = "safari", standalone = true, lang = "en-US", @ref = "https://news.example.com/story?id=1", utm_source = "newsletter", screen = new[] { 390, 844 }, tz = "Europe/Stockholm", nth = 1 },
            sent, active = 95, live = true,
            e = new object[]
            {
                new { n = "screen", t = sent - 110_000, s = 1, p = new { name = "main" } },
                new { n = "race_start", t = sent - 90_000, s = 2, p = new { race = 1, track = "davos", mode = "race", cc = 150, level = "normal", laps = 3, players = 1, racers = new[] { "elon" }, controls = new[] { "touch" } } },
                new { n = "race_end", t = sent - 10_000, s = 3, p = new { race = 1, track = "davos", mode = "race", outcome = "finished", rank = 1, time = 78.5, progress = 1, rescues = 2, walls = 4, fps = 58 } },
                // odd rows the report must survive: details of the wrong kind, a name that is not one, and no number
                new { n = "race_start", t = sent - 9_500, s = 4, p = new { race = "two", track = new[] { "davos" }, mode = 7, racers = "elon", controls = new { }, laps = 1e300 } },
                new { n = "race_end", t = sent - 9_000, s = 7, p = new { race = "two", track = "davos", mode = "race", outcome = "exploded", rank = "first", time = 1e300, progress = -4, rescues = new[] { 1 }, walls = (string?)null } },
                new { n = "Not A Name", t = sent, s = 5, p = new { } },
                new { n = "screen", t = sent, p = new { name = "lost" } },
            },
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(batch, iPhone, cookie: gamer.Cookie))).StatusCode);
        // the same batch again (the game could not tell that the first one arrived), with one more event
        var again = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(JsonSerializer.Serialize(batch))!;
        var more = again["e"].EnumerateArray().Select(x => (object)x).Append(new { n = "share", t = sent, s = 6, p = new { how = "copied" } }).ToArray();
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v = again["v"], sent, active = 120, live = true, e = more }, iPhone, cookie: gamer.Cookie))).StatusCode);

        var stored = await Db(db => db.AnalyticsVisits.AsNoTracking().SingleAsync(v => v.Id == visit));
        Assert.Equal(visitor, stored.VisitorId);
        Assert.Equal(gamer.Id, stored.PlayerId);
        Assert.Equal(6, stored.Events);
        Assert.Equal(120, stored.ActiveSeconds);
        Assert.False(stored.Automated);
        Assert.True(stored.Standalone);
        Assert.Equal("room", stored.Landing);
        Assert.Equal("news.example.com", stored.ReferrerHost);
        Assert.Equal("newsletter", stored.UtmSource);
        // worked out as it arrived: the country its clock is set to, what sent it, how it arrived, and that it is new
        Assert.Equal(("SE", "newsletter", "invite", false), (stored.Country, stored.Source, stored.Channel, stored.Back));
        Assert.Contains("844", stored.Context);
        Assert.InRange((DateTimeOffset.UtcNow - stored.StartedAt).TotalSeconds, 115, 140);

        var events = await Db(db => db.AnalyticsEvents.AsNoTracking().Where(e => e.VisitId == visit).OrderBy(e => e.Seq).ToListAsync());
        Assert.Equal(["screen", "race_start", "race_end", "race_start", "share", "race_end"], events.Select(e => e.Name));
        Assert.InRange((DateTimeOffset.UtcNow - events[1].At).TotalSeconds, 85, 110);
        Assert.Contains("davos", events[1].Props);

        // the same browser again, by a friend's shared result found through a search: everything the sections ask about, odd details included
        var second = Guid.NewGuid();
        var later = new
        {
            v = new { visitor, visit = second, started = sent - 60_000, landing = "challenge", share = "abc123def456", device = "phone", platform = "ios", browser = "safari", lang = "en-IN", @ref = "https://www.google.co.uk/", tz = "Asia/Calcutta", tzo = 330, nth = 2, progress = new { races = 1 }, gpu = "Apple GPU", build = "be27f636e76a1b4d" },
            sent, active = 50, live = true,
            e = new object[]
            {
                new { n = "boot", t = sent - 59_000, s = 1, p = new { ms = 2400, kb = 9000 } },
                new { n = "online_connect", t = sent - 58_000, s = 2, p = new { ok = true, ms = 180 } },
                new { n = "room_enter", t = sent - 57_000, s = 3, p = new { room = "BCDF", @public = false, by = "create", members = 1 } },
                new { n = "invite", t = sent - 56_000, s = 4, p = new { room = "BCDF", how = "copied" } },
                new { n = "race_start", t = sent - 55_000, s = 5, p = new { race = 1, track = "davos", mode = "race", online = true, cc = 150, level = "normal", laps = 3, players = 1, racers = new[] { "elon" }, controls = new[] { "touch" }, humans = 2, field = 8, room = "BCDF", career = 1, with = new object[] { Guid.NewGuid().ToString(), 7, "not an id" } } },
                new { n = "race_end", t = sent - 20_000, s = 6, p = new { race = 1, track = "davos", mode = "race", outcome = "finished", rank = 2, time = 81.2, progress = 1, gap = 0.4, fps = 24, slow_frames = 0.4, p = new object[] { new { racer = "elon", used = new { tweet = 2, leak = "many" }, hit_with = new { tweet = 1 }, hit_by = "everything" }, "not a player" } } },
                new { n = "share", t = sent - 15_000, s = 7, p = new { how = "shared", id = "zzz999yyy888", rank = 2 } },
                new { n = "race_start", t = sent - 14_000, s = 8, p = new { race = 2, track = "davos", mode = "race", cc = 150, level = "hard", players = 1, racers = new[] { "sam" }, controls = new[] { "touch" }, with = "nobody" } },
                new { n = "online_connect", t = sent - 13_000, s = 9, p = new { ok = false, in_room = true, racing = true } },
                new { n = "quality_drop", t = sent - 12_000, s = 10, p = new { from = "high", to = "medium", track = "davos" } },
                new { n = "gl_lost", t = sent - 11_000, s = 11, p = new { racing = true } },
                new { n = "load_fail", t = sent - 10_000, s = 12, p = new { tag = "img", src = "/assets/tracks/davos.webp" } },
                new { n = "error", t = sent - 9_000, s = 13, p = new { message = "TypeError: Something {0} went wrong", where = "hud.js:1:1" } },
                new { n = "install_open", t = sent - 8_000, s = 14, p = new { kind = "ios" } },
                new { n = "away", t = sent - 7_000, s = 15, p = new { screen = "results" } },
            },
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(later, iPhone, cookie: gamer.Cookie))).StatusCode);
        var back = await Db(db => db.AnalyticsVisits.AsNoTracking().SingleAsync(v => v.Id == second));
        // Chrome's name for India's zone is one a Linux Postgres does not know; the country does not depend on that
        Assert.Equal(("IN", "Google", "share", true), (back.Country, back.Source, back.Channel, back.Back));
        Assert.Equal(527, await Db(db => db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM analytics_zones").SingleAsync()));
        // what sent a visit, from the linking site or the app the page was opened inside
        var sentBy = await Db(db => db.Database.SqlQuery<string>($"""
            SELECT concat_ws(' | ', analytics_referrer('news.ycombinator.com', ''), analytics_referrer('l.facebook.com', ''), analytics_referrer('', 'Mozilla/5.0 Mobile Instagram 410.0'),
                   analytics_referrer('blog.example.org', ''), analytics_channel('home', NULL, NULL, NULL, '', true), analytics_channel('home', 'duckduckgo.com', NULL, NULL, '', false),
                   analytics_channel('home', 'chatgpt.com', 'ad', 'cpc', '', false), coalesce(analytics_source(NULL, NULL, ''), 'none')) AS "Value"
            """).SingleAsync());
        Assert.Equal("social:Hacker News | social:Facebook | social:Instagram | site:blog.example.org | app | search | campaign | none", sentBy);

        // another browser cannot add to this visit
        var other = new { v = new { visitor = Guid.NewGuid(), visit }, sent, live = true, e = new[] { new { n = "screen", t = sent, s = 50, p = new { name = "forged" } } } };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(other))).StatusCode);
        Assert.Equal(6, await Db(db => db.AnalyticsEvents.CountAsync(e => e.VisitId == visit)));

        // a test browser's visit is stored, marked, and left out of the figures
        var robot = new { v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started = sent, webdriver = true }, sent, live = true, e = new[] { new { n = "race_start", t = sent, s = 1, p = new { track = "robot-only" } } } };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(robot))).StatusCode);
        Assert.True(await Db(db => db.AnalyticsVisits.AnyAsync(v => v.Automated)));
        // someone who played before the analytics existed is not new on their first counted visit
        var veteran = new { v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started = sent, nth = 1, tz = "Mars/Olympus_Mons", progress = new { races = 40 } }, sent, live = true, e = Array.Empty<object>() };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(veteran))).StatusCode);
        Assert.True(await Db(db => db.AnalyticsVisits.AnyAsync(v => v.Back && v.Country == null && v.Channel == "direct" && v.Events == 0)));

        // what the server will not take
        Assert.Equal(HttpStatusCode.BadRequest, (await http.SendAsync(Batch("not json"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.SendAsync(Batch(new { v = new { visitor = "me", visit = "now" }, e = Array.Empty<object>() }))).StatusCode);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await http.SendAsync(Batch(new { v = new { visitor, visit, pad = new string('x', TallyApi.MaxBodyBytes) } }))).StatusCode);
        var crossSite = Batch(batch);
        crossSite.Headers.Remove("Origin"); crossSite.Headers.Add("Origin", "https://elsewhere.example");
        Assert.Equal(HttpStatusCode.Forbidden, (await http.SendAsync(crossSite)).StatusCode);

        // the admin reads all of it, odd rows included, and the test browser is in none of it
        var admin = await app.Admin; var b = await app.Book(); var person = b.Of(visitor);
        Assert.Equal((2, 4), (person.Visits.Count, person.Races.Count)); Assert.Equal(["A friend’s room", "A friend’s shared result"], person.Visits.Select(v => v.Came.Label));
        await DeskTests.EveryPage(admin);
        var csv = await admin.Read("/admin/explore/own?m=races&by=track&part=csv"); Assert.Contains("Davos Circuit", csv); Assert.DoesNotContain("obot", csv);
        // one row per race: the first finished in first place; the odd one has a start and nothing usable after it
        var race = await Db(db => db.Database.SqlQuery<string>($"SELECT track || ' ' || outcome || ' ' || place::text || ' ' || racer || ' ' || controls AS \"Value\" FROM analytics_races WHERE visit_id = {visit} AND track = 'davos'").SingleAsync());
        Assert.Equal("davos finished 1 elon touch", race);
        Assert.Equal(2, await Db(db => db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM analytics_races WHERE visit_id = {visit}").SingleAsync()));
        // the second visit's online race: how close it was, who was in it, and one row for the person however often they come
        Assert.Equal("0.4 BCDF 2 24", await Db(db => db.Database.SqlQuery<string>($"SELECT concat_ws(' ', gap, room, humans, fps) AS \"Value\" FROM analytics_races WHERE visit_id = {second} AND online = 'yes'").SingleAsync()));
        Assert.Equal("2 f invite SE", await Db(db => db.Database.SqlQuery<string>($"SELECT concat_ws(' ', visits, known_before, channel, country) AS \"Value\" FROM analytics_people WHERE person_id = {visitor}").SingleAsync()));
        var raw = await admin.GetStringAsync($"/admin/visit/{visit}.json"); Assert.Contains("race_start", raw); Assert.DoesNotContain(second.ToString(), raw);
    }

    [Fact]
    public async Task An_app_is_told_by_where_it_came_from_and_a_beta_from_the_store()
    {
        await app.UseSettings();
        using var http = app.Http();
        long sent = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        async Task<Guid> Visit(Guid visitor, int minutes, string? native = null, bool beta = false, bool robot = false)
        {
            long started = sent - minutes * 60_000;
            var v = new { visitor, visit = Guid.NewGuid(), started, webdriver = robot, device = native == "ipados" ? "tablet" : "phone", app = native, app_store = native == null ? null : "appstore", browser = native == null ? "safari" : "app", hw = new { installer = beta ? "testflight" : null } };
            object[] e = [new { s = 1, n = "race_start", t = started + 1, p = new { race = 1, track = "davos", mode = "race" } }, new { s = 2, n = "race_end", t = started + 1000, p = new { race = 1, track = "davos", outcome = "finished" } }, new { s = 3, n = "race_start", t = started + 2000, p = new { race = 2, track = "davos", mode = "race" } }];
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, live = true, e }))).StatusCode); return visitor;
        }
        Guid first = Guid.NewGuid(), later = Guid.NewGuid();
        await Visit(first, 45, "ipados", beta: true); await Visit(first, 12); await Visit(later, 30); await Visit(later, 6, "ios", beta: true);
        Guid[] all = [first, later, await Visit(Guid.NewGuid(), 14, "macos"), await Visit(Guid.NewGuid(), 13, "ios"), await Visit(Guid.NewGuid(), 12, "ios", beta: true, robot: true)];
        var b = await app.Book(); var figures = b.About(all);
        Assert.Equal((6, 4, 12), (figures.N("visits"), figures.N("people"), figures.N("races")));
        Assert.Equal(("apple 2, testflight 2", "no 4, yes 2"), (figures.By("visits", "got"), figures.By("visits", "beta")));
        Assert.Equal(("ios 2, ipados 1, macos 1", "phone 4, tablet 1"), (figures.By("people", "ours"), figures.By("people", "on")));   // one of them has a phone and a tablet
        var beta = b.About(all, "got:testflight"); Assert.Equal((2, 4, 2), (beta.N("people"), beta.N("races"), beta.Share("finished").Hit));
        Assert.Equal(1, b.About(all, "got:testflight", "on:phone").N("people")); Assert.Equal(4, b.About(all, "beta:!yes").N("people"));
    }

    [Fact]
    public async Task A_visit_from_the_native_app_counts_and_the_admin_names_it()
    {
        await app.UseSettings();
        var http = app.Http();
        // the shells append to the web view's own user agent (docs: native apps architecture 4.5); it must not read as a robot
        const string AndroidTv = "Mozilla/5.0 (Linux; Android 14; BRAVIA 4K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 BillionaireKart/1.0.0 (android; tv)";
        Guid visitor = Guid.NewGuid(), visit = Guid.NewGuid();
        long sent = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var batch = new
        {
            v = new { visitor, visit, started = sent - 60_000, landing = "home", device = "tv", platform = "android", browser = "app", standalone = true, app = "android", app_form = "tv", app_store = "play", app_version = "1.0.0", app_build = "3100", bundled = false },
            sent, active = 50, live = true,
            e = new object[] { new { n = "screen", t = sent - 50_000, s = 1, p = new { name = "main" } } },
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(batch, AndroidTv))).StatusCode);
        var stored = await Db(db => db.AnalyticsVisits.AsNoTracking().SingleAsync(v => v.Id == visit));
        Assert.False(stored.Automated);
        Assert.Equal("app", stored.Browser);

        var b = await app.Book(); var v = b.Visits.Single(v => v.Id == visit);
        Assert.Equal(("our app", "android", "play", "tv", "Android 1.0.0 (3100)"), (v.App, v.Edition, v.Got, v.Kind, v.Version));
        Assert.Equal(1, b.About([visitor], "ours:android", "got:play", "on:tv", "version:Android 1.0.0 (3100)").N("people"));
        var page = await (await app.Admin).Read("/admin/growth/apps/android"); Assert.Contains("1.0.0 (3100)", page); Assert.Contains("Google Play", page);
    }

    [Fact]
    public async Task A_visit_is_placed_in_its_city_and_its_address_is_not_kept()
    {
        await app.UseSettings();
        var http = app.Http();
        var ready = DateTime.UtcNow.AddSeconds(20);
        while (app.Factory.Services.GetRequiredService<Cities>().Month == null && DateTime.UtcNow < ready) await Task.Delay(50);
        long sent = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        async Task<AnalyticsVisit> Visit(Guid visit, Guid visitor, string from)
        {
            var body = new { v = new { visitor, visit, started = sent, tz = "Asia/Tokyo" }, sent, live = true, e = Array.Empty<object>() };
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(body, from: from))).StatusCode);
            return await Db(db => db.AnalyticsVisits.AsNoTracking().SingleAsync(v => v.Id == visit));
        }
        Guid visitor = Guid.NewGuid(), one = Guid.NewGuid();

        // an address nobody can place (a private network): the clock's country, and no city
        var v = await Visit(one, visitor, "10.1.2.3");
        Assert.Equal(("JP", null, null), (v.Country, v.Region, v.City));
        // the same visit from an address that can be placed: the address outranks the clock
        v = await Visit(one, visitor, "::ffff:81.2.69.142");
        Assert.Equal(("GB", "England", "London", 51.5, -0.1), (v.Country, v.Region, v.City, v.Latitude, v.Longitude));
        // and then from another network: the visit has not moved
        v = await Visit(one, visitor, "89.160.20.112");
        Assert.Equal("London", v.City);
        v = await Visit(Guid.NewGuid(), visitor, "89.160.20.112");
        Assert.Equal(("SE", "Linköping"), (v.Country, v.City));
        Assert.Equal("London", await Db(db => db.Database.SqlQuery<string>($"SELECT city AS \"Value\" FROM analytics_people WHERE person_id = {visitor}").SingleAsync()));
        // no address is kept anywhere in the row
        Assert.False(await Db(db => db.Database.SqlQuery<bool>($"SELECT bool_or(x::text LIKE '%81.2.69.142%' OR x::text LIKE '%89.160.20.112%') AS \"Value\" FROM analytics_visits x").SingleAsync()));

        // the admin follows the person from one city to the other, and narrows to one of them
        var b = await app.Book(); var p = b.Of(visitor); Assert.Equal(["London", "Linköping"], p.Places.Select(x => x.City)); Assert.Equal("Linköping, Sweden", p.Now!.Full);
        Assert.Equal((1, 1, 1), (b.About([visitor]).N("found"), b.About([visitor], "city:London|England|GB").Rows(From.Everything).Count, b.About([visitor], "where:SE").Rows(From.Everything).Count));
        var admin = await app.Admin; Assert.Contains("in London", await admin.Read("/admin/people/all?city=London%7CEngland%7CGB")); Assert.Contains("IP Geolocation by DB-IP", Regex.Replace(await admin.Read("/admin/settings"), "<[^>]+>", ""));
    }

    [Fact]
    public async Task A_person_is_followed_from_the_front_page_through_every_return()
    {
        await app.UseSettings();
        var http = app.Http();
        await using var gamer = await app.NewGamer();
        const string iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1";
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), day = 86_400_000;
        string tag = "funnel" + Guid.NewGuid().ToString("N")[..8];   // keeps this test's people apart from the others'
        Guid ann = Guid.NewGuid(), bob = Guid.NewGuid(), cat = Guid.NewGuid(), annFirst = Guid.NewGuid();
        async Task Send(object v, long sent, object[] e, string agent = Chrome, string? cookie = null, string? from = null) =>
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, live = false, e }, agent, cookie, from))).StatusCode);
        object Ev(string n, long t, int s, object p) => new { n, t, s, p };
        object Race(int race, string track) => new { race, track, mode = "race", cc = 150, level = "normal", laps = 3, players = 1, racers = new[] { "elon" }, controls = new[] { "touch" } };

        // Ann reads the front page, presses Play, and wins; the game carries the visit on under the same id
        long t0 = now - 3 * day;
        object Arrives(bool site) => new { visitor = ann, visit = annFirst, started = t0, landing = "home", utm_campaign = tag, utm_source = "newsletter", site = site ? true : (bool?)null, device = "phone", platform = "ios", screen = new[] { 402, 874 }, dpr = 3, tz = "Europe/Stockholm", tzo = 60 };
        await Send(Arrives(true), now, [Ev("page", t0 + 100, 1, new { name = "front" })], iPhone, null, "1.128.0.5");
        Assert.False(await Db(db => db.AnalyticsVisits.Where(v => v.Id == annFirst).Select(v => v.Opened).SingleAsync()));
        await Send(Arrives(false), now, [Ev("press", t0 + 5000, 2, new { to = "/play", play = true }), Ev("boot", t0 + 8000, 3, new { ms = 2100 }), Ev("screen", t0 + 9000, 4, new { name = "main" }),
            Ev("race_start", t0 + 20_000, 5, Race(1, "davos")), Ev("race_end", t0 + 100_000, 6, new { race = 1, track = "davos", mode = "race", outcome = "finished", rank = 1, time = 78.5, progress = 1 }), Ev("share", t0 + 110_000, 7, new { how = "shared", id = "ann" + tag })], iPhone, gamer.Cookie, "1.128.0.5");
        var first = await Db(db => db.AnalyticsVisits.AsNoTracking().SingleAsync(v => v.Id == annFirst));
        Assert.True(first.Opened);
        // an iPhone does not say which it is; its screen narrows it down, and Safari's version is the system's
        Assert.StartsWith("iPhone 16 Pro, 17", first.Model);
        Assert.Equal(("iOS 27.1", "Telstra Pty Ltd"), (first.System, first.Provider));
        // two days later she is back, and quits a race
        await Send(new { visitor = ann, visit = Guid.NewGuid(), started = now - day, nth = 2, landing = "home", utm_campaign = tag, device = "phone", platform = "ios", tzo = 60, net_type = "wifi" }, now,
            [Ev("boot", now - day + 900, 1, new { ms = 700 }), Ev("race_start", now - day + 9000, 2, Race(1, "bliss-hills")), Ev("race_end", now - day + 30_000, 3, new { race = 1, track = "bliss-hills", mode = "race", outcome = "quit", progress = 0.4 }), Ev("error", now - day + 31_000, 4, new { message = "RangeError: {0} broke", where = "hud.js:1:1" })], iPhone, gamer.Cookie);
        // Bob never gets past the front page; Cat comes by Ann's shared result, on an app that knows its phone, and only looks around
        await Send(new { visitor = bob, visit = Guid.NewGuid(), started = now - day, landing = "home", utm_campaign = tag, site = true }, now, [Ev("page", now - day + 50, 1, new { name = "front" }), Ev("away", now - day + 4000, 2, new { screen = "front", part = "racers" })]);
        await Send(new { visitor = cat, visit = Guid.NewGuid(), started = now - day, landing = "challenge", share = "ann" + tag, utm_campaign = tag, browser = "app", app = "android", app_version = "1.0", device = "phone", hw = new { model = "SM-S938B", osVersion = "16", network = "cellular", launchMs = 640, lastExit = new { reason = "crash", at = now - day } } }, now,
            [Ev("boot", now - day + 800, 1, new { ms = 800 }), Ev("screen", now - day + 2000, 2, new { name = "main" }), Ev("device", now - day + 9000, 3, new { network = "wifi" })]);
        // an app in a simulator is one of our own tests
        var simulated = Guid.NewGuid();
        await Send(new { visitor = simulated, visit = Guid.NewGuid(), started = now - day, browser = "app", app = "ios", hw = new { model = "iPhone18,3", emulator = true } }, now, [Ev("boot", now - day + 800, 1, new { ms = 800 })]);
        Assert.True(await Db(db => db.AnalyticsVisits.AnyAsync(v => v.VisitorId == simulated && v.Automated && v.Model == "iPhone 17")));
        var app_visit = await Db(db => db.AnalyticsVisits.AsNoTracking().SingleAsync(v => v.VisitorId == cat));
        Assert.Equal(("Samsung Galaxy S25 Ultra", "Android 16", "cellular"), (app_visit.Model, app_visit.System, app_visit.Connection));

        var admin = await app.Admin; var b = await app.Book(); Person Ann = b.Of(ann), Bob = b.Of(bob), Cat = b.Of(cat);
        Assert.Same(Ann, b.Of(gamer.Id)); Assert.Equal((2, 2, 2), (Ann.Visits.Count, Ann.Days.Count, Ann.Races.Count)); Assert.Equal(["again", "found", "opened"], new[] { Ann, Bob, Cat }.Select(p => Dims.Steps[Reach.Of(p.Visits, p.Races).Far]));
        Assert.Equal((Ann, Told.Shared), (Cat.By, Cat.ByHow)); Assert.Equal([Cat], Ann.Brought);
        var all = b.About([ann, bob, cat, simulated]); Assert.Equal((3, 2, 1, 1), (all.N("found"), all.N("people"), all.N("racers"), all.N("back"))); Assert.Null(b.Find(simulated.ToString()));
        Assert.Equal((1, 2), all.Share("finished")); Assert.Equal((1, 2), all.Share("won"));   // who gave up did not win either

        // Ann's page, by her browser and by her online name: how she came, her racing, her public name, and whom she brought
        var player = await Db(db => db.Players.AsNoTracking().SingleAsync(p => p.Id == gamer.Id));
        foreach (var id in new[] { ann, gamer.Id })
        {
            var html = await admin.Read($"/admin/people/all/{id}"); Assert.DoesNotContain("{0} broke", html);
            foreach (var shown in new[] { Handles.Name(player.HandleTitle, player.HandleNumber), "Newsletter", "2 races", "Brought ", "1 person", "RangeError" }) Assert.Contains(shown, html);
        }
        var visit = await admin.Read($"/admin/people/all/{ann}@visit-{annFirst}"); foreach (var shown in new[] { "Pressed Play", "Finished 1st", "Davos Circuit", "Telstra Pty Ltd" }) Assert.Contains(shown, visit);
        visit = await admin.Read($"/admin/people/all/{cat}@visit-{Cat.Visits[0].Id}"); foreach (var shown in new[] { "Switched to Wi-Fi", "Galaxy S25 Ultra", "Android 16" }) Assert.Contains(shown, visit);
        Assert.Contains("Galaxy S25 Ultra", await admin.Read($"/admin/people/all/{cat}"));
        Assert.Contains("the website", await admin.Read($"/admin/people/all/{bob}"));
    }

    [Fact]
    public async Task Thousands_of_people_are_counted_right_and_in_time()
    {
        await app.UseSettings();
        string campaign = "many" + Guid.NewGuid().ToString("N");
        const int people = 3000;
        // Everybody loads the game. Every second one races, every fourth finishes, and every eighth finishes again two days later.
        // One person came 200 times and never raced.
        await Db(db => db.Database.ExecuteSqlAsync($$"""
            WITH who AS (SELECT n, gen_random_uuid() AS id FROM generate_series(1, {{people}}) n),
                 v AS (INSERT INTO analytics_visits (id, visitor_id, person_id, started_at, last_seen_at, active_seconds, events, automated, standalone, opened, back, context, utm_campaign, channel)
                       SELECT gen_random_uuid(), id, id, now() - interval '5 days' + k * interval '2 days' + n * interval '1 second', now() - interval '1 day', 60, 0, false, false, true, k > 0, '{}'::jsonb, {{campaign}}, 'campaign'
                       FROM who CROSS JOIN generate_series(0, 1) k WHERE k = 0 OR n % 8 = 0
                       UNION ALL SELECT gen_random_uuid(), id, id, now() - interval '3 days' + k * interval '5 minutes', now() - interval '1 day', 60, 0, false, false, true, true, '{}'::jsonb, {{campaign}}, 'campaign' FROM who CROSS JOIN generate_series(1, 199) k WHERE n = 1
                       RETURNING id, visitor_id, started_at, back)
            INSERT INTO analytics_events (visit_id, visitor_id, seq, at, name, props)
            SELECT v.id, v.visitor_id, e.seq, v.started_at + e.seq * interval '10 seconds', e.name, e.props::jsonb
            FROM v JOIN who ON who.id = v.visitor_id
            JOIN (VALUES (1, 'boot', '{}', 1), (2, 'screen', '{"name":"main"}', 1), (3, 'race_start', '{"race":1,"track":"davos"}', 2), (4, 'lap', '{"race":1}', 2), (5, 'race_end', '{"race":1,"outcome":"finished","rank":2}', 4)) AS e(seq, name, props, every)
              ON who.n % e.every = 0
            """));
        try
        {
            // it took about a second when this was written
            var watch = System.Diagnostics.Stopwatch.StartNew(); var b = await app.Book(); Assert.InRange(watch.Elapsed.TotalSeconds, 0, 20);
            var them = b.People.Where(p => p.Came.Link == campaign).Select(p => p.Id).ToList(); Assert.Equal(people, them.Count); var all = b.About(them);
            Assert.Equal((people, people + people / 8 + 199, people / 2 + people / 8, people / 2), (all.N("people"), all.N("visits"), all.N("races"), all.N("racers")));
            Assert.Equal((people / 4 + people / 8, people / 2 + people / 8), all.Share("finished"));
            Assert.Equal($"again {people / 8}, finished {people / 8}, opened {people / 2}, started {people / 4}", all.By("people", "far"));
            Assert.Equal((people / 8 + 1, 200), (all.N("back"), b.Of(them.MaxBy(p => b.Of(p).Visits.Count)).Visits.Count));
            watch.Restart(); await (await app.Admin).Read("/admin/people/all"); Assert.InRange(watch.Elapsed.TotalSeconds, 0, 10);
        }
        finally { await Db(db => db.AnalyticsVisits.Where(v => v.UtmCampaign == campaign).ExecuteDeleteAsync()); }
    }

    [Fact]
    public async Task A_day_is_the_owners_own_from_midnight_to_midnight_also_when_the_clocks_change()
    {
        await app.UseSettings();
        static DateTimeOffset Utc(int month, int day, int hour, int minute = 0) => new(2026, month, day, hour, minute, 0, TimeSpan.Zero);
        Guid ann = Guid.NewGuid(), bob = Guid.NewGuid(), spring = Guid.NewGuid();
        // Los Angeles: summer time began on 8 March 2026 and ended on 1 November 2026. Ann: late on Halloween, a few minutes later on the next day, and at the very end of
        // that day of 25 hours. Bob: twice on the 2nd, before and after midnight in UTC. The third: at both ends of the day of 23 hours, and just after it.
        var times = new (Guid Who, DateTimeOffset At)[] { (ann, Utc(11, 1, 6, 50)), (ann, Utc(11, 1, 7, 10)), (ann, Utc(11, 2, 7, 50)), (bob, Utc(11, 2, 23, 50)), (bob, Utc(11, 3, 0, 10)), (spring, Utc(3, 8, 8, 5)), (spring, Utc(3, 9, 6, 55)), (spring, Utc(3, 9, 7, 5)) };
        await Db(db => { db.AnalyticsVisits.AddRange(times.Select(t => new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = t.Who, PersonId = t.Who, StartedAt = t.At, LastSeenAt = t.At.AddMinutes(1), Opened = true })); return db.SaveChangesAsync(); });
        try
        {
            var b = await app.Book(); var two = b.About([ann, bob]);
            Assert.Equal("2026-10-31 1, 2026-11-01 2, 2026-11-02 2", two.By("visits", "day")); Assert.Equal("2026-03-08 2, 2026-03-09 1", b.About([spring]).By("visits", "day"));
            Assert.Equal((2, 1), (b.Of(ann).Days.Count, b.Of(bob).Days.Count)); Assert.Equal((2, 1), (two.N("fresh"), two.N("back"))); Assert.Equal("0 1, 15 1, 16 1, 23 2", two.By("visits", "hour"));
            var one = two with { Span = Span.Of("2026-11-01") }; Assert.Equal((2, 1), (one.N("visits"), one.N("people"))); Assert.Equal(3, (two with { Span = Span.Of("2026-10-31..2026-11-01") }).N("visits"));
            Assert.Equal("11:50 PM", Say.Time(times[2].At)); Assert.StartsWith("Nov 1", Say.Date(times[2].At));

            // everything follows the one setting
            await app.UseSettings(new() { ["AdminTimeZone"] = "Asia/Tokyo" }); b = await app.Book();
            Assert.Equal("2026-11-01 2, 2026-11-02 1, 2026-11-03 2", b.About([ann, bob]).By("visits", "day")); Assert.StartsWith("Nov 2", Say.Date(times[2].At));
        }
        finally { await app.UseSettings(); Guid[] who = [ann, bob, spring]; await Db(db => db.AnalyticsVisits.Where(v => who.Contains(v.VisitorId)).ExecuteDeleteAsync()); }
        var now = DateTimeOffset.UtcNow; Assert.Equal(("Just now", "12 minutes ago"), (Say.When(now), Say.When(now.AddMinutes(-12))));
        var yesterday = OwnerTime.Of(now).Date.AddHours(-2); Assert.StartsWith("Yesterday, ", Say.When(new DateTimeOffset(yesterday, OwnerTime.Zone.GetUtcOffset(yesterday))));
    }

    [Fact]
    public async Task A_figure_counts_what_it_says_and_no_more()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds();
        const string room = "BCDF"; var them = new List<Guid>();
        async Task Visit(int minutesAgo, object[] e, bool site = false, string? source = null, string? landing = null)
        {
            long began = sent - minutesAgo * 60_000L;
            var v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started = began, site, landing, utm_source = source, device = "phone", build = "abcdef1" };
            them.Add(v.visitor); Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e }))).StatusCode);
        }
        object Ev(int minutesAgo, int s, string n, object p) => new { n, s, t = sent - minutesAgo * 60_000L + s * 100, p };
        object Start(int race, string track, bool online = false) => new { race, track, mode = "race", level = "hard", cc = 200, players = 1, field = 8, humans = online ? 4 : 1, online, room = online ? room : null, racers = new[] { "sam" } };

        // three people follow a tagged link, read the website, and leave; a fourth opens the game, wins one race, and gives up two
        for (int i = 0; i < 3; i++) await Visit(50, [Ev(50, 1, "page", new { name = "front" })], site: true, source: "reddit");
        await Visit(50, [Ev(50, 1, "boot", new { ms = 900 }), Ev(49, 2, "race_start", Start(1, "davos")), Ev(47, 3, "race_end", new { race = 1, outcome = "finished", rank = 1 }),
            Ev(46, 4, "race_start", Start(2, "davos")), Ev(45, 5, "race_end", new { race = 2, outcome = "quit" }), Ev(44, 6, "race_start", Start(3, "datacenter-dash")), Ev(43, 7, "error", new { message = "TypeError", track = "datacenter-dash" }), Ev(43, 8, "gl_lost", new { track = "datacenter-dash" }), Ev(42, 9, "race_end", new { race = 3, outcome = "quit" })], source: "reddit");
        // one online race of four people, told by four devices; half an hour before it, two of them raced in the same room
        for (int i = 0; i < 4; i++) await Visit(40, [Ev(40, 1, "boot", new { }), .. i < 2 ? new[] { Ev(35, 2, "race_start", Start(1, "davos", true)), Ev(33, 3, "race_end", new { race = 1, outcome = "finished", rank = 3 }) } : [], Ev(5, 4, "race_start", Start(2, "davos", true)), Ev(3, 5, "race_end", new { race = 2, outcome = "finished", rank = 2 })]);
        // a game that was still open from the day before, and somebody who is racing now
        await Visit(20, [Ev(20, 1, "screen", new { name = "options" })], landing: "resume");
        await Visit(1, [Ev(1, 1, "boot", new { ms = 900 }), Ev(1, 2, "race_start", Start(1, "bliss-hills"))]);

        var b = await app.Book(); var all = b.About(them); double N(string measure, params string[] f) => b.About(them, f).N(measure);
        Assert.Equal((4, 1, 1), (N("found", "came:Reddit"), N("people", "came:Reddit"), N("racers", "came:Reddit")));   // the tag says "reddit": the same place as a visit from there without one
        Assert.Equal((2, 4, 2), (N("meets"), N("racers", "online:online"), N("races", "online:online"))); Assert.Equal("2 1, 4 1", b.About(them, "online:online").By("races", "humans"));
        Assert.Equal((6, (7, 9), (2, 9)), (N("races"), all.Share("finished"), all.Share("early")));   // the shares are of ten starts, and the one going on now is neither over nor lost
        Assert.Equal(((1, 3), (2, 3)), (b.About(them, "online:alone", "skill:hard").Share("finished"), b.About(them, "online:alone", "cc:200", "skill:hard", "end:!going").Share("early")));
        Assert.Equal("0-2 2", all.By("visits", "load"));   // a game that was still open loads nothing
        // a report belongs to the track it was on, and to no other one the visit raced
        Assert.Equal((2, 0, 2), (N("reports"), N("reports", "track:davos"), N("reports", "track:datacenter-dash"))); Assert.Equal((0, 7), all.Share("crashed"));
    }

    [Fact]
    public async Task Overlapping_batches_share_one_visit_and_only_new_events_take_space()
    {
        await app.UseSettings(new() { ["AnalyticsEventsPerVisit"] = "100" });
        try
        {
            using var http = app.Http();
            Guid visitor = Guid.NewGuid(), visit = Guid.NewGuid();
            long sent = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), started = sent - 60_000;
            async Task<HttpStatusCode> Send(Guid who, bool site, int active, params int[] seqs)
            {
                var v = new { visitor = who, visit, started, site, landing = site ? "home" : "race" };
                var e = seqs.Select(s => new { s, n = s == 9 ? "freeze" : "screen", t = site ? started : sent });
                using var response = await http.SendAsync(Batch(new { v, sent, active, e }));
                return response.StatusCode;
            }
            Task<AnalyticsVisit> Read() => Db(db => db.AnalyticsVisits.SingleAsync(v => v.Id == visit));

            // The game's first post can arrive with the previous page's last beacons. They replay a shared report.
            var first = await Task.WhenAll(Enumerable.Range(1, 8).Select(i => Send(visitor, i != 8, i, i, 9)));
            Assert.All(first, status => Assert.Equal(HttpStatusCode.NoContent, status));
            Assert.Equal(HttpStatusCode.NoContent, await Send(Guid.NewGuid(), false, 999, 999));
            var row = await Read();
            Assert.Equal((visitor, true, "race", 8, 9), (row.VisitorId, row.Opened, row.Landing, row.ActiveSeconds, row.Events));
            Assert.Equal(Enumerable.Range(1, 9), await Db(db => db.AnalyticsEvents.Where(e => e.VisitId == visit).OrderBy(e => e.Seq).Select(e => e.Seq).ToListAsync()));
            Assert.Equal(row.LastSeenAt, await Db(db => db.AnalyticsEvents.Where(e => e.VisitId == visit).MaxAsync(e => e.At)));
            Assert.Equal(1, await Db(db => db.ProblemReports.CountAsync(r => r.VisitId == visit)));

            // One place left. Both requests start with an event we already have.
            Assert.Equal(HttpStatusCode.NoContent, await Send(visitor, false, 10, Enumerable.Range(10, 90).ToArray()));
            var last = await Task.WhenAll(Send(visitor, false, 20, 1, 100), Send(visitor, false, 15, 1, 101));
            Assert.All(last, status => Assert.Equal(HttpStatusCode.NoContent, status));
            row = await Read();
            Assert.Equal((20, 100), (row.ActiveSeconds, row.Events));
            Assert.Equal(100, await Db(db => db.AnalyticsEvents.CountAsync(e => e.VisitId == visit)));
        }
        finally { await app.UseSettings(); }
    }

    [Fact]
    public async Task A_time_on_a_TV_is_counted_once_and_what_an_app_did_not_say_is_not_guessed()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds();
        var them = new List<Guid>();
        // one visit of a person of its own, half an hour ago: its events, each so many seconds after it began
        async Task<Guid> Visit(string os, (int At, string Name, object Details)[] events, bool live = false, bool site = false)
        {
            Guid id = Guid.NewGuid(), who = Guid.NewGuid(); them.Add(who);
            long began = live ? sent - (events[^1].At + 5) * 1000L : sent - 1800_000;
            object v = site ? new { visitor = who, visit = id, started = began, site = true, browser = "chrome", device = "desktop" }
                : new { visitor = who, visit = id, started = began, tv = events.Any(e => e.Name == "tv_on") ? true : (bool?)null, browser = os == "" ? "safari" : "app", app = os, app_store = "appstore", device = "phone", platform = os == "ios" ? "ios" : "android" };
            var batch = new { v, sent, live, e = events.Select((e, i) => new { s = i + 1, n = e.Name, t = began + e.At * 1000L, p = e.Details }).ToArray() };
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(batch))).StatusCode);
            return id;
        }
        object Race(int race, bool tv, string? outcome = null) => tv ? new { race, track = "davos", mode = "race", players = 1, outcome, fps = outcome == null ? (int?)null : 50, tv }
            : new { race, track = "davos", mode = "race", players = 1, outcome, fps = outcome == null ? (int?)null : 60 };
        object Read(bool tv, string did, params string[] tabs) => new { guide = "tv", from = "main", tabs, seconds = 20, tv, did };
        var found = new { w = 1920, h = 1080, hz = 60, link = "airplay", screen = "main", launch = false };
        object On(int nth, string by = "auto") => new { by, ms = 900, w = 1920, h = 1080, hz = 60, link = "airplay", controls = "handset", nth };
        object Off(string? why, double seconds, double? first = null, int races = 0, bool racing = false) => new { why, seconds, races, finished = races, first_input = first, racing, link = "airplay" };
        object Fail(string why, int nth) => new { why, by = "auto", ms = 6000, w = 1920, h = 1080, link = "airplay", nth, steps = new object[] { new object[] { 6000, "found" }, new object[] { 0, "timeout" } } };

        // It reads the guide, connects, drives a race that began on the phone, and one more: the guide led to a TV and is no sign.
        var worked = await Visit("ios", [(1, "guide_close", Read(false, "none", "airplay")), (5, "race_start", Race(1, false)), (30, "tv_found", found), (32, "tv_on", On(1)), (90, "race_end", Race(1, true, "finished")),
            (100, "race_start", Race(2, true)), (200, "race_end", Race(2, true, "finished")), (332, "tv_off", Off("play_here", 300, 3.1, 1))]);
        // an older app: no connection, no reason, and its last batch never came
        var older = await Visit("android", [(1, "tv_found", new { w = 1280, h = 720 }), (3, "tv_fail", new { w = 1280, h = 720, nth = 1 }), (40, "tv_on", new { by = "auto", w = 1280, h = 720, nth = 2 }), (50, "race_start", Race(1, true)), (100, "screen", new { name = "pause" })]);
        await Visit("ios", [(1, "guide_close", Read(false, "none", "airplay", "help")), (20, "screen", new { name = "main" })]);
        await Visit("", [(1, "guide_close", Read(false, "none", "airplay")), (20, "screen", new { name = "main" })]);   // a browser cannot tell of a TV
        await Visit("ios", [(1, "guide_close", Read(false, "controllers", "airplay")), (20, "race_start", Race(1, false)), (90, "race_end", Race(1, false, "quit"))]);
        await Visit("android", [(1, "tv_found", found), (60, "screen", new { name = "main" })]);
        await Visit("android", [(1, "tv_found", found), (5, "tv_choice", new { to = "keep" })]);
        await Visit("ios", [(1, "tv_found", found), (7, "tv_fail", Fail("no_scene", 1)), (20, "tv_fail", Fail("no_scene", 2)), (40, "tv_fail", Fail("no_scene", 3))]);
        // the controller fails once the game is there: one try, which did not work, and one thing that went wrong
        await Visit("ios", [(1, "tv_on", On(1)), (4, "tv_off", Off("controller", 3)), (4, "tv_fail", Fail("controller", 1))]);
        await Visit("ios", [(1, "tv_on", On(1, "player")), (47, "tv_idle", new { screen = "main", controls = "handset" }), (48, "tv_off", Off("play_here", 12))]);
        // a page that loads while the game is on the TV: a time there, and no move
        await Visit("ios", [(1, "tv_on", new { again = true, w = 1920, h = 1080, link = "airplay" }), (51, "tv_off", Off("page_ended", 50))]);
        await Visit("ios", [(1, "tv_on", On(1)), (41, "tv_off", Off("lost", 40, racing: true))]);
        var here = await Visit("ios", [(1, "tv_on", On(1))], live: true);
        var linux = await Visit("", [(0, "page", new { name = "download", guide = "linux" }), (1, "guide_choice", new { page = "linux", choice = "snap" }), (2, "guide_choice", new { page = "linux", choice = "snap", step = "arm64" }), (3, "command_copy", new { page = "linux", choice = "snap" })], site: true);
        await Visit("", [(0, "page", new { name = "download", guide = "linux" })], site: true);   // read it, and left
        await Visit("", [(0, "page", new { name = "tvguide" })], site: true);

        var b = await app.Book(); var all = b.About(them); var tries = b.Visits.Where(v => them.Contains(v.Visitor)).SelectMany(v => v.TvTries).ToList();
        Assert.Equal((5, 5), (tries.Count(t => t.Worked), tries.Count(t => !t.Worked)));   // a page that loads again on the TV is no try, and one whose controller never came up is one that failed
        Assert.Equal([("controller", 1), ("no_scene", 3), ("unknown", 1)], tries.Where(t => !t.Worked).GroupBy(t => t.Why).Select(g => (g.Key, g.Count())).OrderBy(x => x.Key));
        Assert.Equal("no 1, yes 3", all.By("races", "tv"));   // one that began on the phone was there, too
        Assert.Equal(2, b.Visits.Single(v => v.Id == worked).Races.Count(r => r.OnTv)); Assert.Null(b.Visits.Single(v => v.Id == older).TvTries.Single(t => t.Worked).Link);
        var admin = await app.Admin; var page = await admin.Read("/admin/problems/tv"); Assert.Contains("the phone offered no second screen in time", page, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Opened the Linux download guide", await admin.Read($"/admin/people/all/{b.Visits.Single(v => v.Id == linux).P!.Key}@visit-{linux}"));
        var story = Story.Tell(await Db(db => db.AnalyticsEvents.Where(e => e.VisitId == worked).OrderBy(e => e.Seq).ToListAsync()), now);
        Assert.Contains(story, l => l.Text == "The game left the TV after 5 min" && l.Detail == "Brought back with Play here");
    }

    [Fact]
    public async Task The_awkward_times_on_a_TV_count_as_what_they_were()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds();
        var them = new List<Guid>();
        // a visit: each event so many minutes before now
        async Task<Guid> Visit(Guid who, string os, (double Ago, string Name, object Details)[] events, string tz = "America/New_York", string? build = null, bool test = false)
        {
            var id = Guid.NewGuid(); them.Add(who);
            var v = new { visitor = who, visit = id, started = sent - (long)(events[0].Ago * 60_000), tv = events.Any(e => e.Name is "tv_on" or "tv_off") ? true : (bool?)null, webdriver = test, tz,
                browser = "app", app = os, app_version = "1.0.0", app_build = build, device = os == "ipados" ? "tablet" : "phone" };
            var e = events.Select((e, i) => new { s = i + 1, n = e.Name, t = sent - (long)(e.Ago * 60_000), p = e.Details }).ToArray();
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, live = false, e }))).StatusCode);
            return id;
        }
        object Race(bool? tv, string? outcome = null) => new { race = 1, track = "davos", mode = "race", players = 1, outcome, tv };
        object Tv(string? link, int w = 1920, int h = 1080) => new { w, h, link };
        object On(int nth, string? link, string by = "auto", int w = 1920, int h = 1080) => new { by, ms = 900, w, h, link, controls = "handset", nth };
        object Off(string? why, double seconds, string? link = null, bool racing = false, double? first = null) => new { why, seconds, races = 0, finished = 0, first_input = first, racing, link };
        Guid ada = Guid.NewGuid(), ben = Guid.NewGuid(), eve = Guid.NewGuid();

        // An older app: no reason, no connection. The guide's Play here, a moment before, says who brought the game back.
        var older = await Visit(ada, "ios", [(50, "tv_found", Tv(null)), (49.9, "tv_on", On(1, null)), (49.8, "race_start", Race(true)), (49.7, "race_end", Race(true, "finished")), (49.55, "tv_choice", new { to = "here" }), (49.5, "tv_off", Off(null, 20))], "Europe/Berlin");
        // The same person, two TVs in one visit. The first was disconnected from a menu, which is how people stop, and its connection
        // was only known at the end. The second went in the middle of a race.
        var two = await Visit(ada, "ios", [(40, "tv_found", Tv(null, 3840, 2160)), (39.9, "tv_on", On(1, null, w: 3840, h: 2160)), (38, "tv_off", Off("lost", 100, "cable")),
            (35, "tv_found", Tv("airplay")), (34.9, "tv_on", On(2, "airplay")), (34, "race_start", Race(true)), (31, "tv_off", Off("lost", 200, "airplay", true))], "Europe/Berlin", "3100");
        // never a tv_off, in a race that began on the phone
        var silent = await Visit(ben, "android", [(31, "race_start", Race(null)), (30, "tv_on", On(1, "miracast")), (29, "lap", Race(true)), (20, "screen", new { name = "pause" })]);
        await Visit(ben, "android", [(1300, "tv_on", On(1, "miracast")), (1290, "tv_off", Off("play_here", 600, "miracast"))]);   // the day before
        // across the edge of the hour: it got there before, raced in it, and came back in it
        await Visit(eve, "ios", [(65, "tv_on", On(1, "cable")), (55, "race_start", Race(true)), (53, "race_end", Race(true, "finished")), (50, "tv_off", Off("game", 900, "cable"))]);
        // the controller fails after ten minutes: the move had worked
        await Visit(Guid.NewGuid(), "ipados", [(45, "tv_on", On(1, "airplay")), (35, "tv_off", Off("controller", 600, "airplay", true)), (35, "tv_fail", new { why = "controller", by = "auto", ms = 601_000, nth = 1, link = "airplay" })]);
        // a game left open on the TV over a long break: a new visit, with no arrival of its own
        await Visit(Guid.NewGuid(), "ios", [(40, "tv_found", Tv("airplay")), (30, "tv_off", Off("background", 2000, "airplay"))]);
        // the third try, by hand, works, and the player takes the game back from the guide
        await Visit(Guid.NewGuid(), "ios", [(20, "tv_fail", new { why = "no_scene", by = "auto", ms = 6000, w = 1920, h = 1080, link = "airplay", nth = 1 }), (19, "tv_fail", new { why = "no_scene", by = "auto", ms = 6000, w = 1920, h = 1080, link = "airplay", nth = 2 }),
            (18, "tv_on", On(3, "airplay", "player")), (17.8, "tv_choice", new { to = "here" }), (17.8, "tv_off", Off("game", 10, "airplay", first: 4))]);
        await Visit(Guid.NewGuid(), "android", [(30, "tv_found", Tv("cast")), (10, "screen", new { name = "main" })]);
        // the system closed the TV's window, with the TV still there: nobody chose that
        await Visit(Guid.NewGuid(), "android", [(10, "tv_on", On(1, "cable")), (8, "tv_off", Off("closed", 120, "cable"))]);
        await Visit(Guid.NewGuid(), "android", [(30, "race_start", Race(null)), (28, "race_end", Race(null, "finished"))]);
        await Visit(Guid.NewGuid(), "ios", [(30, "tv_found", Tv("cable")), (29, "tv_fail", new { why = "gone", by = "auto", ms = 10, nth = 1 }), (28, "tv_on", On(2, "cable")), (27, "race_start", Race(true)), (26, "tv_off", Off("lost", 100, "cable", true))], test: true);

        var b = await app.Book(); var all = b.About(them); var tries = b.Visits.Where(v => them.Contains(v.Visitor)).SelectMany(v => v.TvTries).ToList();
        Assert.Equal((9, 2), (tries.Count(t => t.Worked), tries.Count(t => !t.Worked)));   // a controller that fails after ten minutes had worked
        // the connection can be known only once the game has left
        Assert.Equal([(null, 1), ("airplay", 3), ("cable", 3), ("miracast", 2)], tries.Where(t => t.Worked).GroupBy(t => t.Link).Select(g => (g.Key, g.Count())).OrderBy(x => x.Key));
        Assert.Equal("no 1, yes 4", all.By("races", "tv")); Assert.True(b.Visits.Single(v => v.Id == silent).Races.Single().OnTv);
        Assert.Equal(1, b.About(them, "where:DE", "tv:yes").N("racers")); Assert.Equal(b.Of(ada), b.Visits.Single(v => v.Id == older).P);
        Assert.Contains("The iPad’s controller stopped working while the game was on the TV", b.Problems.Where(p => p.Reports.Any(r => r.P != null && them.Contains(r.V!.Visitor))).Select(p => p.Title));
        var visit = await (await app.Admin).Read($"/admin/people/all/{ada}@visit-{two}"); foreach (var text in new[] { "The TV was disconnected in the middle of a race", "3840 × 2160" }) Assert.Contains(text, visit);
    }

    [Fact]
    public async Task Limits_hold_and_old_visits_are_let_go()
    {
        var http = app.Http();
        long sent = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        object Events(int from, int count) => Enumerable.Range(from, count).Select(i => new { n = "lap", t = sent, s = i, p = new { lap = i } }).ToArray();
        try
        {
            // a visit stores only so many events
            await app.UseSettings(new() { ["AnalyticsEventsPerVisit"] = "100" });
            Guid visitor = Guid.NewGuid(), visit = Guid.NewGuid();
            for (int i = 0; i < 3; i++)
                Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v = new { visitor, visit, started = sent }, sent, live = true, e = Events(i * 60, 60) }))).StatusCode);
            Assert.Equal(100, await Db(db => db.AnalyticsEvents.CountAsync(e => e.VisitId == visit)));

            // the website's front page leaves its totals out until enough races have been finished, then shows them by itself
            async Task<JsonElement> Stats(int from)
            {
                await app.UseSettings(new() { ["FrontPageTotalsFrom"] = from.ToString() });
                app.Factory.Services.GetRequiredService<StatsService>().Forget();
                return JsonDocument.Parse(await http.GetStringAsync("/api/stats")).RootElement;
            }
            var race = new object[]
            {
                new { n = "race_start", t = sent, s = 1, p = new { race = 1, track = "davos", mode = "race", racers = new[] { "elon" } } },
                new { n = "race_end", t = sent, s = 2, p = new { race = 1, track = "davos", mode = "race", outcome = "finished", rank = 1, time = 90.5, progress = 1 } },
            };
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v = new { visitor, visit = Guid.NewGuid(), started = sent }, sent, live = true, e = race }))).StatusCode);
            var shown = await Stats(1);
            Assert.True(shown.Int("finishes") >= 1);
            Assert.NotNull(shown.Str("track"));
            var held = await Stats(1_000_000);
            Assert.Equal((0, 0, 0), (held.Int("finishes"), held.Int("laps"), held.Int("hits")));
            Assert.Equal((null, null), (held.Str("track"), held.Str("racer")));

            // an address sends only so many reports
            await app.UseSettings(new() { ["AnalyticsBatchesPerAddress"] = "10" });
            var statuses = new List<HttpStatusCode>();
            for (int i = 0; i < 12; i++) statuses.Add((await http.SendAsync(Batch(new { v = new { visitor, visit }, sent, live = true, e = Array.Empty<object>() }))).StatusCode);
            Assert.Contains(HttpStatusCode.TooManyRequests, statuses);

            // a visit past the lifetime goes, with its events; one inside it stays
            await app.UseSettings(new() { ["AnalyticsKeepDays"] = "30" });
            var now = DateTimeOffset.UtcNow;
            Guid old = Guid.NewGuid();
            await Db(async db =>
            {
                db.AnalyticsVisits.Add(new AnalyticsVisit { Id = old, VisitorId = visitor, StartedAt = now.AddDays(-40), LastSeenAt = now.AddDays(-31) });
                db.AnalyticsEvents.Add(new AnalyticsEvent { VisitId = old, VisitorId = visitor, Seq = 1, At = now.AddDays(-31), Name = "screen" });
                return await db.SaveChangesAsync();
            });
            Assert.Equal(1, await Db(db => TallyApi.Prune(db, app.Settings.Current, now)));
            Assert.False(await Db(db => db.AnalyticsEvents.AnyAsync(e => e.VisitId == old)));
            Assert.Equal(100, await Db(db => db.AnalyticsEvents.CountAsync(e => e.VisitId == visit)));
        }
        finally { await app.UseSettings(); }
    }
}
