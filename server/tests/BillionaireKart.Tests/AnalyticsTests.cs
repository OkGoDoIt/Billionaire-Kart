using System.Net;
using System.Text;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Pages.Admin;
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
    public async Task TestFlight_keeps_the_latest_external_counts_and_leaves_gaps_for_missed_checks()
    {
        const string url = "/admin/analytics?view=testflight&days=1&device=phone";
        Assert.Equal(HttpStatusCode.Redirect, (await app.Http().GetAsync(url)).StatusCode);
        var admin = await app.Admin;
        Assert.Contains("No TestFlight data", await admin.GetStringAsync(url));
        var hour = new DateTimeOffset(DateTimeOffset.UtcNow.UtcTicks / TimeSpan.TicksPerHour * TimeSpan.TicksPerHour, TimeSpan.Zero);
        var latest = new TestFlightSnapshot { CheckedAt = hour, SignedUp = 9998, Pending = 2, Installed = 8000, LinkEnabled = true, ViaLink = 7500 };
        await Db(async db =>
        {
            db.TestFlightSnapshots.AddRange(
                new() { CheckedAt = hour.AddDays(-2), SignedUp = 100 },
                new() { CheckedAt = hour.AddHours(-2), SignedUp = 9000 },
                new() { CheckedAt = hour.AddHours(-2).AddMinutes(15), SignedUp = 9500, Installed = 7000 },
                latest);
            return await db.SaveChangesAsync();
        });
        try
        {
            var page = await admin.GetStringAsync(url);
            Assert.Contains("[9500,null,9998]", page);
            Assert.Contains("[7000,null,8000]", page);
            Assert.Contains("view=people&amp;device=phone", page);   // Apple's counts know no filters, but the way on to the other sections keeps them
            Assert.Contains("Beta full", await admin.GetStringAsync("/admin/analytics"));
            Assert.Equal(0, latest.Remaining);
            latest.Pending = 0;
            latest.LinkLimit = 7501;
            Assert.Equal(1, latest.Remaining);
            Assert.True(latest.Low);
            latest.LinkLimit = 7000;
            Assert.Equal(0, latest.Remaining);
        }
        finally { await Db(db => db.TestFlightSnapshots.ExecuteDeleteAsync()); }
    }

    [Fact]
    public async Task Race_interruptions_include_recovered_sockets_and_stay_separate_from_failed_connections()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds();
        var campaign = Guid.NewGuid().ToString("N");
        var v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started = sent - 90_000, utm_campaign = campaign };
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
        var slice = new Slice(now.AddMinutes(-1), now.AddSeconds(-15), new Dictionary<string, string> { ["campaign"] = campaign });
        var drops = await Db(db => slice.RaceDisconnects(db));
        Assert.Equal((3, 1d), (drops.Count, drops.A));
        var all = slice.Over(now.AddHours(-1), now);
        var totals = await Db(db => all.OnlineTotals(db));
        Assert.Equal((1d, 1d), (totals.A, totals.B));
        var losses = await Db(db => all.RaceDisconnects(db));
        Assert.Equal((4, 2d), (losses.Count, losses.A));
        var events = await Db(db => db.AnalyticsEvents.Where(e => e.VisitId == v.visit).OrderBy(e => e.Seq).ToListAsync());
        var story = Story.Tell(events, now);
        Assert.Equal(5, story.Count(line => line.Kind == "bad")); // four drops and the failed attempt
        Assert.Equal(3, story.Count(line => line.Kind == "good"));
    }

    [Fact]
    public async Task Steering_counts_each_comparer_once_and_keeps_mixed_and_shared_results_out()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds(), started = sent - 900_000;
        var campaign = Guid.NewGuid().ToString("N");
        var v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started, utm_campaign = campaign, device = "phone" };
        var events = new List<object> { new { n = "screen", t = started, s = 1, p = new { name = "main" } } };
        void Race(int race, string? steering, int rank, int players = 1, string outcome = "finished", string mode = "race")
        {
            long t = started + race * 90_000L;
            events.Add(new { n = "race_start", t, s = race * 2, p = new { race, players, mode, track = "davos", cc = 150, controls = new[] { "touch" } } });
            events.Add(new { n = "race_end", t = t + 60_000, s = race * 2 + 1, p = new { race, outcome, rank, walls = rank, rescues = 1,
                p = new[] { new { steering, finished = outcome == "finished", best_lap = rank * 10 } } } });
        }
        Race(1, "classic", 3);
        Race(2, "smooth", 2);
        Race(3, "smooth", 1, mode: "timetrial");
        Race(4, "smooth", 8, outcome: "quit");
        Race(5, "mixed", 7);
        Race(6, "classic", 1, players: 2);
        Race(7, null, 4);
        Race(8, "other", 5);
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e = events }))).StatusCode);
        var slice = new Slice(now.AddHours(-1), now, new Dictionary<string, string> { ["campaign"] = campaign });
        var rows = await Db(db => slice.Steering(db));
        Assert.Equal(["smooth", "classic"], rows.Select(r => r.K));
        var s = rows[0];
        Assert.Equal(3, s.Count);
        Assert.Equal(1, s.A);
        Assert.Equal(1, s.B);
        Assert.Equal(0, rows[1].B);
        Assert.Equal(2d / 3, s.C!.Value, 4);
        Assert.Equal(2, s.D);
        Assert.Equal(15, s.E);
        Assert.Equal(1.5, s.F);
        var page = await (await app.Admin).GetStringAsync($"/admin/analytics?days=1&view=racing&campaign={campaign}");
        Assert.Contains("Touch steering", page);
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

        var slice = new Slice(now.AddHours(-1), now.AddHours(1), new Dictionary<string, string> { ["campaign"] = campaign });
        Assert.Equal((5, 3), (await Db(db => slice.Entrances(db))) is [var row] ? (row.Started, row.Finished) : default);
        var steps = new[] { "started", "finished" }.Select(k => Moment.ByKey[k]).ToList();
        var admin = await app.Admin;
        Assert.Contains("id=\"funnel\"", await admin.GetStringAsync($"/admin/analytics?days=1&view=journeys&campaign={campaign}&step=started&step=finished"));
        Assert.Equal(steps.Count, (await Db(db => slice.FunnelSteps(db, steps, people: true))).Count);
        Assert.Contains("Finished 5th", WebUtility.HtmlDecode(await admin.GetStringAsync($"/admin/analytics/visit?id={crossed}")));
        foreach (string view in new[] { "overview", "racing", "sharing", "arriving", "tv" }) (await admin.GetAsync($"/admin/analytics?days=1&view={view}&campaign={campaign}")).EnsureSuccessStatusCode();
    }
    sealed record Ended(string Outcome, double? Place, double? Seconds, double? Progress);

    [Fact]
    public async Task Website_bounces_and_direct_links_have_separate_denominators()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds(), started = sent - 600_000;
        string campaign = Guid.NewGuid().ToString("N"), qr = campaign[..10], result = campaign[10..20];
        async Task Visit(string? page, string landing, bool site, string? via, params (string Name, object Props)[] events)
        {
            var v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started, utm_campaign = campaign, landing, site, via, first_page = page };
            var e = events.Select((item, i) => new { n = item.Name, s = i + 1, t = started + i * 1000, p = item.Props });
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e }))).StatusCode);
        }
        var front = ("page", new { name = "front" });
        var game = ("game_open", new { route = "play" });
        var play = ("press", new { play = true });
        var start = ("race_start", new { race = 1, track = "davos" });
        await Visit("front", "home", true, null, front);
        await Visit("front", "home", true, null, front, play);
        var admin = await app.Admin;
        string path = $"/admin/analytics?days=7&campaign={campaign}";
        // A website-only slice still renders a funnel on both views.
        foreach (string url in new[] { path, path + "&view=arriving" })
            Assert.Contains("id=\"entrances\"", await admin.GetStringAsync(url));
        await Visit("front", "home", false, null, front, ("page", new { name = "directory" }), ("page", new { name = "guide" }),
            play, play, game, start, ("race_end", new { outcome = "finished" }), ("race_start", new { race = 2, track = "davos" }));
        await Visit(null, "home", true, null, ("page", new { name = "quiz" }), ("page", new { name = "license" }));
        await Visit("play", "home", false, null, game, ("qr", new { code = qr }), ("share", new { code = result, how = "qr" }), front, play);
        await Visit("room", "room", false, qr, game, start);
        await Visit("room", "room", false, "otherlink1", game);
        await Visit("challenge", "challenge", false, result, game);
        await Visit("pad", "pad", true, null, ("page", new { name = "pad" }));
        await Visit("pad", "pad", false, null, ("boot", new { }), ("page", new { name = "pad" }));
        var slice = new Slice(now.AddHours(-1), now, new Dictionary<string, string> { ["campaign"] = campaign });
        var rows = (await Db(db => slice.Entrances(db))).ToDictionary(r => r.Route);
        var home = rows["front"];
        Assert.Equal((3, 1, 2, 1, 1, 1, 1), (home.Visits, home.Browsed, home.Pressed, home.Opened, home.Started, home.Finished, home.Again));
        Assert.Equal(10, rows.Values.Sum(r => r.Visits));
        Assert.Equal(5, rows.Values.Sum(r => r.Opened));
        Assert.Equal(0, rows["play"].Pressed);
        Assert.Equal(1, rows["quiz"].Browsed);
        Assert.Equal(1, rows["roomqr"].Started);
        Assert.Equal(0, rows["room"].Started);
        Assert.Equal(1, rows["resultqr"].Opened);
        Assert.Equal(2, rows["pad"].Visits);
        Assert.Equal(0, rows["pad"].Opened);
        Assert.Equal(5, (await Db(db => slice.Totals(db))).Visits);
        var filtered = new Slice(now.AddHours(-1), now, new Dictionary<string, string> { ["campaign"] = campaign, ["firstpage"] = "front" });
        Assert.Equal(3, Assert.Single(await Db(db => filtered.Entrances(db))).Visits);
        Assert.Equal(1, (await Db(db => filtered.Totals(db))).Visits);
        Assert.Contains("id=\"funnel\"", await admin.GetStringAsync(path + "&view=journeys&compare=firstpage&per=visit"));
    }

    [Fact]
    public async Task Quick_races_reach_the_funnel_before_boot_and_keep_their_first_link()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds(), started = sent - 2 * 86_400_000;
        string campaign = Guid.NewGuid().ToString("N");
        var visitor = Guid.NewGuid();
        var v = new { visitor, visit = Guid.NewGuid(), started, utm_campaign = campaign, device = "phone", entry = new { kind = "racer", racer = "demis", track = "bliss-hills" } };
        var events = new List<object>();
        void Emit(string n, object p) => events.Add(new { n, s = events.Count + 1, t = started + events.Count * 1000L, p });
        Emit("page", new { name = "front" });
        Emit("press", new { on = "front", play = true, entry = "racer" });
        Emit("race_start", new { race = 1, track = "bliss-hills", guide = true, action = "entry" });
        Emit("boot", new { });
        foreach (int percent in new[] { 0, 5, 25, 50, 75 }) Emit("race_progress", new { race = 1, percent });
        Emit("race_end", new { race = 1, outcome = "finished", rank = 1 });
        Emit("track_share", new { how = "copied" });
        Emit("share", new { how = "cancelled" });
        Emit("share", new { how = "saved" });
        Emit("store_open", new { on = "results" });
        Emit("install_prompt", new { outcome = "accepted" });
        Emit("race_start", new { race = 2, track = "davos", guide = true, action = "next" });
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e = events }))).StatusCode);
        // A previous page's queued beacon can arrive last. Its duplicate event and
        // older context must leave the first Play link and opening intact.
        var delayed = new { visitor, v.visit, started, site = true, first_page = "front" };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v = delayed, sent, e = events.Take(1) }))).StatusCode);
        var back = new { visitor, visit = Guid.NewGuid(), started = sent - 60_000, standalone = true };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v = back, sent, e = new[] { new { n = "boot", s = 1, t = sent - 50_000 } } }))).StatusCode);

        var slice = new Slice(now.AddDays(-3), now, new Dictionary<string, string> { ["campaign"] = campaign });
        async Task<string[]> Steps(string keys, string by = "entry", bool people = false)
        {
            var steps = keys.Split(',').Select(k => Moment.ByKey[k]).ToList();
            var rows = await Db(db => slice.FunnelSteps(db, steps, people, Dimension.ByKey[by]));
            return rows.OrderBy(r => r.K).Select(r => r.K2).ToArray();
        }
        Assert.Equal(1, (await Db(db => slice.Funnel(db))).Finished);
        Assert.Equal(Enumerable.Repeat("racer", 5), await Steps("front,play,started,finished,started"));
        Assert.Equal(Enumerable.Repeat("demis", 7), await Steps("started,go,driving,quarter,half,threequarters,finished", "entryracer"));
        Assert.Equal(Enumerable.Repeat("bliss-hills", 5), await Steps("quick,finished,next,returned,appopen", "entrytrack", true));
        Assert.Equal(["racer"], await Steps("trackshare,shared"));
        Assert.Equal(["racer", "racer"], await Steps("storelink,accepted,installed"));
        Assert.Empty(await Steps("menu,started"));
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

        var slice = new Slice(now.AddHours(-1), now, new Dictionary<string, string> { ["campaign"] = campaign });
        var levels = await Db(async db =>
        {
            var difficulty = Assert.Single(await slice.Difficulty(db));
            Assert.Equal(("easy", 2, .5), (difficulty.K2, difficulty.Count, difficulty.A!.Value));
            // A first race with no AI does not turn the first race against AI into a debut.
            var later = Assert.Single(await slice.FirstRace(db));
            Assert.Equal(("later", 2, .5), (later.K, later.Count, later.B!.Value));
            return await slice.By(db, Dimension.ByKey["level"]);
        });
        Assert.Equal(5, levels.Sum(row => row.Races));
        Assert.Equal(2, levels.Single(row => row.Value == "").Races);
        Assert.DoesNotContain(levels, row => row.Value == "normal");
        var admin = await app.Admin;
        var profile = await admin.GetStringAsync($"/admin/analytics/person?id={v.visitor}");
        Assert.Contains(Dimension.ByKey["level"].NameOf("easy"), profile);
        Assert.DoesNotContain(Dimension.ByKey["level"].NameOf("normal"), profile);
    }

    [Fact]
    public async Task The_overview_counts_people_who_raced_across_automatic_and_manual_links()
    {
        await app.UseSettings();
        var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        var campaign = Guid.NewGuid().ToString("N");
        string browser = $"bk_browser={Guid.NewGuid():N}";
        async Task<Guid> Visit(int minutesAgo, string? track, string? cookie = null, bool test = false)
        {
            var visitor = Guid.NewGuid();
            long sent = now.ToUnixTimeMilliseconds(), started = sent - minutesAgo * 60_000L;
            // Keep the six visits within one local clock hour even when the test runs near the hour.
            var v = new { visitor, visit = Guid.NewGuid(), started, utm_campaign = campaign, device = "phone", tzo = -now.Minute, webdriver = test };
            var events = new List<object> { new { n = "screen", t = started, s = 1, p = new { name = "main" } } };
            if (track != null) events.Add(new { n = "race_start", t = started + 120_000, s = 2, p = new { race = 1, track } });
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e = events }, cookie: cookie))).StatusCode);
            return visitor;
        }

        var web = await Visit(55, "davos", browser);
        await Visit(45, "davos", browser);
        var phone = await Visit(35, "bliss-hills");
        await Visit(25, "davos");
        await Visit(15, null);
        await Visit(10, null);
        var robot = await Visit(5, "davos", test: true);
        await Visit(1441, "apple-park", browser);   // the visit began before the cutoff, the race after it
        var slice = new Slice(now.AddDays(-1), now, new Dictionary<string, string> { ["campaign"] = campaign });
        var separated = await Db(async db =>
        {
            await SamePerson.RefreshAsync(db);
            Assert.Equal(3, (await slice.Totals(db)).PeopleRacing);
            await SamePerson.CombineAsync(db, [web, phone]);
            var current = await slice.Totals(db);
            Assert.Equal((6, 4, 5, 2), (current.Visits, current.People, current.Races, current.PeopleRacing));
            var hours = await slice.Series(db, TimeSpan.FromHours(1));
            // hours by the clock: the first column is what is left of the hour in which the span begins
            Assert.Equal(slice.From.ToUnixTimeMilliseconds(), hours[0].At.ToUnixTimeMilliseconds());
            Assert.All(hours.Skip(1), h => Assert.Equal((0, 0), (h.At.Minute, h.At.Second)));
            Assert.InRange(hours.Count, 24, 25);
            Assert.Equal((6, 5), (hours.Sum(h => h.Visits), hours.Sum(h => h.Races)));
            Assert.Equal((0, 1), (hours[0].Visits + hours[1].Visits, hours[0].PeopleRacing + hours[1].PeopleRacing));
            Assert.Equal(2, Assert.Single(await slice.By(db, Dimension.ByKey["device"])).PeopleRacing);
            var tracks = await slice.By(db, Dimension.ByKey["track"]);
            Assert.Equal(2, tracks.Single(t => t.Value == "davos").PeopleRacing);
            Assert.Equal(1, tracks.Single(t => t.Value == "bliss-hills").PeopleRacing);
            var previous = await slice.Over(now.AddDays(-2), slice.From).Totals(db);
            Assert.Equal((1, 0), (previous.People, previous.PeopleRacing));
            // The same people and time boundaries apply to the other reports. A race on
            // an older visit still counts, but the visit itself and its older events do not.
            var people = await slice.People(db, "visits", 0, 20);
            Assert.Equal(4, people.Count);
            Assert.Equal((3, 1, 4), (people[0].Visits, people[0].Days, people[0].Races));
            Assert.DoesNotContain(people, p => p.VisitorId == robot);
            var active = await slice.Active(db);
            Assert.Equal((4d, 3d, 1d, 1.5, 1d), (active.N, active.A!.Value, active.B!.Value, active.D!.Value, active.E!.Value));
            Assert.Equal(1, current.Returning);
            var growth = await slice.Growth(db, TimeSpan.FromHours(1));
            Assert.Equal(hours.Select(h => h.At), growth.Select(g => g.T!.Value));
            Assert.InRange(growth.Sum(g => g.Count), 4, 5);   // Ann's three visits can lie in two hours
            Assert.Equal(4, (await slice.Hours(db)).Sum(h => h.Count));
            Assert.Equal(2, (await slice.Gaps(db)).Sum(g => g.Count));
            Assert.Equal(4, (await slice.OnlineAndReturning(db)).Sum(g => g.Count));
            Assert.Equal(4, (await slice.HealthTotals(db)).Count);
            Assert.Equal(4, (await slice.Installs(db)).Count);
            Assert.Equal(4, Assert.Single(await slice.Arrivals(db, Slice.Arrival.Channel)).Count);
            var network = await Network.Load(db, slice);
            Assert.Equal(4, network.People.Count);
            Assert.Null(network.Of(robot));
            Assert.Equal(3, network.Of(phone)!.Visits);
            Assert.Equal(4, network.Of(web)!.Races);
            Assert.Equal(4, (await slice.NextSteps(db, "", [])).Sum(g => g.Count));
            Assert.Equal(6, (await slice.NextSteps(db, "", [], false)).Sum(g => g.Count));
            // Cut a window just before a race. Neither the race nor a later visit can
            // advance the funnel or make a track filter match in the earlier window.
            var shortSpan = slice.Over(now.AddMinutes(-56), now.AddMinutes(-54));
            var steps = new[] { Moment.ByKey["arrived"], Moment.ByKey["started"] };
            Assert.Equal(1, Assert.Single(await shortSpan.FunnelSteps(db, steps, true)).Count);
            Assert.Equal(0, Assert.Single(await shortSpan.People(db, "visits", 0, 10)).Races);
            var narrow = new Slice(shortSpan.From, shortSpan.To, new Dictionary<string, string> { ["campaign"] = campaign, ["track"] = "davos" });
            Assert.Equal(0, (await narrow.Totals(db)).Visits);
            Assert.Empty(await narrow.FunnelSteps(db, steps, true));
            await SamePerson.SeparateAsync(db, phone);
            return (await slice.Totals(db)).PeopleRacing;
        });
        Assert.Equal(3, separated);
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

        // the admin's page and its export read all of it, odd rows included
        var admin = await app.Admin;
        var page = await admin.GetAsync("/admin/analytics?days=1");
        var html = await page.Content.ReadAsStringAsync();
        Assert.True(page.IsSuccessStatusCode, html);
        Assert.Contains("Davos Circuit", html);
        Assert.DoesNotContain("robot-only", html);
        // every way of narrowing and cutting the page answers, whatever is asked of it
        foreach (var query in new[]
        {
            "?days=1&track=davos", "?days=7&track=davos&device=phone&by=racer&sort=quit", "?days=30&device=phone&by=track&sort=place", "?days=365&visitor=back&by=from",
            "?days=90&racer=elon&controls=touch&online=no&mode=race&cc=150&level=normal&players=1&by=browser&sort=fps", "?days=1&installed=yes&system=ios&browser=safari&arrived=room&campaign=newsletter&language=en-US",
            "?days=12&by=nonsense&sort=%27%3B--&track=%27%20OR%201%3D1%20--&quality=", "?days=1&track=no-such-track",
            // every section, over every span, narrowed by visits and by races
            "?days=1&view=arriving", "?days=7&view=arriving&country=SE&from=newsletter", "?days=365&view=arriving&track=davos&by=country",
            "?days=1&view=returning", "?days=7&view=returning&device=phone", "?days=30&view=returning&racer=elon", "?days=90&view=returning", "?days=365&view=returning&arrived=share",
            "?days=1&view=sharing", "?days=90&view=sharing&track=davos", "?days=1&view=racing", "?days=30&view=racing&controls=touch&country=IN", "?days=365&view=racing&visitor=new",
            "?days=1&view=online", "?days=30&view=online&online=yes", "?days=1&view=health", "?days=365&view=health&version=be27f63&browser=safari",
            "?days=1&view=nonsense&country=%27%3B--", "?days=1&view=health&device=tablet",
        })
        {
            var sliced = await admin.GetAsync("/admin/analytics" + query);
            Assert.True(sliced.IsSuccessStatusCode, query + "\n" + await sliced.Content.ReadAsStringAsync());
        }
        var arriving = await admin.GetStringAsync("/admin/analytics?days=1&view=arriving");
        Assert.Contains("Sweden", arriving);
        Assert.Contains("India", arriving);
        Assert.Contains("Google", arriving);
        Assert.Contains("Viral Tweet", await admin.GetStringAsync("/admin/analytics?days=1&view=racing"));
        var health = await admin.GetStringAsync("/admin/analytics?days=1&view=health");
        Assert.Contains("TypeError", health);
        Assert.DoesNotContain("Something {0} went wrong", health);
        var phones = await admin.GetStringAsync("/admin/analytics?days=1&track=davos&device=phone");
        Assert.Contains("Where races were given up", phones);
        Assert.Contains("Stop filtering by Device", phones);
        Assert.Contains("Nothing matches", await admin.GetStringAsync("/admin/analytics?days=1&device=handheld"));
        // one row per race: the first finished in first place; the odd one has a start and nothing usable after it
        var race = await Db(db => db.Database.SqlQuery<string>($"SELECT track || ' ' || outcome || ' ' || place::text || ' ' || racer || ' ' || controls AS \"Value\" FROM analytics_races WHERE visit_id = {visit} AND track = 'davos'").SingleAsync());
        Assert.Equal("davos finished 1 elon touch", race);
        Assert.Equal(2, await Db(db => db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM analytics_races WHERE visit_id = {visit}").SingleAsync()));
        // the second visit's online race: how close it was, who was in it, and one row for the person however often they come
        Assert.Equal("0.4 BCDF 2 24", await Db(db => db.Database.SqlQuery<string>($"SELECT concat_ws(' ', gap, room, humans, fps) AS \"Value\" FROM analytics_races WHERE visit_id = {second} AND online = 'yes'").SingleAsync()));
        Assert.Equal("2 f invite SE", await Db(db => db.Database.SqlQuery<string>($"SELECT concat_ws(' ', visits, known_before, channel, country) AS \"Value\" FROM analytics_people WHERE person_id = {visitor}").SingleAsync()));
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/admin/analytics/visit?id={visit}")).StatusCode);
        var csv = await admin.GetStringAsync("/admin/analytics?handler=export&days=1");
        Assert.Contains("race_start", csv);
        Assert.Contains(visit.ToString(), csv);
        Assert.DoesNotContain("robot-only", csv);
        Assert.Contains("person_id", csv);
        var filtered = await admin.GetStringAsync("/admin/analytics?handler=export&days=1&country=SE");
        Assert.Contains(visit.ToString(), filtered);
        Assert.DoesNotContain(second.ToString(), filtered);
        Assert.Equal(HttpStatusCode.Redirect, (await app.Http().GetAsync("/admin/analytics")).StatusCode);
    }

    [Fact]
    public async Task TestFlight_visits_people_and_first_source_filter_the_same_reports_and_comparisons()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds();
        string campaign = Guid.NewGuid().ToString("N");
        async Task<Guid> Visit(Guid visitor, int minutes, string? native = null, bool beta = false, bool robot = false)
        {
            long started = sent - minutes * 60_000;
            var v = new
            {
                visitor, visit = Guid.NewGuid(), started, utm_campaign = campaign, webdriver = robot,
                device = native == "ipados" ? "tablet" : "phone", app = native, app_store = native == null ? null : "appstore",
                browser = native == null ? "safari" : "app", hw = new { installer = beta ? "testflight" : null },
            };
            object[] e =
            [
                new { s = 1, n = "race_start", t = started + 1, p = new { race = 1, track = "davos", mode = "race" } },
                new { s = 2, n = "race_end", t = started + 1000, p = new { race = 1, track = "davos", outcome = "finished" } },
                new { s = 3, n = "race_start", t = started + 2000, p = new { race = 2, track = "davos", mode = "race" } },
            ];
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, live = true, e }))).StatusCode);
            return v.visit;
        }
        var first = Guid.NewGuid();
        var later = Guid.NewGuid();
        await Visit(first, 45, "ipados", beta: true);
        await Visit(first, 12);
        var web = await Visit(later, 30);
        var ios = await Visit(later, 5, "ios", beta: true);
        await Visit(Guid.NewGuid(), 4, "macos");
        await Visit(Guid.NewGuid(), 3, "ios");
        await Visit(Guid.NewGuid(), 2, "ios", beta: true, robot: true);

        Slice Only(string key, string value) => new(now.AddHours(-1), now, new Dictionary<string, string> { ["campaign"] = campaign, [key] = value });
        var testers = Only("tester", "yes");
        await Db(async db =>
        {
            Assert.Equal(2, (await Only("via", "testflight").Totals(db)).Visits);
            Assert.Equal(2, (await Only("via", "apple").Totals(db)).Visits);
            Assert.Equal(4, (await testers.Totals(db)).Visits);
            Assert.Equal(1, (await testers.Over(now.AddMinutes(-35), now.AddMinutes(-10)).Totals(db)).Visits);
            var acquired = Only("firstvia", "testflight").Over(now.AddMinutes(-20), now);
            Assert.Equal("browser", Assert.Single(await acquired.Choices(db, Dimension.ByKey["via"])).K);
            var track = Dimension.ByKey["track"];
            var via = Dimension.ByKey["via"];
            foreach (var (measure, expected) in new[] { ("people", 2), ("visits", 2), ("races", 4), ("finish", 2) })
            {
                var pivot = await testers.Pivot(db, track, via, measure);
                Assert.Equal(2, pivot.Count);
                var cell = Assert.Single(pivot, p => p.K == "davos" && p.K2 == "testflight");
                Assert.Equal((expected, 4d), (cell.Count, cell.A));
            }
            return true;
        });
        var admin = await app.Admin;
        var url = $"/admin/analytics?campaign={campaign}&tester=yes&via=testflight&device=phone";
        var csv = await admin.GetStringAsync(url + "&handler=export");
        Assert.Contains(ios.ToString(), csv);
        Assert.DoesNotContain(web.ToString(), csv);
        foreach (var (view, _) in BillionaireKart.Server.Pages.Admin.AnalyticsModel.Views)
        {
            var report = await admin.GetStringAsync(url + $"&view={view}&rows=firstvia&cols=track&measure=finish&compare=firstvia");
            if (view == "testflight") Assert.Contains("device=phone", report);
            else Assert.Contains("firstvia=browser", report);
        }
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

        var admin = await app.Admin;
        foreach (var (by, label) in new[] { ("app", "Android"), ("store", "Google Play"), ("browser", "The app"), ("installed", "The app"), ("device", "TV"), ("appversion", "1.0.0 (3100)") })
        {
            var html = await admin.GetStringAsync($"/admin/analytics?days=1&by={by}");
            Assert.Contains($">{label}<", html);
        }
        var narrowed = await admin.GetStringAsync("/admin/analytics?days=1&app=android&store=play&device=tv");
        Assert.Contains("Stop filtering by App from", narrowed);
        Assert.DoesNotContain("Nothing matches", narrowed);
        Assert.Contains(">1.0.0 (3100)<", await admin.GetStringAsync("/admin/analytics?days=1&view=devices&appversion=1.0.0%20(3100)"));   // the table of the apps, and the way in from it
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

        // the admin shows cities, and narrows to one
        var admin = await app.Admin;
        var arriving = WebUtility.HtmlDecode(await admin.GetStringAsync("/admin/analytics?days=1&view=arriving"));
        Assert.Contains("London, England", arriving);
        Assert.Contains("IP Geolocation by DB-IP", arriving);
        Assert.Contains("Regions of United Kingdom", WebUtility.HtmlDecode(await admin.GetStringAsync("/admin/analytics?days=1&view=arriving&country=GB")));
        var london = WebUtility.HtmlDecode(await admin.GetStringAsync("/admin/analytics?days=1&view=arriving&city=London%7CEngland%7CGB"));
        Assert.Contains("London, England", london);
        Assert.DoesNotContain("Linköping", london);
        foreach (var query in new[] { "?days=1&by=city", "?days=7&by=region&country=GB", "?days=1&city=London%7CEngland%7CGB&by=device", "?days=1&city=" })
            Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/admin/analytics" + query)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/admin/analytics/visit?id={one}")).StatusCode);
    }

    [Fact]
    public async Task A_person_is_followed_from_the_front_page_through_every_return_and_the_funnels_count_them()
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

        var admin = await app.Admin;
        async Task<string> Page(string query) { var res = await admin.GetAsync("/admin/analytics" + query); var html = WebUtility.HtmlDecode(await res.Content.ReadAsStringAsync()); Assert.True(res.IsSuccessStatusCode, query + "\n" + html); return html; }
        static string[] Figures(string html) => [.. System.Text.RegularExpressions.Regex.Matches(html, "class=\"step\"><span>([^<]+)</span>.*?class=\"figure\">([0-9,]+)<").Select(m => $"{m.Groups[1].Value} {m.Groups[2].Value}")];

        // within a visit: of two who saw the front page one pressed Play, raced, and finished
        Assert.Equal(["Saw the front page 2", "Pressed Play 1", "Started a race 1", "Finished a race 1", "Won a race 1", "Finished a race, again 1"],
            Figures(await Page($"?days=7&campaign={tag}&view=journeys&step=front&step=play&step=started&step=finished&step=won&step=finished")));
        // the same step twice needs it to happen twice
        Assert.Equal(["Arrived 4", "Finished a race 1", "Finished a race, again 0"], Figures(await Page($"?days=7&campaign={tag}&view=journeys&per=visit&step=arrived&step=finished&step=finished")));
        Assert.Equal("Arrived 3", Figures(await Page($"?days=7&campaign={tag}&view=journeys"))[0]);
        // over time: three people arrived, one raced, and she came back
        var overTime = await Page($"?days=7&campaign={tag}&view=journeys&step=arrived&step=started&step=returned&per=person&compare=device");
        Assert.Equal(["Arrived 3", "Started a race 1", "Came back another day 1"], Figures(overTime));
        Assert.Contains("2 stopped here", overTime);
        Assert.Contains("2 people who stopped after “Arrived”", await Page($"?days=7&campaign={tag}&view=people&step=arrived&step=started&per=person&stopped=0"));
        // The website step now includes the Play click before the main menu.
        Assert.Contains("Pressed Play", await Page($"?days=7&campaign={tag}&view=journeys&path=front"));
        Assert.Contains("The main menu", await Page($"?days=7&campaign={tag}&view=journeys&path=front&path=play"));
        // only Ann raced, though Cat opened the game too
        Assert.Contains("<div class=\"hero-figure\">1</div>", await Page($"?days=7&campaign={tag}"));
        var devices = await Page($"?days=7&campaign={tag}&view=devices");
        foreach (var shown in new[] { "Samsung Galaxy S25 Ultra", "Mobile data", "Telstra Pty Ltd", "It crashed", "Android 16" }) Assert.Contains(shown, devices);

        // Another profile test can leave the shared app's one-minute network snapshot older than these visits.
        app.Factory.Services.GetRequiredService<Networks>().Forget();
        // Ann's own page, by her browser and by her online player: how she came, both visits, her racing, her public name, and whom she brought
        foreach (var link in new[] { $"/person?id={ann}", $"/person?player={gamer.Id}" })
        {
            var html = await Page(link);
            Assert.DoesNotContain("{0} broke", html);
            var player = await Db(db => db.Players.AsNoTracking().SingleAsync(p => p.Id == gamer.Id));
            foreach (var shown in new[] { BillionaireKart.Server.Pages.Admin.Fmt.Handle(player.HandleTitle, player.HandleNumber), "newsletter", "First visit", "Pressed Play", "Finished 1st at Davos Circuit", "Quit Bliss Hills 40% of the way round", "RangeError", "Who came through them", "1 person directly" }) Assert.Contains(shown, html);
        }
        var catPage = await Page($"/person?id={cat}");
        Assert.Contains("Brought by", catPage);
        Assert.Contains("Switched to Wi-Fi", catPage);
        Assert.Contains("Front page only", await Page($"/person?id={bob}"));
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/admin/analytics/person?id={Guid.NewGuid()}")).StatusCode);
        // whatever is asked, it answers
        foreach (var query in new[] { "?view=people", "?view=people&order=wins&p=9", "?view=people&order=%27&stopped=99&step=arrived", "?view=journeys&step=nonsense&step=%27%3B--&per=person", "?days=365&view=journeys&step=returned&step=arrived&step=returned&compare=country",
            "?view=journeys&start=screen:main&path=screen:main&path=race", "?view=journeys&start=%27%20OR%201=1&path=%27", "?days=30&view=journeys&track=davos&compare=track", "?view=devices&model=Samsung%20Galaxy%20S25%20Ultra", "?days=1&by=provider&connection=wifi", "?by=os" }) await Page(query);
        Assert.Equal(HttpStatusCode.Redirect, (await app.Http().GetAsync($"/admin/analytics/person?id={ann}")).StatusCode);
    }

    [Fact]
    public async Task The_funnel_follows_thousands_of_people_in_one_pass()
    {
        await app.UseSettings();
        string campaign = "many" + Guid.NewGuid().ToString("N");
        const int people = 3000;
        // Everybody loads the game. Every second one races, every fourth finishes, and every eighth finishes again two days later.
        // One person came 200 times and never raced.
        await Db(db => db.Database.ExecuteSqlAsync($$"""
            WITH who AS (SELECT n, gen_random_uuid() AS id FROM generate_series(1, {{people}}) n),
                 v AS (INSERT INTO analytics_visits (id, visitor_id, person_id, started_at, last_seen_at, active_seconds, events, automated, standalone, opened, back, context, utm_campaign)
                       SELECT gen_random_uuid(), id, id, now() - interval '5 days' + k * interval '2 days' + n * interval '1 second', now() - interval '1 day', 60, 0, false, false, true, k > 0, '{}'::jsonb, {{campaign}}
                       FROM who CROSS JOIN generate_series(0, 1) k WHERE k = 0 OR n % 8 = 0
                       UNION ALL SELECT gen_random_uuid(), id, id, now() - interval '3 days' + k * interval '5 minutes', now() - interval '1 day', 60, 0, false, false, true, true, '{}'::jsonb, {{campaign}} FROM who CROSS JOIN generate_series(1, 199) k WHERE n = 1
                       RETURNING id, visitor_id, started_at, back)
            INSERT INTO analytics_events (visit_id, visitor_id, seq, at, name, props)
            SELECT v.id, v.visitor_id, e.seq, v.started_at + e.seq * interval '10 seconds', e.name, e.props::jsonb
            FROM v JOIN who ON who.id = v.visitor_id
            JOIN (VALUES (1, 'boot', '{}', 1), (2, 'screen', '{"name":"main"}', 1), (3, 'race_start', '{"race":1,"track":"davos"}', 2), (4, 'lap', '{"race":1}', 2), (5, 'race_end', '{"race":1,"outcome":"finished","rank":2}', 4)) AS e(seq, name, props, every)
              ON who.n % e.every = 0
            """));
        try
        {
            var now = DateTimeOffset.UtcNow;
            var slice = new Slice(now.AddDays(-7), now, new Dictionary<string, string> { ["campaign"] = campaign });
            // It took a tenth of a second when this was written, and minutes while each step looked through all visits for every person.
            var watch = System.Diagnostics.Stopwatch.StartNew();
            var all = await Db(db => slice.Funnel(db));
            Assert.InRange(watch.Elapsed.TotalSeconds, 0, 15);
            Assert.Equal(new Funnel(people, people, people, people / 2, people / 4, people / 8), all);
            async Task<IEnumerable<int>> Steps(string keys, bool byPerson) => (await Db(db => slice.FunnelSteps(db, [.. keys.Split(',').Select(k => Moment.ByKey[k])], byPerson))).OrderBy(r => r.K).Select(r => r.Count);
            Assert.Equal(new[] { people, people / 2, people / 4, people / 8, people / 8 }, await Steps("arrived,started,finished,returned,finished", true));
            const int visits = people + people / 8 + 199;
            Assert.Equal(new[] { visits, visits, people / 2 + people / 8, people / 4 + people / 8 }, await Steps("arrived,loaded,started,finished", false));   // each on its own, and none finished twice in one
            var steps = new[] { Moment.ByKey["arrived"], Moment.ByKey["started"], Moment.ByKey["finished"] };
            Assert.Equal(people / 4, (await Db(db => slice.People(db, "last", 0, 1, (steps, true, 1)))).Single().Total);   // who raced and never finished
        }
        finally { await Db(db => db.AnalyticsVisits.Where(v => v.UtmCampaign == campaign).ExecuteDeleteAsync()); }
    }

    [Fact]
    public async Task A_day_is_the_owners_own_from_midnight_to_midnight_also_when_the_clocks_change()
    {
        await app.UseSettings();
        static DateTimeOffset Utc(int month, int day, int hour, int minute = 0) => new(2026, month, day, hour, minute, 0, TimeSpan.Zero);
        // Los Angeles: summer time began on 8 March 2026 and ended on 1 November 2026
        var spring = OwnerTime.Steps(Utc(3, 7, 8), Utc(3, 10, 7), TimeSpan.FromDays(1));
        Assert.Equal([Utc(3, 7, 8), Utc(3, 8, 8), Utc(3, 9, 7)], spring);   // the 8th has 23 hours
        var autumn = OwnerTime.Steps(Utc(10, 31, 7), Utc(11, 3, 8), TimeSpan.FromDays(1));
        Assert.Equal([Utc(10, 31, 7), Utc(11, 1, 7), Utc(11, 2, 8)], autumn);   // the 1st has 25
        Assert.Equal([Utc(11, 1, 7, 30), Utc(11, 1, 8), Utc(11, 1, 9), Utc(11, 1, 10)], OwnerTime.Steps(Utc(11, 1, 7, 30), Utc(11, 1, 10, 5), TimeSpan.FromHours(1)));   // 1 AM comes twice
        Assert.Equal((Utc(11, 2, 8), Utc(10, 26, 7)), (OwnerTime.Midnight(Utc(11, 2, 20)), OwnerTime.Midnight(Utc(11, 2, 20), 7)));
        Assert.Equal(Utc(10, 26, 19), OwnerTime.Before(Utc(11, 2, 20), 7));   // noon a week earlier

        string campaign = "days" + Guid.NewGuid().ToString("N");
        Guid ann = Guid.NewGuid(), bob = Guid.NewGuid();
        // Ann: late on Halloween, a few minutes later on the next day, and at the very end of that long day. Bob: twice on
        // the 2nd, before and after midnight in UTC.
        var times = new (Guid Who, DateTimeOffset At)[] { (ann, Utc(11, 1, 6, 50)), (ann, Utc(11, 1, 7, 10)), (ann, Utc(11, 2, 7, 50)), (bob, Utc(11, 2, 23, 50)), (bob, Utc(11, 3, 0, 10)) };
        await Db(db =>
        {
            db.AnalyticsVisits.AddRange(times.Select((t, i) => new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = t.Who, PersonId = t.Who, StartedAt = t.At, LastSeenAt = t.At.AddMinutes(1), Opened = true, UtmCampaign = campaign, Back = i is not (0 or 3) }));
            return db.SaveChangesAsync();
        });
        try
        {
            var slice = new Slice(Utc(10, 31, 7), Utc(11, 3, 8), new Dictionary<string, string> { ["campaign"] = campaign });
            var days = await Db(db => slice.Series(db, TimeSpan.FromDays(1)));
            Assert.Equal([(Utc(10, 31, 7), 1), (Utc(11, 1, 7), 2), (Utc(11, 2, 8), 2)], days.Select(d => (d.At, d.Visits)));
            Assert.Equal([1d, 1d, 1d], (await Db(db => slice.Growth(db, TimeSpan.FromDays(1)))).Select(g => g.N));
            Assert.Equal([(Utc(11, 2, 8), 1), (Utc(10, 31, 7), 1)], (await Db(db => slice.Cohorts(db, TimeSpan.FromDays(1)))).Where(c => c.K == "1").Select(c => (c.T!.Value, c.Count)));
            Assert.Equal([(ann, 2), (bob, 1)], (await Db(db => slice.People(db, "days", 0, 10))).Select(p => (p.VisitorId, p.Days)));
            Assert.Equal([("1", 1), ("2", 1)], (await Db(db => slice.DaysPlayed(db))).Select(d => (d.K, d.Count)));

            // every date follows the one setting
            Assert.Equal("Nov 1", OwnerTime.Of(times[2].At).ToString("MMM d", System.Globalization.CultureInfo.InvariantCulture));
            await app.UseSettings(new() { ["AdminTimeZone"] = "Asia/Tokyo" });
            Assert.StartsWith("Nov 2", Fmt.Exact(times[2].At));
            Assert.Equal([2, 1, 2], (await Db(db => slice.Series(db, TimeSpan.FromDays(1)))).Select(d => d.Visits).Where(n => n > 0));
        }
        finally
        {
            await app.UseSettings();
            await Db(db => db.AnalyticsVisits.Where(v => v.UtmCampaign == campaign).ExecuteDeleteAsync());
        }
        var now = DateTimeOffset.UtcNow;
        Assert.Equal(("just now", "12 min ago"), (Fmt.When(now), Fmt.When(now.AddMinutes(-12.5))));
        Assert.StartsWith("yesterday, ", Fmt.When(OwnerTime.Midnight(now).AddHours(-2)));
        Assert.DoesNotContain("UTC", await (await app.Admin).GetStringAsync("/admin/analytics?view=returning&days=30"));
    }

    [Fact]
    public async Task A_figure_counts_what_it_says_and_no_more()
    {
        await app.UseSettings();
        using var http = app.Http();
        var now = DateTimeOffset.UtcNow;
        long sent = now.ToUnixTimeMilliseconds();
        string campaign = "count" + Guid.NewGuid().ToString("N")[..20], room = "BCDF";
        async Task Visit(int minutesAgo, object[] e, bool site = false, string? source = null, string? landing = null)
        {
            long began = sent - minutesAgo * 60_000L;
            var v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started = began, site, landing, utm_campaign = campaign, utm_source = source, device = "phone", build = "abcdef1" };
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v, sent, e }))).StatusCode);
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

        Slice Of(params (string, string)[] more) => new(now.AddHours(-1), DateTimeOffset.UtcNow.AddSeconds(1), more.Append(("campaign", campaign)).ToDictionary(x => x.Item1, x => x.Item2));
        var all = Of();
        var reddit = (await Db(db => all.Arrivals(db, Slice.Arrival.Source, Slice.Arrival.Channel, everyone: true))).Single(s => s.K == "Reddit");   // the tag says "reddit": the same place as a visit from there without one
        Assert.Equal((4, 1d, .25), (reddit.Count, reddit.H, reddit.C));   // who came, who opened the game, and the share of all of them that raced
        var online = await Db(db => all.OnlineTotals(db));
        Assert.Equal((2d, 4d), (online.D, online.E));   // races, and people
        Assert.Equal([("4", 2)], (await Db(db => all.HumansPerRace(db))).Select(h => (h.K, h.Count)));
        var hard = Assert.Single(await Db(db => all.Difficulty(db)));
        Assert.Equal((3, 1d, 2d), (hard.Count, hard.E, hard.F));   // started and over, won, quit
        Assert.Equal(1d / 3, hard.A!.Value, 4);
        var fun = await Db(db => all.FunTotals(db));
        Assert.Equal((9d, 0d), (fun.E, fun.H));   // the race going on now is neither over nor lost
        Assert.Equal([("0", 4), ("1", 2)], (await Db(db => all.LoadTimes(db))).Select(l => (l.K, l.Count)));   // a game still open loads nothing
        Assert.Equal(7, (await Db(db => all.Funnel(db))).Loaded);
        Assert.Equal((1, 1), await Db(async db => ((await all.Errors(db)).Sum(e => e.Times), (int)(await all.HealthTotals(db)).C!)));
        foreach (var (track, faults) in new[] { ("davos", 0), ("datacenter-dash", 1) })
        {
            var one = Of(("track", track));
            var health = await Db(db => one.HealthTotals(db));
            Assert.Equal((faults, faults), ((int)health.B!, (int)health.C!));
            Assert.Equal(faults, (await Db(db => one.Errors(db))).Sum(e => e.Times));
        }
        // a rise from nothing says so, and a page with nothing earlier on record promises no comparison
        Assert.Equal(("New", "up"), Fmt.Delta(14, 0));
        Assert.Null(Fmt.Delta(0, 0));
        var admin = await app.Admin;
        var arriving = await admin.GetStringAsync($"/admin/analytics?view=arriving&days=7&campaign={campaign}");
        Assert.DoesNotContain("beside the 7 days before", arriving);
        Assert.Contains("1 opened the game", arriving);
        // sorted by races, also where visits come first by themselves
        Assert.Contains("sort=races#breakdown", await admin.GetStringAsync($"/admin/analytics?days=7&campaign={campaign}&by=device"));
        // from a funnel's list, a button comes back to the same list
        var list = await admin.GetStringAsync($"/admin/analytics?view=people&days=7&campaign={campaign}&step=arrived&step=opened&step=started&per=person&stopped=1");
        Assert.Matches("step=arrived(,|%2C)opened(,|%2C)started", list);
        Assert.Contains("stopped after “Opened the game”", WebUtility.HtmlDecode(await admin.GetStringAsync($"/admin/analytics?view=people&days=7&campaign={campaign}&step=arrived%2Copened%2Cstarted&per=person&stopped=1")));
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
        string campaign = "tv" + Guid.NewGuid().ToString("N"), quiet = "none" + Guid.NewGuid().ToString("N");
        // one visit of a person of its own, half an hour ago: its events, each so many seconds after it began
        async Task<Guid> Visit(string os, (int At, string Name, object Details)[] events, bool live = false, string? of = null, bool site = false)
        {
            var id = Guid.NewGuid();
            long began = live ? sent - (events[^1].At + 5) * 1000L : sent - 1800_000;
            object v = site ? new { visitor = Guid.NewGuid(), visit = id, started = began, utm_campaign = of ?? campaign, site = true, browser = "chrome", device = "desktop" }
                : new { visitor = Guid.NewGuid(), visit = id, started = began, utm_campaign = of ?? campaign, tv = events.Any(e => e.Name == "tv_on") ? true : (bool?)null, browser = os == "" ? "safari" : "app", app = os, app_store = "appstore", device = "phone", platform = os == "ios" ? "ios" : "android" };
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
        // The app offered on a phone: the button after a race opens Get the App, whose own press counts there. Two places, one person.
        await Visit("", [(1, "app_offer", new { on = "results", kind = "testflight", to = "ios" }), (2, "app_offer_open", new { on = "results", kind = "testflight", to = "ios" }), (3, "app_offer", new { on = "sheet", kind = "testflight", to = "ios" }), (4, "app_offer_open", new { on = "sheet", kind = "testflight", to = "ios" }), (5, "app_offer_open", new { on = "sheet", kind = "homescreen", to = "ios" })]);
        await Visit("", [(1, "app_offer", new { on = "results", kind = "testflight", to = "ios" }), (2, "app_offer", new { on = "menu", kind = "testflight", to = "ios" })]);
        await Visit("", [(1, "app_offer", new { on = "results", kind = "download", to = "windows" })]);
        await Visit("ios", [(1, "race_start", Race(1, false))], of: quiet);

        var slice = new Slice(now.AddHours(-1), DateTimeOffset.UtcNow.AddSeconds(1), new Dictionary<string, string> { ["campaign"] = campaign });
        var all = await Db(db => slice.TvTotals(db));
        Assert.Equal((7, 5d, 5d), (all.Count, all.A, all.B));           // people, moves that worked, moves that failed
        Assert.Equal((3d, 2d, 3d, 1d, 0d), (all.D, all.E, all.F, all.G, all.H));   // raced in the apps, of those on a TV, races there, thrown off it, back on another day
        var steps = await Db(db => slice.TvFunnel(db));
        Assert.Equal((10, 7d, 2d, 2d, 1d), (steps.Count, steps.A, steps.B, steps.C, steps.D));   // a race takes a press, even where no tv_off told of one

        var signs = (await Db(db => slice.TvSigns(db))).ToDictionary(s => s.Key);
        Assert.Equal(["back", "guide", "help", "idle", "never", "tries"], signs.Keys.Where(k => k != "").Order());
        Assert.All(signs.Values.Where(s => s.Key != ""), s => Assert.Equal((1, 1), (s.Times, s.People)));
        Assert.Equal((3, 7, 4), (signs["guide"].Of, signs["back"].Of, signs[""].People));
        Assert.Equal(("main", "airplay"), (signs["idle"].Mostly, signs["never"].Mostly));

        var latest = await Db(db => slice.TvLatest(db));
        Assert.Equal(7, latest.Count);
        var first = latest.Single(s => s.VisitId == worked);
        Assert.Equal((300d, 2, "play_here", true), (first.Seconds, first.Races, first.Why, first.Ended));   // a race that began on the phone was there, too
        var unknown = latest.Single(s => s.VisitId == older);
        Assert.Equal((null, null, false, false, 1), (unknown.Link, unknown.Why, unknown.Ended, unknown.Live, unknown.Races));
        Assert.InRange(unknown.Seconds, 59, 61);   // from the arrival to the last sign of the visit
        Assert.True(latest.Single(s => s.VisitId == here).Live);
        var where = await Db(db => slice.TvWhere(db));
        var silent = where.Single(w => w.K == "link" && w.K2 == "");
        Assert.Equal((1, 1d, 1d, 1d), (silent.Count, silent.A, silent.B, silent.C));
        Assert.Equal((4d, 4d, 2d), where.Where(w => w.K == "app" && w.K2 == "ios").Select(w => (w.A!.Value, w.B!.Value, w.C!.Value)).Single());

        var troubles = await Db(db => slice.TvTroubles(db));
        Assert.Equal(["controller", "lost", "no_scene", "unknown"], troubles.Select(t => t.Why).Order());
        Assert.All(troubles.Where(t => t.Kind == "fail"), t => Assert.NotNull(t.ProblemId));
        Assert.Equal(3, troubles.Single(t => t.Why == "no_scene").Times);
        var cut = await Db(db => slice.By(db, Dimension.ByKey["ontv"]));
        Assert.Equal([("no", 1), ("yes", 3)], cut.Where(c => c.Races > 0).Select(c => (c.Value, c.Races)).Order());
        var site = await Db(db => slice.GuideChoices(db));
        Assert.Equal(("snap", 1, 1d), site.Where(g => g.K3 == "").Select(g => (g.K2, g.Count, g.B ?? 0)).Single());
        Assert.Equal([("linux", 2, 1d), ("tv", 1, 0d)], (await Db(db => slice.GuideReaders(db))).Select(g => (g.K, g.Count, g.A ?? 0)));   // who opened a guide, and who opened a choice in it
        var offers = await Db(db => slice.AppOffers(db));
        Assert.Equal([("", "", 3, 1d), ("menu", "ios", 1, 0d), ("results", "ios", 2, 1d), ("results", "windows", 1, 0d), ("sheet", "ios", 1, 1d)], offers.Select(o => (o.K, o.K2, o.Count, o.B ?? 0)).Order());
        Assert.Equal("Add to Home Screen, TestFlight", string.Join(", ", AnalyticsModel.PressedIn(offers.Single(o => o.K == "sheet")).Split(", ").Order()));

        // an hour in which nothing happened, and a page for each: with a TV, with none, and with nobody
        var nothing = slice.Over(now.AddHours(-3), now.AddHours(-2));
        Assert.Equal((0, 0d, 0d, null), await Db(async db => { var t = await nothing.TvTotals(db); return (t.Count, t.A, t.B, t.C); }));
        Assert.Empty(await Db(db => nothing.TvSigns(db)));
        Assert.Empty(await Db(db => nothing.TvLatest(db)));
        var admin = await app.Admin;
        var page = WebUtility.HtmlDecode(await admin.GetStringAsync($"/admin/analytics?view=tv&days=1&campaign={campaign}"));
        foreach (var text in new[] { "5 of 10 moves to a TV failed", "The game did not move: the phone offered no second screen in time", $"/admin/problem?id={troubles.Single(t => t.Why == "no_scene").ProblemId}", "Not recorded", "connection not reported", "On the TV now", "Left the guide without connecting", "3 people saw the app offered, and 1 pressed it (33%)", "1 (50%)" })
            Assert.Contains(text, page);
        foreach (var (text, address) in new[] { ("Opened the Linux download guide", "/admin/analytics/visit?id=" + linux), ("Download guide", $"/admin/analytics?view=arriving&days=1&campaign={campaign}"), ("TV guide", $"/admin/analytics?view=journeys&days=1&campaign={campaign}") })
            Assert.Contains(text, WebUtility.HtmlDecode(await admin.GetStringAsync(address)));
        Assert.Contains("No TV yet", await admin.GetStringAsync($"/admin/analytics?view=tv&days=1&campaign={quiet}"));
        foreach (var query in new[] { "view=tv&days=365&ontv=yes&device=phone", "view=tv&days=7&ontv=no&track=davos", "by=ontv&days=1", "rows=ontv&cols=app&measure=finish&days=7", "view=tv&days=1&campaign=nobody", $"view=network&days=7&ontv=yes&campaign={campaign}" })
            Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/admin/analytics?" + query)).StatusCode);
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
        string campaign = "tv" + Guid.NewGuid().ToString("N");
        // a visit: each event so many minutes before now
        async Task<Guid> Visit(Guid who, string os, (double Ago, string Name, object Details)[] events, string tz = "America/New_York", string? build = null, bool test = false)
        {
            var id = Guid.NewGuid();
            var v = new { visitor = who, visit = id, started = sent - (long)(events[0].Ago * 60_000), utm_campaign = campaign, tv = events.Any(e => e.Name is "tv_on" or "tv_off") ? true : (bool?)null, webdriver = test, tz,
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

        Slice Of(double from, double to, params (string, string)[] more) => new(now.AddMinutes(-from), now.AddMinutes(-to), more.Append(("campaign", campaign)).ToDictionary(x => x.Item1, x => x.Item2));
        async Task<(int, double?, double?, double?, double?, double?, double?, double?, double?)> Totals(Slice slice) { var t = await Db(db => slice.TvTotals(db)); return (t.Count, t.A, t.B, t.C is double c ? Math.Round(c) : null, t.D, t.E, t.F, t.G, t.H); }
        var hour = Of(60, 0);
        Assert.Equal((7, 7d, 2d, 120d, 4d, 3d, 4d, 3d, 0d), await Totals(hour));   // stays of 10, 20, 100, 120, 200, 600, and 600 seconds
        Assert.Equal((1, 3d, 0d, 100d, 1d, 1d, 2d, 1d, 0d), await Totals(Of(60, 0, ("country", "DE"))));
        Assert.Equal((1, 1d, 0d, 600d, 0d, 0d, 0d, 1d, 0d), await Totals(Of(60, 0, ("device", "tablet"))));
        Assert.Equal((3, 4d, 0d, 150d, 3d, 3d, 4d, 1d, 0d), await Totals(Of(60, 0, ("ontv", "yes"))));
        Assert.Equal(1d, (await Totals(Of(1440, 0))).Item9);   // one person was there on both days
        Assert.Equal((1, 1d, 0d, 300d, 0d, 0d, 0d, 0d, 0d), await Totals(Of(120, 60)));   // the hour before: five minutes of it, and no race yet
        var steps = await Db(db => hour.TvFunnel(db));
        Assert.Equal((8, 7d, 4d, 3d, 2d), (steps.Count, steps.A, steps.B, steps.C, steps.D));
        Assert.Equal(((double?)900, (double?)4), (steps.E, steps.F));

        var signs = (await Db(db => hour.TvSigns(db))).ToDictionary(s => s.Key, s => (s.Times, s.Of, s.People, s.Mostly));
        Assert.Equal(["", "back", "never", "tries"], signs.Keys.Order());
        Assert.Equal(((2, 7, 2, null), (1, 4, 1, "cast"), (1, 6, 1, null)), (signs["back"], signs["never"], signs["tries"]));
        var troubles = (await Db(db => hour.TvTroubles(db))).ToDictionary(t => t.Why);
        Assert.Equal(["closed", "controller", "lost", "no_scene"], troubles.Keys.Order());
        Assert.Equal("The system took the game off the TV", AnalyticsModel.TroubleName(troubles["closed"]));
        Assert.Equal(("off", 1, two), (troubles["lost"].Kind, troubles["lost"].Times, Assert.Single(troubles["lost"].Visits)));
        Assert.Equal(("off", 1), (troubles["controller"].Kind, troubles["controller"].Times));
        Assert.Equal("The iPad’s controller stopped working while the game was on the TV", await Db(db => db.Problems.Where(p => p.Id == troubles["controller"].ProblemId).Select(p => p.Title).SingleAsync()));

        var latest = await Db(db => hour.TvLatest(db));
        Assert.Equal(7, latest.Count);
        Assert.Equal([("airplay", 1, "lost", true), ("cable", 0, "lost", false)], latest.Where(s => s.VisitId == two).Select(s => (s.Link, s.Races, s.Why, s.Racing)));
        Assert.Equal((null, 1, "play_here"), latest.Where(s => s.VisitId == older).Select(s => (s.Link, s.Races, s.Why)).Single());
        Assert.Equal((1, false, false), latest.Where(s => s.VisitId == silent).Select(s => (s.Races, s.Ended, s.Live)).Single());
        var ends = await Db(db => hour.TvEndings(db));
        Assert.Equal([("closed", 1), ("controller", 1), ("lost", 2), ("none", 1), ("play_here", 2)], ends.Where(e => e.K == "end").Select(e => (e.K2, e.Count)).Order());
        Assert.Equal(("handset", 7), ends.Where(e => e.K == "with").Select(e => (e.K2, e.Count)).Single());
        var where = (await Db(db => hour.TvWhere(db))).ToDictionary(w => (w.K, w.K2, w.K3), w => (w.Count, w.A, w.B, w.C));
        Assert.Equal(((3, 4d, 2d, 3d), (2, 2d, 0d, 0d), (3, 3d, 2d, 1d), (2, 1d, 0d, 2d)), (where[("app", "ios", "")], where[("link", "cable", "")], where[("link", "airplay", "")], where[("link", "", "")]));
        Assert.Equal(((1, 1d, 0d, 0d), (1, 2d, 0d, 1d)), (where[("size", "4K", "")], where[("version", "1.0.0 (3100)", "ios")]));
        Assert.Equal(await Totals(hour).ContinueWith(t => (t.Result.Item2, t.Result.Item3, t.Result.Item7)), (where.Where(w => w.Key.K == "app").Sum(w => w.Value.A), where.Where(w => w.Key.K == "app").Sum(w => w.Value.B), where.Where(w => w.Key.K == "app").Sum(w => w.Value.C)));

        var admin = await app.Admin;
        var visit = WebUtility.HtmlDecode(await admin.GetStringAsync("/admin/analytics/visit?id=" + two));
        foreach (var text in new[] { "What happened", "The TV was disconnected in the middle of a race", "3840 × 2160" }) Assert.Contains(text, visit);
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
