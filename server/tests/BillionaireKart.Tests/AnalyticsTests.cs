using System.Net;
using System.Text;
using System.Text.Json;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Web;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

[Collection("app")]
public sealed class AnalyticsTests(TestApp app)
{
    const string Chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

    static HttpRequestMessage Batch(object body, string userAgent = Chrome, string? cookie = null)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = new StringContent(body as string ?? JsonSerializer.Serialize(body), Encoding.UTF8, "text/plain") };
        req.Headers.Add("Origin", TestApp.Origin);
        req.Headers.TryAddWithoutValidation("User-Agent", userAgent);
        if (cookie != null) req.Headers.Add("Cookie", cookie);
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
            v = new { visitor, visit, started = sent - 120_000, landing = "room", device = "phone", platform = "ios", browser = "safari", standalone = true, lang = "en-US", @ref = "https://news.example.com/story?id=1", utm_source = "newsletter", screen = new[] { 390, 844 } },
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
        Assert.Contains("844", stored.Context);
        Assert.InRange((DateTimeOffset.UtcNow - stored.StartedAt).TotalSeconds, 115, 140);

        var events = await Db(db => db.AnalyticsEvents.AsNoTracking().Where(e => e.VisitId == visit).OrderBy(e => e.Seq).ToListAsync());
        Assert.Equal(["screen", "race_start", "race_end", "race_start", "share", "race_end"], events.Select(e => e.Name));
        Assert.InRange((DateTimeOffset.UtcNow - events[1].At).TotalSeconds, 85, 110);
        Assert.Contains("davos", events[1].Props);

        // another browser cannot add to this visit
        var other = new { v = new { visitor = Guid.NewGuid(), visit }, sent, live = true, e = new[] { new { n = "screen", t = sent, s = 50, p = new { name = "forged" } } } };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(other))).StatusCode);
        Assert.Equal(6, await Db(db => db.AnalyticsEvents.CountAsync(e => e.VisitId == visit)));

        // a test browser's visit is stored, marked, and left out of the figures
        var robot = new { v = new { visitor = Guid.NewGuid(), visit = Guid.NewGuid(), started = sent, webdriver = true }, sent, live = true, e = new[] { new { n = "race_start", t = sent, s = 1, p = new { track = "robot-only" } } } };
        Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(Batch(robot))).StatusCode);
        Assert.True(await Db(db => db.AnalyticsVisits.AnyAsync(v => v.Automated)));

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
        })
        {
            var sliced = await admin.GetAsync("/admin/analytics" + query);
            Assert.True(sliced.IsSuccessStatusCode, query + "\n" + await sliced.Content.ReadAsStringAsync());
        }
        var phones = await admin.GetStringAsync("/admin/analytics?days=1&track=davos&device=phone");
        Assert.Contains("Where races were given up", phones);
        Assert.Contains("Stop filtering by Device", phones);
        Assert.Contains("Nothing matches", await admin.GetStringAsync("/admin/analytics?days=1&device=tablet"));
        // one row per race: the first finished in first place; the odd one has a start and nothing usable after it
        var race = await Db(db => db.Database.SqlQuery<string>($"SELECT track || ' ' || outcome || ' ' || place::text || ' ' || racer || ' ' || controls AS \"Value\" FROM analytics_races WHERE visit_id = {visit} AND track = 'davos'").SingleAsync());
        Assert.Equal("davos finished 1 elon touch", race);
        Assert.Equal(2, await Db(db => db.Database.SqlQuery<int>($"SELECT count(*)::int AS \"Value\" FROM analytics_races WHERE visit_id = {visit}").SingleAsync()));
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
