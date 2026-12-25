using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using BillionaireKart.Server.Problems;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace BillionaireKart.Tests;

[Collection("app")]
public sealed class ProblemTests(TestApp app)
{
    [Fact]
    public async Task Reports_follow_their_visit_and_only_a_later_release_reopens_a_fix()
    {
        await app.UseSettings();
        using var scope = app.Factory.Services.CreateScope();
        var book = scope.ServiceProvider.GetRequiredService<ProblemBook>();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var http = app.Http();
        http.DefaultRequestHeaders.Add("User-Agent", "Test device");
        var owner = Guid.NewGuid();
        async Task Visit(Guid visit, string sha, bool test = false)
        {
            var batch = new
            {
                v = new { visit, visitor = owner, app = "ios", edition = "store", build = sha, hw = new { emulator = test } },
                e = new[] { new { s = 1_000_000, n = "crash", p = new { sure = "certain", doing = "building", online = true, track = "datacenter-dash", steps = new object[] { new object[] { -0.2, "build", new { at = "karts" } } } } } },
            };
            Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/tally", batch)).StatusCode);
        }

        Assert.Equal(HttpStatusCode.Redirect, (await http.GetAsync("/admin/problems")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/ops/problems")).StatusCode);
        var first = Guid.NewGuid();
        await Visit(first, "111aaaa");
        await Visit(first, "111aaaa");
        var problem = await db.ProblemReports.Where(r => r.VisitId == first).Select(r => r.ProblemId).SingleAsync();
        var span = new ProblemSpan(7); async Task<Trouble> Now() => (await app.Book()).Problems.Single(p => p.Id == problem);
        var found = await Now(); var told = Assert.Single(found.Reports); Assert.Equal(("iPhone app", "datacenter-dash", (Guid?)first), (told.On, told.Track, told.V?.Id));
        var report = (await Steps.LoadAsync(db, found, told)).Report!; Assert.True(report.Online);
        Assert.Contains("karts", Assert.Single(Trail.Read(report.Props)).Text);
        await book.MarkAsync(problem, ProblemStatus.Fixed, null);
        await Visit(Guid.NewGuid(), "111aaaa");
        Assert.Equal(ProblemStatus.Fixed, (await Now()).Status);
        await Visit(Guid.NewGuid(), "222bbbb");
        var overview = await book.OverviewAsync(span);
        var row = Assert.Single(overview.Problems, p => p.Id == problem);
        Assert.NotNull(row.ReopenedAt);
        Assert.Equal((1, 3), (row.People, row.Times));
        Assert.True(overview.State == ProblemState.Crashing || overview.Why.Any(s => s.EndsWith("problem " + problem)));   // other tests' crashes can make it one of several
        await Visit(Guid.NewGuid(), "333cccc", test: true);
        // tests are in no figure, and the person's testing takes all of their reports along
        Assert.DoesNotContain((await app.Book()).Problems, p => p.Id == problem); Assert.DoesNotContain((await book.OverviewAsync(span)).Problems, p => p.Id == problem);
        Assert.Equal(4, Assert.Single((await book.OverviewAsync(new(7, true))).Problems, p => p.Id == problem).Times); Assert.Contains("Datacenter Dash", await (await app.Admin).Read($"/admin/problems/tests/p{problem}"));
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/player/delete", new { visitor = owner })).StatusCode);
        Assert.False(await db.ProblemReports.AnyAsync(r => r.ProblemId == problem));
    }

    [Fact]
    public async Task One_crash_is_a_new_problem_and_only_several_by_several_people_are_the_game_crashing()
    {
        await app.UseSettings();
        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var book = scope.ServiceProvider.GetRequiredService<ProblemBook>();
        // the shared database with nothing in it but this test's visits: none of this is ever committed
        await using var alone = await db.Database.BeginTransactionAsync();
        async Task<(ProblemState State, string[] Why, int Judged)> After(params (int Visits, double DaysAgo, int Crashed, int People)[] lots)
        {
            await db.AnalyticsVisits.ExecuteDeleteAsync();
            await db.Problems.ExecuteDeleteAsync();
            var problem = new Problem { Signature = "alarm", Kind = ProblemKind.Crash, Title = "The game crashed", CreatedAt = DateTimeOffset.UtcNow };
            db.Problems.Add(problem);
            await db.SaveChangesAsync();
            foreach (var lot in lots)
            {
                var at = DateTimeOffset.UtcNow.AddDays(-lot.DaysAgo);
                var who = Enumerable.Range(0, lot.People).Select(_ => Guid.NewGuid()).ToArray();
                for (int i = 0; i < lot.Visits; i++)
                {
                    var person = i < lot.Crashed ? who[i % lot.People] : Guid.NewGuid();
                    var visit = new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = person, PersonId = person, StartedAt = at, LastSeenAt = at, Opened = true };
                    db.AnalyticsVisits.Add(visit);
                    if (i < lot.Crashed) db.ProblemReports.Add(new ProblemReport { ProblemId = problem.Id, VisitId = visit.Id, Seq = 1, At = at, ReceivedAt = at, Sure = "certain" });
                }
            }
            await db.SaveChangesAsync();
            var (state, why, judged) = await book.StateAsync();
            db.ChangeTracker.Clear();
            return (state, [.. why.Select(w => w.ToString())], judged);
        }

        var one = await After((20, 0.5, 1, 1));
        Assert.Equal((ProblemState.New, 1), (one.State, one.Judged));
        Assert.Matches(@"^New: The game crashed, 1 person, problem \d+$", Assert.Single(one.Why));   // said once, with no empty brackets where a place is not known
        Assert.Equal(ProblemState.New, (await After((40, 0.5, 3, 1))).State);   // one person's three
        var many = await After((40, 0.5, 3, 2));
        Assert.Equal(ProblemState.Crashing, many.State);
        Assert.StartsWith("3 of 40 visits in the last 24 hours crashed, for 2 people.", Assert.Single(many.Why));   // and no second alarm for the same crashes
        Assert.Equal(ProblemState.New, (await After((600, 0.5, 5, 5))).State);   // within the limit
        // a day with too few visits is judged by its week, and a week with too few not at all
        var quiet = await After((5, 0.5, 0, 0), (30, 3, 3, 2));
        Assert.Equal((ProblemState.Crashing, 7), (quiet.State, quiet.Judged));
        Assert.Contains("in the last 7 days", Assert.Single(quiet.Why));
        Assert.Equal(ProblemState.Ok, (await After((10, 3, 3, 2))).State);
        try
        {
            await app.UseSettings(new() { ["ProblemMinHitVisits"] = "1", ["ProblemMinHitPeople"] = "1" });
            Assert.Equal(ProblemState.Crashing, (await After((20, 0.5, 1, 1))).State);
        }
        finally { await app.UseSettings(); }
    }

    [Fact]
    public async Task A_recovery_only_belongs_to_the_previous_loss_of_the_same_kind()
    {
        await app.UseSettings();
        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var book = scope.ServiceProvider.GetRequiredService<ProblemBook>();
        var http = app.Http();
        http.DefaultRequestHeaders.Add("User-Agent", "Test device");
        var visit = Guid.NewGuid();
        var batch = new
        {
            v = new { visit, visitor = Guid.NewGuid(), build = "aa12345" },
            e = new object[]
            {
                new { s = 1, n = "online_lost", p = new { racing = true, code_no = 1006 } },
                new { s = 2, n = "gl_lost", p = new { racing = true } },
                new { s = 3, n = "online_lost", p = new { racing = true, code_no = 1001 } },
                new { s = 4, n = "gl_back", p = new { ms = 200 } },
                new { s = 5, n = "online_back", p = new { after = 0.402 } },
            }
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/tally", batch)).StatusCode);
        async Task<ReportRow[]> Reports(int seq)
        {
            var id = await db.ProblemReports.Where(r => r.VisitId == visit && r.Seq == seq).Select(r => r.ProblemId).SingleAsync(); var problem = (await app.Book()).Problems.Single(p => p.Id == id); var all = new List<ReportRow>();
            foreach (var r in problem.Reports.Where(r => r.V?.Id == visit).OrderBy(r => r.Id)) all.Add((await Steps.LoadAsync(db, problem, r)).Report!); return [.. all];
        }
        var lost = await Reports(1);
        Assert.Equal(2, lost.Length);
        Assert.All(lost, r => Assert.False(r.CameBack));
        Assert.Null(lost[0].ReconnectedAfter);
        Assert.Contains(("Connected again", "0.402 s later"), Trail.Facts(lost[1]));
        var picture = Assert.Single(await Reports(2));
        Assert.True(picture.CameBack);
        Assert.Null(picture.ReconnectedAfter);
    }

    [Fact]
    public async Task A_front_page_or_controller_interruption_is_distinct_from_starting_the_game()
    {
        await app.UseSettings();
        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var http = app.Http();
        var visit = Guid.NewGuid();
        object Event(int s, string n, string page, string next = "away") => new
        {
            s, n, p = new { doing = "starting", steps = new object[] { new object[] { -16, "page", new { name = page } }, new object[] { -1, next } } }
        };
        var batch = new
        {
            v = new { visit, visitor = Guid.NewGuid(), build = "aa12345", site = true },
            e = new object[] { Event(1, "crash", "front"), Event(2, "freeze", "front"), Event(3, "vanished", "pad"),
                        Event(4, "crash", "front", "boot"), Event(5, "crash", "other"),
                        new { s = 6, n = "boot_fail", p = new { reason = "webgl" } },
                        new { s = 7, n = "boot_fail", p = new { reason = "script" } } }
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/tally", batch)).StatusCode);
        var titles = await (from r in db.ProblemReports join p in db.Problems on r.ProblemId equals p.Id
                            where r.VisitId == visit orderby r.Seq select p.Title).ToListAsync();
        Assert.Equal(7, titles.Count);
        Assert.StartsWith("The front page", titles[0]);
        Assert.StartsWith("The front page", titles[1]);
        Assert.StartsWith("The phone controller", titles[2]);
        Assert.Contains("while it was starting", titles[3]);
        Assert.Equal(titles[3], titles[4]);
        Assert.NotEqual(titles[5], titles[6]);
        Assert.Contains("webgl", (await db.ProblemReports.SingleAsync(r => r.VisitId == visit && r.Seq == 6)).Props);
    }

    [Fact]
    public async Task Lost_files_are_one_problem_and_a_failed_start_names_its_file()
    {
        await app.UseSettings();
        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var visit = Guid.NewGuid();
        object[] front = [new object[] { -16, "page", new { name = "front" } }, new object[] { -1, "away" }];
        var batch = new
        {
            v = new { visit, visitor = Guid.NewGuid(), build = "aa12345", site = true },
            e = new object[] { new { s = 1, n = "load_fail", p = new { tag = "link", src = "/src/audio/audio.js", online = true } }, new { s = 2, n = "load_fail", p = new { tag = "img", src = "/assets/tracks/davos.webp", online = true } },
                        new { s = 3, n = "vanished", p = new { doing = "starting", steps = front } }, new { s = 4, n = "boot_fail", p = new { reason = "module", src = "src/render/paint-queue.js" } }, new { s = 5, n = "boot_fail", p = new { reason = "module" } } }
        };
        Assert.Equal(HttpStatusCode.NoContent, (await app.Http().PostAsJsonAsync("/api/tally", batch)).StatusCode);
        var got = await (from r in db.ProblemReports join p in db.Problems on r.ProblemId equals p.Id where r.VisitId == visit orderby r.Seq select new { r.Seq, r.ProblemId, r.Message, p.Title, p.Signature }).ToListAsync();
        Assert.Equal([1, 2, 4, 5], got.Select(r => r.Seq!.Value));   // a closed tab of the website is no problem
        Assert.Equal(got[0].ProblemId, got[1].ProblemId); Assert.Equal(("Files did not load", "edd0da6f5922ddddb2e35e2474441295"), (got[0].Title, got[0].Signature));   // the migration OneProblemForFiles says the same
        Assert.EndsWith("davos.webp", got[1].Message);
        Assert.Equal(got[2].ProblemId, got[3].ProblemId); Assert.Equal("src/render/paint-queue.js did not come", got[2].Message); Assert.Null(got[3].Message);
    }

    [Fact]
    public async Task A_fallback_and_a_full_trail_are_one_report_from_the_original_build()
    {
        await app.UseSettings();
        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var http = app.Http();
        http.DefaultRequestHeaders.Add("User-Agent", "Test device");
        string id = Guid.NewGuid().ToString();
        var fallback = new
        {
            app = new { os = "macos", build = "aaaa111", version = "1.0" },
            list = new[] { new { id, n = "crash", p = new { by = "web_process", doing = "starting", sure = "certain" } } }
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/problem", fallback)).StatusCode);
        var visit = Guid.NewGuid();
        var batch = new
        {
            v = new { visit, visitor = Guid.NewGuid(), app = "macos", build = "bbbb222" },
            e = new object[]
            {
                new { s = 1, n = "crash", p = new { uid = id, by = "web_process", doing = "building", online = true, track = "datacenter-dash", sure = "certain", build = "aaaa111", app = new { room = "BCDF" } } },
                new { s = 2, n = "error", p = new { where = "src/ui/game.js?room=BCDF", message = "Failed at https://example.com/BCDF", stack = "bkapp://game/src/ui/game.js:4:5\nat /Users/BCDF/file.js:6:3", steps = new object[] { new object[] { -1, "race" } } } },
            }
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/tally", batch)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/problem", fallback)).StatusCode);
        var crash = await db.ProblemReports.SingleAsync(x => x.Uid == id);
        Assert.Equal(visit, crash.VisitId);
        Assert.True(crash.InRace && crash.Online);
        Assert.Equal("aaaa111", crash.Build);
        Assert.DoesNotContain("BCDF", crash.Props);
        var error = await db.ProblemReports.SingleAsync(x => x.VisitId == visit && x.Seq == 2);
        Assert.DoesNotContain("BCDF", error.Props);
        Assert.Contains("src/ui/game.js:4", error.Stack);
        foreach (var e in await db.AnalyticsEvents.Where(x => x.VisitId == visit).ToListAsync())
        {
            Assert.DoesNotContain("BCDF", e.Props);
            Assert.DoesNotContain("steps", e.Props);
            Assert.DoesNotContain("stack", e.Props);
        }
    }

    [Fact]
    public async Task A_silent_page_and_its_recovery_keep_one_bounded_history_only_in_diagnostics()
    {
        await app.UseSettings();
        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var http = app.Http();
        var visit = Guid.NewGuid();
        string id = Guid.NewGuid().ToString();
        var samples = Enumerable.Range(0, 8).Select(i => new { ago = 7000 - i * 1000, span = 1000, frames = i, scene = "demo",
            menu = i == 7 ? 6200 : 0, main_ms = 3, gap = i == 7 ? 6300 : 16, draw = -1, thermal = "private", quality = "private",
            lowPower = false, textures = 100_000_001, name = "private", room = "private" }).ToArray();
        var fallback = new { app = new { os = "ios", build = "aaaa111" },
            list = new[] { new { id, n = "freeze", p = new { signal = "silent", ms = 10000, samples } } } };
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/problem", fallback)).StatusCode);
        var initial = await db.ProblemReports.AsNoTracking().SingleAsync(x => x.Uid == id);
        Assert.Equal(6, Trail.Frames(initial.Props).Count);
        var batch = new
        {
            v = new { visit, visitor = Guid.NewGuid(), app = "ios", build = "aaaa111" },
            e = new object[] {
                new { n = "freeze", s = 1, p = new { uid = id, signal = "page", ms = 11000, device_ms = 1800000000000L, samples } },
                new { n = "crash", s = 2, p = new { by = "web_process", sure = "certain", app = new { app_build = "2409", samples } } },
            }
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/tally", batch)).StatusCode);
        var updated = await db.ProblemReports.AsNoTracking().SingleAsync(x => x.Uid == id);
        Assert.Equal(visit, updated.VisitId);
        using var doc = JsonDocument.Parse(updated.Props);
        Assert.Equal("page", doc.RootElement.GetProperty("signal").GetString());
        Assert.Equal(1800000000000L, doc.RootElement.GetProperty("device_ms").GetInt64());
        var reports = await db.ProblemReports.Where(x => x.VisitId == visit).Select(x => x.Props).ToListAsync();
        Assert.Equal(2, reports.Count);
        foreach (var props in reports)
        {
            var rows = Trail.Frames(props);
            Assert.Equal(6, rows.Count);
            Assert.Equal(5, rows[0].Before);
            Assert.Contains("6200 ms opening a menu", rows[^1].More);
            foreach (var invalid in new[] { "private", "draw", "textures" }) Assert.DoesNotContain(invalid, props);
        }
        foreach (var props in await db.AnalyticsEvents.Where(x => x.VisitId == visit).Select(x => x.Props).ToListAsync())
            Assert.DoesNotContain("samples", props);
        Assert.Equal("{}", ReportData.Clean("freeze", """{"samples":[null,{},{"span":1,"ago":-1}],"signal":"private","device_ms":1e90}"""));
        Assert.Equal("{}", ReportData.Clean("error", """{"samples":[{"span":1,"ago":0}]}"""));
        var beforeExit = Assert.Single(Trail.Read(ReportData.Clean("crash", """{"steps":[[-9,"freeze",{"track":"mars-colony","ms":11811}]]}""")));
        Assert.Equal("Mars Colony, 11811 ms delay", beforeExit.More);
        Assert.Equal("""{"kind":"app_hang"}""", ReportData.Clean("app_problem", """{"kind":"app_hang","app_image":"private","until":-1}"""));
    }

    [Fact]
    public async Task A_reload_records_the_previous_page_age_separately_from_loading_or_a_hang()
    {
        await app.UseSettings();
        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var http = app.Http();
        var visit = Guid.NewGuid();
        var reload = new { kind = "reloaded", ms = 759885 };
        var batch = new
        {
            v = new { visit, visitor = Guid.NewGuid(), app = "ios", build = "ff23100" },
            e = new object[]
            {
                new { s = 1, n = "app_problem", p = reload },
                new { s = 2, n = "boot", p = new { ms = 1605 } },
                new { s = 3, n = "app_problem", p = new { kind = "start_failed", ms = 30000 } },
                new { s = 4, n = "app_problem", p = new { kind = "app_hang", ms = 1018 } },
                new { s = 5, n = "freeze", p = new { ms = 12000, steps = new object[] { new object[] { -1, "app_problem", reload } } } },
                new { s = 6, n = "app_problem", p = new { kind = "reloaded", reason = "webgl" } },
            }
        };
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/tally", batch)).StatusCode);
        var events = await db.AnalyticsEvents.Where(x => x.VisitId == visit).OrderBy(x => x.Seq).ToListAsync();
        var story = Story.Tell(events, events[0].At);
        Assert.Contains("page_age_ms", events[0].Props);
        Assert.DoesNotContain("page_age_ms", events[3].Props);
        Assert.Contains("13 min", story[0].Detail);
        Assert.Contains("1.6 seconds", story[1].Text);
        Assert.Null(story[2].Detail);
        Assert.Equal(("The app reloaded the game", "The app started again to get its picture back"), (story[0].Text, story[2].Text));
        var reports = await db.ProblemReports.Where(x => x.VisitId == visit).OrderBy(x => x.Seq).ToListAsync();
        Assert.Equal(3, reports.Count);
        Assert.Contains(("Startup attempt lasted", "30000 ms"), Trail.Facts(new ReportRow { Props = reports[0].Props }));
        Assert.Contains(("Stood still for", "1018 ms"), Trail.Facts(new ReportRow { Props = reports[1].Props }));
        Assert.Contains(("Stood still for", "12000 ms"), Trail.Facts(new ReportRow { Props = reports[2].Props }));
        Assert.Equal(story[0].Detail, Assert.Single(Trail.Read(reports[2].Props)).More);
    }

    [Fact]
    public async Task A_move_to_a_TV_that_failed_is_a_problem_by_reason_and_app_and_no_crash_and_never_names_the_TV()
    {
        await app.UseSettings();
        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var book = scope.ServiceProvider.GetRequiredService<ProblemBook>();
        var http = app.Http();
        http.DefaultRequestHeaders.Add("User-Agent", "Test device");
        var build = Guid.NewGuid().ToString("N");
        object[] way = [new object[] { 6120, "found" }, new object[] { 6010, "opening" }, new object[] { 0, "timeout" }];
        object[] trail = [new object[] { -9.8, "screen", new { name = "tv" } }, new object[] { -6.2, "tv_found", new { link = "airplay", name = "Private Room TV" } }];
        async Task<List<(Problem Problem, ProblemReport Report)>> Send(string os, params (string Name, object Details)[] events)
        {
            var visit = Guid.NewGuid();
            var batch = new { v = new { visit, visitor = Guid.NewGuid(), app = os, browser = "app", build }, e = events.Select((e, i) => new { s = i + 1, n = e.Name, p = e.Details }).ToArray() };
            Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/tally", batch)).StatusCode);
            var rows = await (from r in db.ProblemReports.AsNoTracking() join p in db.Problems.AsNoTracking() on r.ProblemId equals p.Id where r.VisitId == visit orderby r.Seq select new { p, r }).ToListAsync();
            foreach (var stored in await db.AnalyticsEvents.Where(e => e.VisitId == visit).Select(e => e.Props).ToListAsync()) Assert.DoesNotContain("Private", stored);
            return [.. rows.Select(x => (x.p, x.r))];
        }
        var fail = new { why = "no_scene", by = "auto", ms = 6120, w = 1920, h = 1080, link = "airplay", nth = 1, steps = way, trail, name = "Private Room TV", tv_name = "Private Room TV" };
        var phone = await Send("ios", ("tv_fail", fail), ("tv_fail", fail with { why = "gone", link = "Private Room TV" }), ("tv_fail", new { ms = 5000 }), ("tv_drops", new { times = 3, seconds = 240, link = "airplay", steps = way }),
            ("error", new { message = "TypeError: x", where = "src/ui/on-a-tv.js:1:1", doing = "racing", tv = new { w = 3840, h = 2160, hz = 60, link = "cable", name = "Private Room TV" } }),
            ("error", new { message = "TypeError: x", where = "src/ui/not-on-a-tv.js:1:1", steps = new object[] { new object[] { -1, "build", new { at = "karts", tv = true } } } }));
        var tablet = await Send("ipados", ("tv_fail", fail));
        Assert.Equal(6, phone.Count);
        Assert.All(phone, x => Assert.DoesNotContain("Private", x.Report.Props));
        Assert.All(phone.Take(4).Concat(tablet), x => Assert.Equal((ProblemKind.Tv, false), (x.Problem.Kind, x.Report.InRace)));
        Assert.Equal(5, phone.Take(4).Concat(tablet).Select(x => x.Problem.Id).Distinct().Count());   // one for each reason and app
        Assert.Equal("The game did not move to the TV: the phone offered no second screen in time", phone[0].Problem.Title);
        Assert.Equal("The game did not move to the TV: the app gave no reason", phone[2].Problem.Title);
        Assert.Contains("the iPad offered", tablet[0].Problem.Title);

        var facts = Trail.Facts(new ReportRow { Props = phone[0].Report.Props });
        Assert.Contains(("The TV", "1920 × 1080 · AirPlay"), facts);
        Assert.Contains(("The try took", "6.1 s"), facts);
        Assert.Equal(["A TV was there", "Asked the system for the TV’s screen", "The time to wait was over"], Trail.Tv(phone[0].Report.Props).Select(s => s.Text));
        Assert.Equal(6.12, Trail.Tv(phone[0].Report.Props)[0].Before);
        Assert.Equal(["Opened the Play on TV guide", "A TV was connected"], Trail.Read(phone[0].Report.Props).Select(s => s.Text));
        // an older app: what it did not say reads as that
        var older = Trail.Facts(new ReportRow { Props = phone[2].Report.Props });
        Assert.Contains(("The TV", "connection not reported"), older);
        Assert.Contains(("Started by", "Not reported"), older);
        Assert.Contains(("Lost", "3 times in 4 min"), Trail.Facts(new ReportRow { Props = phone[3].Report.Props }));
        // a controller that dies long after the move is not a move that failed
        var late = Assert.Single(await Send("ios", ("tv_fail", fail with { why = "controller", ms = 1_800_000 })));
        Assert.Equal("The phone’s controller stopped working while the game was on the TV", late.Problem.Title);
        Assert.Contains(("It failed after", "30 min"), Trail.Facts(new ReportRow { Props = late.Report.Props }));
        // everything else that goes wrong on a TV says so, and the race built behind the title is no TV
        Assert.Contains(("On a TV", "3840 × 2160 · 60 Hz · Cable"), Trail.Facts(new ReportRow { Props = phone[4].Report.Props }));
        Assert.Null(Trail.OnTv(phone[5].Report.Props));

        var overview = await book.OverviewAsync(new(7)); var all = await app.Book();
        Assert.Equal((1, 1), all.Problems.Where(p => p.Id == phone[4].Problem.Id).Select(p => (p.Reports.Count, p.Reports.Count(r => r.OnTv))).Single());
        var three = all.Visits.Where(v => phone.Concat(tablet).Append(late).Any(x => x.Report.VisitId == v.Id)).ToList(); Assert.Equal((3, 0), (three.Count, three.Count(v => v.Reports.Any(x => x.Crash))));
        Assert.Contains(overview.Why, w => w.EndsWith("problem " + phone[0].Problem.Id));
        var admin = await app.Admin;
        // written up for an agent: what happened in full, and nobody's name or city
        var text = System.Net.WebUtility.HtmlDecode(System.Text.RegularExpressions.Regex.Match(await admin.Read($"/admin/problems/current/p{phone[0].Problem.Id}"), "<textarea id=\"agent\"[^>]*>(.*?)</textarea>", System.Text.RegularExpressions.RegexOptions.Singleline).Groups[1].Value);
        Assert.StartsWith("# Billionaire Kart: ", text.TrimStart()); foreach (var part in new[] { "docs/problems.md", "## What the reports have in common", "The report as it was sent:", "```" }) Assert.Contains(part, text);
        long id = phone[0].Problem.Id; string page = $"/admin/problems/current/p{id}"; Assert.Contains("What the app did with the TV", await admin.Read("/admin/todo/all/p" + id)); var html = await admin.Read(page);
        Assert.Contains("What the app did with the TV", html);
        Assert.Contains("tried a TV", await admin.Read("/admin/problems/tv"));

        // fixed from its page, and taken back: it is what it was before, also that it had come back
        var again = DateTimeOffset.UtcNow.AddHours(-1); await db.Problems.Where(p => p.Id == id).ExecuteUpdateAsync(u => u.SetProperty(p => p.ReopenedAt, again));
        Task<Problem> Now() => db.Problems.AsNoTracking().SingleAsync(p => p.Id == id);
        var fixedIt = await admin.Press(page, "fixed", new() { ["id"] = id.ToString() }); var done = await Now();
        Assert.Equal((ProblemStatus.Fixed, null), (done.Status, done.ReopenedAt));
        await admin.Undo(fixedIt);
        var back = await Now();
        Assert.Equal((ProblemStatus.Open, null, null), (back.Status, back.FixedFrom, back.FixedAt));
        Assert.True((back.ReopenedAt!.Value - again).Duration() < TimeSpan.FromMilliseconds(1));
    }

    [Fact]
    public void Socket_close_details_survive_in_the_loss_report_and_in_a_later_trail()
    {
        const string lost = """{"code_no":1006,"clean":false,"timeout":false,"reason":"private text"}""";
        const string timed = """{"timeout":true}""";
        const string invalid = """{"code_no":5000,"clean":"no","timeout":"false","reason":"private text"}""";
        foreach (var (details, expected) in new[] { (lost, "code 1006, unclean close"), (timed, "client timeout") })
        {
            var props = ReportData.Clean("online_lost", details);
            Assert.DoesNotContain("private text", props);
            Assert.Contains(("WebSocket", expected), Trail.Facts(new ReportRow { Props = props }));
            var later = ReportData.Clean("crash", $$"""{"steps":[[-1,"online_lost",{{details}}]]}""");
            Assert.Equal(expected, Assert.Single(Trail.Read(later)).More);
        }
        Assert.Equal("{}", ReportData.Clean("online_lost", invalid));
    }

    [Fact]
    public void A_report_and_its_summary_keep_only_known_steps_and_failure_details()
    {
        var sample = new
        {
            message = "TypeError: Example Handle",
            stack = "Error: Example Handle\nbkapp://game/src/ui/hud.js:1:3\nhttps://example.invalid/BCDF",
            app = new { by = "web_process", thermal = "fair", reason = "Example Handle", code = new { nested = "BCDF" } },
            mem = new { heap = 120, secret = 99 },
            steps = new object[]
            {
                new object[] { -2, "screen", new { name = "onlineRoom", room = "BCDF", text = "Example Handle" } },
                new object[] { -1, "race", new { track = "datacenter-dash", online = true, racers = "Example Handle", name = "BCDF", mode = new { extra = "BCDF" } } },
                new object[] { 0, "build", new { at = "karts", track = "https://example.invalid/BCDF" }, "Example Handle" },
                new object[] { 0, "Example Handle", new { track = "BCDF" } },
            },
        };
        var error = ReportData.Clean("error", JsonSerializer.Serialize(sample));
        Assert.Contains("TypeError", error);
        Assert.Contains("src/ui/hud.js:1:3", error);
        Assert.Contains("web_process", error);
        var steps = Trail.Read(error);
        Assert.Equal(3, steps.Count);
        Assert.Contains("online room", steps[0].Text);
        Assert.Contains("Datacenter Dash", steps[1].More);
        Assert.Contains("karts", steps[2].Text);
        var native = ReportData.Clean("app_problem", """{"kind":"app_crash","message":"EXC_BAD_ACCESS Example Handle","stack":"Example Handle\nBillionaireKart +123","top":"BCDF"}""");
        Assert.Contains("BillionaireKart", native);
        var hang = ReportData.Clean("app_problem", """{"kind":"app_hang","per_thread":false,"attributed":false,"stack_count":1,"branch_points":2,"callStacks":["secret"]}""");
        Assert.Contains("\"attributed\":false", hang);
        Assert.Contains("\"branch_points\":2", hang);
        Assert.DoesNotContain("secret", hang);
        Assert.DoesNotContain("attributed", ReportData.Summary("app_problem", hang));
        Assert.Contains("EXC_BAD_ACCESS", ReportData.Clean("app_problem", """{"message":"EXC_BAD_ACCESS SIGSEGV"}"""));
        foreach (var data in new[] { error, native, ReportData.Summary("error", error), ReportData.Summary("app_problem", native) })
            foreach (var forbidden in new[] { "BCDF", "Example Handle", "https://", "secret", "nested" }) Assert.DoesNotContain(forbidden, data);
    }

    [Fact]
    public async Task The_same_file_in_two_releases_and_the_store_maps_back_to_each_own_source()
    {
        var root = Directory.CreateTempSubdirectory("bk-map-");
        try
        {
            var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Kart:MapDirectory"] = Path.Combine(root.FullName, "saved") }).Build();
            var maps = new SourceMaps(config, NullLogger<SourceMaps>.Instance);
            void Map(string folder, string mappings) =>
                File.WriteAllText(Path.Combine(root.CreateSubdirectory(folder).FullName, "app.js.map"), JsonSerializer.Serialize(new { mappings }));
            Map("src", "AAAA"); Map("maps/store/src", "AACA");
            await maps.KeepAsync("111aaaa", root.FullName, default);
            Map("src", "AAEA"); Map("maps/store/src", "AAGA");
            await maps.KeepAsync("222bbbb", root.FullName, default);
            var stack = "bkapp://game/src/app.js:1:5";
            int Line(string sha, string? edition) => Assert.Single(maps.Parse(stack, sha, edition)).Line;
            Assert.Equal((1, 2, 3, 4), (Line("111aaaa", null), Line("111aaaa", "store"), Line("222bbbb", null), Line("222bbbb", "store")));
        }
        finally { root.Delete(true); }
    }
}
