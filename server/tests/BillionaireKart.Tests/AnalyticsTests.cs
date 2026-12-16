using System.Net;
using System.Text;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Web;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

[Collection("app")]
public sealed class AnalyticsTests(TestApp app)
{
    const string Chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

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
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(batch, cookie: gamer.Cookie))).StatusCode);
        // the same batch again (the game could not tell that the first one arrived), with one more event
        var again = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(JsonSerializer.Serialize(batch))!;
        var more = again["e"].EnumerateArray().Select(x => (object)x).Append(new { n = "share", t = sent, s = 6, p = new { how = "copied" } }).ToArray();
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(new { v = again["v"], sent, active = 120, live = true, e = more }, cookie: gamer.Cookie))).StatusCode);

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
                new { n = "error", t = sent - 9_000, s = 13, p = new { message = "Something {0} went wrong", where = "hud.js:1:1" } },
                new { n = "install_open", t = sent - 8_000, s = 14, p = new { kind = "ios" } },
                new { n = "away", t = sent - 7_000, s = 15, p = new { screen = "results" } },
            },
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(later, cookie: gamer.Cookie))).StatusCode);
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
        var admin = await AdminTests.SignedIn(app);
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
        Assert.Contains("Something {0} went wrong", await admin.GetStringAsync("/admin/analytics?days=1&view=health"));
        var phones = await admin.GetStringAsync("/admin/analytics?days=1&track=davos&device=phone");
        Assert.Contains("Where races were given up", phones);
        Assert.Contains("Stop filtering by Device", phones);
        Assert.Contains("Nothing matches", await admin.GetStringAsync("/admin/analytics?days=1&device=tablet"));
        // one row per race: the first finished in first place; the odd one has a start and nothing usable after it
        var race = await Db(db => db.Database.SqlQuery<string>($"SELECT track || ' ' || outcome || ' ' || place::text || ' ' || racer || ' ' || controls AS \"Value\" FROM analytics_races WHERE visit_id = {visit} AND track = 'davos'").SingleAsync());
        Assert.Equal("davos finished 1 elon touch", race);
        Assert.Equal(2, await Db(db => db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM analytics_races WHERE visit_id = {visit}").SingleAsync()));
        // the second visit's online race: how close it was, who was in it, and one row for the person however often they come
        Assert.Equal("0.4 BCDF 2 24", await Db(db => db.Database.SqlQuery<string>($"SELECT concat_ws(' ', gap, room, humans, fps) AS \"Value\" FROM analytics_races WHERE visit_id = {second} AND online = 'yes'").SingleAsync()));
        Assert.Equal("2 f invite SE", await Db(db => db.Database.SqlQuery<string>($"SELECT concat_ws(' ', visits, known_before, channel, country) AS \"Value\" FROM analytics_people WHERE visitor_id = {visitor}").SingleAsync()));
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync($"/admin/analytics/visit?id={visit}")).StatusCode);
        var csv = await admin.GetStringAsync("/admin/analytics?handler=export&days=1");
        Assert.Contains("race_start", csv);
        Assert.Contains(visit.ToString(), csv);
        Assert.Equal(HttpStatusCode.Redirect, (await app.Http().GetAsync("/admin/analytics")).StatusCode);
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
            v = new { visitor, visit, started = sent - 60_000, landing = "home", device = "tv", platform = "android", browser = "app", standalone = true, app = "android", app_form = "tv", app_store = "play", app_version = "1.0.0", bundled = false },
            sent, active = 50, live = true,
            e = new object[] { new { n = "screen", t = sent - 50_000, s = 1, p = new { name = "main" } } },
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(batch, AndroidTv))).StatusCode);
        var stored = await Db(db => db.AnalyticsVisits.AsNoTracking().SingleAsync(v => v.Id == visit));
        Assert.False(stored.Automated);
        Assert.Equal("app", stored.Browser);

        var admin = await AdminTests.SignedIn(app);
        foreach (var (by, label) in new[] { ("app", "Android"), ("store", "Google Play"), ("browser", "The app"), ("installed", "The app"), ("device", "TV") })
        {
            var html = await admin.GetStringAsync($"/admin/analytics?days=1&by={by}");
            Assert.Contains($">{label}<", html);
        }
        var narrowed = await admin.GetStringAsync("/admin/analytics?days=1&app=android&store=play&device=tv");
        Assert.Contains("Stop filtering by App from", narrowed);
        Assert.DoesNotContain("Nothing matches", narrowed);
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
        Assert.Equal("London", await Db(db => db.Database.SqlQuery<string>($"SELECT city AS \"Value\" FROM analytics_people WHERE visitor_id = {visitor}").SingleAsync()));
        // no address is kept anywhere in the row
        Assert.False(await Db(db => db.Database.SqlQuery<bool>($"SELECT bool_or(x::text LIKE '%81.2.69.142%' OR x::text LIKE '%89.160.20.112%') AS \"Value\" FROM analytics_visits x").SingleAsync()));

        // the admin shows cities, and narrows to one
        var admin = await AdminTests.SignedIn(app);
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
