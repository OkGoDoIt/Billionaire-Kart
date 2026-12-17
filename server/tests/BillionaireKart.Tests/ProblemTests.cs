using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using BillionaireKart.Server.Data;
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
        var span = new ProblemSpan(7);
        var found = Assert.IsType<ProblemDetail>(await book.OneAsync(problem, span));
        var report = Assert.Single(found.Reports);
        Assert.True(report.InRace && report.Online);
        Assert.Equal("111aaaa", report.Build);
        Assert.Equal("iPhone app", report.On);
        Assert.Contains("karts", Assert.Single(Trail.Read(report.Props)).Text);
        await book.MarkAsync(problem, ProblemStatus.Fixed, null);
        await Visit(Guid.NewGuid(), "111aaaa");
        Assert.Equal(nameof(ProblemStatus.Fixed), (await book.OneAsync(problem, span))!.Problem.Status);
        await Visit(Guid.NewGuid(), "222bbbb");
        var overview = await book.OverviewAsync(span);
        var row = Assert.Single(overview.Problems, p => p.Id == problem);
        Assert.NotNull(row.ReopenedAt);
        Assert.Equal((1, 3), (row.People, row.Times));
        Assert.Contains(overview.Why, s => s.EndsWith("problem " + problem));
        await Visit(Guid.NewGuid(), "333cccc", test: true);
        Assert.Null(await book.OneAsync(problem, span));
        Assert.Equal(4, (await book.OneAsync(problem, new(7, true)))!.Reports.Count);
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/player/delete", new { visitor = owner })).StatusCode);
        Assert.False(await db.ProblemReports.AnyAsync(r => r.ProblemId == problem));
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
            var stack = Intake.Clean("at drive (bkapp://game/src/app.js?room=BCDF:1:5)");
            Assert.DoesNotContain("BCDF", stack);
            int Line(string sha, string? edition) => Assert.Single(maps.Parse(stack, sha, edition)).Line;
            Assert.Equal((1, 2, 3, 4), (Line("111aaaa", null), Line("111aaaa", "store"), Line("222bbbb", null), Line("222bbbb", "store")));
        }
        finally { root.Delete(true); }
    }
}
