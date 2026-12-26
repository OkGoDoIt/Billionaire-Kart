using System.Text.RegularExpressions;
using BillionaireKart.Server.Desk;

namespace BillionaireKart.Tests;

/// <summary>What Explore and the search say of the made book.</summary>
public sealed partial class DeskNumbersTests
{
    static string Plainly(Markup m) => System.Net.WebUtility.HtmlDecode(Regex.Replace(m.ToString()!, "<[^>]+>", ""));

    [Fact]
    public void A_picture_with_a_choice_of_its_own_says_and_draws_that_choice_in_the_library()
    {
        Hold(At(22, 19)).Many(); (string Say, string Pic) Row(string address) { var d = Page(address); var (say, pic) = Thumbs.Peek(d, d.Ask); return (Plainly(say), pic.ToString()!); }
        var first = Row("/admin/explore/steps"); var two = Row("/admin/explore/steps?and=opened.started"); Assert.NotEqual(first, two);
        var open = Shell.Sheet(Page("/admin/explore/steps?and=opened.started")).Body.ToString()!; var n = Regex.Matches(open, "data-k=\"st-d\\d\"[^>]*: ([\\d,]+) (?:person|people)\"").Select(m => m.Groups[1].Value).ToArray();
        Assert.Equal($"{n[1]} of {n[0]} started a race", two.Say);
        Assert.StartsWith("After a finish: ", Row("/admin/explore/next").Say); Assert.StartsWith("After they opened the game: ", Row("/admin/explore/next?and=after.opened").Say); Assert.StartsWith("Before they started a race: ", Row("/admin/explore/next?and=before.started").Say);
    }

    [Theory]
    [InlineData("minutes", .5, "30 s"), InlineData("minutes", .999, "1 min"), InlineData("minutes", 1.2, "1 min 12 s"), InlineData("minutes", 5.3, "5 min"), InlineData("minutes", 540, "9 h"), InlineData("minutes", 547, "9 h 7 min"), InlineData("minutes", 9240, "154 h")]
    [InlineData("stay", 5.3, "5.3 min"), InlineData("stay", 1.02, "1 min 1 s"), InlineData("stay", 4.999, "5 min"), InlineData("stay", 9.97, "10 min"), InlineData("stay", 18.4, "18 min")]
    public void Time_is_written_in_one_way(string measure, double minutes, string said) => Assert.Equal(said, Measures.Write(Measures.All[measure], new(minutes, 5)));

    [Fact]
    public void The_search_finds_every_row_of_Growth_and_Explore_by_its_name_and_the_lists_by_common_words()
    {
        Hold(At(22, 19)).Many(); var d = Page("/admin"); string Found(string q) => System.Net.WebUtility.HtmlDecode(Finder.Of(d, q, null).ToString()!);
        foreach (var list in new[] { "from", "pages", "apps" }) foreach (var row in Page("/admin/growth/" + list).View.Gather().Items) { var name = list switch { "apps" => row.Id == AppPage.Beta ? "TestFlight" : Dims.OurApp(row.Id), "pages" => Dims.Page(row.Id), _ => row.Id }; Assert.Contains($"href=\"{d.Ask.Go(Place.Growth, list, id: row.Id)}\"", Found(name)); }
        foreach (var l in Lists.In(Place.Explore)) Assert.Contains($"/admin/explore/{l.Key}\"", Found(l.Name));
        foreach (var (word, to) in new[] { ("testflight", "growth/apps/testflight"), ("ban", "people/all"), ("csv", "explore/own"), ("retention", "explore/return"), ("funnel", "explore/road"), ("version", "problems/releases"), ("install", "growth/apps"), ("yesterday", "?in=2026-12-21") }) Assert.Contains($"/admin{(to[0] == '?' ? "" : "/")}{to}\"", Found(word));
    }

    [Theory]
    [InlineData("ios app", "ios", "ipados"), InlineData("macos app", "macos"), InlineData("mac app", "macos")]
    public void An_app_is_found_by_its_system_and_stands_before_the_people_who_play_in_it(string typed, params string[] found)
    {
        Hold(At(22, 19)); string[] all = ["ios", "ipados", "macos", "android"];
        foreach (var edition in all) { var p = Somebody(); _book.Visits.Add(new() { Id = Guid.NewGuid(), P = p, At = At(20, 9), Last = At(20, 10), Day = new(2026, 12, 20), Opened = true, Kind = "phone", Model = "phone", App = "our app", System = edition, Edition = edition, Country = "US" }); p.Visits.Add(_book.Visits[^1]); }
        Made(); var hits = Regex.Matches(Finder.Of(Page("/admin"), typed, null).ToString()!, "class=\"hit\"[^>]*href=\"([^\"?]+)").Select(m => m.Groups[1].Value).ToList(); Assert.Equal(found.Select(x => "/admin/growth/apps/" + x), hits.Take(found.Length));
    }

    [Fact]
    public void A_bar_in_parts_is_as_long_as_its_number_and_so_is_each_part()
    {
        Hold(At(22, 19)).Many(); static double D(string s) => double.Parse(s, System.Globalization.CultureInfo.InvariantCulture);
        var rows = Regex.Matches(Shell.Sheet(Page("/admin/explore/own?m=people&by=many&and=where&as=rows")).Body.ToString()!, "aria-label=\"([^\"]+): ([\\d,]+)\"><span class=\"nm\">.*?class=\"parts\" style=\"width:([\\d.]+)%\">(.*?)</span></span>").Select(m => (Label: m.Groups[1].Value, N: D(m.Groups[2].Value), Wide: D(m.Groups[3].Value), Parts: Regex.Matches(m.Groups[4].Value, "flex-grow:([\\d.]+)").Select(x => D(x.Groups[1].Value)).ToList())).ToList();
        Assert.True(rows.Count > 2); double most = rows.Max(r => r.N); Assert.All(rows, r => { Assert.Equal(r.N / most * 100, r.Wide, 1); Assert.Equal(Regex.Matches(r.Label, " (\\d+)(?=,|$)").Select(m => D(m.Groups[1].Value)).TakeLast(r.Parts.Count).Select(x => Math.Round(x / r.N * 100, 1)), r.Parts.Select(x => Math.Round(x, 1))); });
    }

    [Fact]
    public void A_grid_shows_every_day_of_the_week_and_only_figures_that_have_room()
    {
        Hold(At(22, 19)).Many();
        foreach (var (m, by) in new[] { ("finished", "track"), ("stay", "track"), ("minutes", "who"), ("races", "track") }) foreach (int width in new[] { 288, 328, 473, 652, 1160 })
        {
            var c = Of(_book).Count(m, by, "weekday"); var plan = ExploreGrid.Fit(c, width, 30, c.Parts, true); Assert.Equal(7, plan.Cols.Count); Assert.InRange(plan.Wide.Sum() + 2 * (plan.Wide.Count + 1), width - 12, width);
            Assert.True(plan.Wide[0] >= Math.Min(width * .45 - 1, c.Items.Max(i => Wide.Word(i.Label, 14))), $"{m} at {width}: a name is broken"); if (width >= 473) Assert.True(plan is { Glyphs: true, Written: 1 } && (plan.Sums || by == "who"), $"{m} at {width}: {plan}"); if (width >= 328 && by == "track") Assert.True(plan.Written > .5, $"{m} at {width}: {plan.Written}");
        }
    }

    [Fact]
    public void Where_races_end_says_as_many_as_a_press_opens_and_who_only_started_over_too()
    {
        Hold(At(22, 19)); var v = Visit(Somebody(), At(20, 9), 600); for (int i = 0; i < 70; i++) Race(v, At(20, 9).AddMinutes(i * 3), i % 7 == 0 ? "quit" : i % 7 == 1 ? "crashed" : i % 7 == 2 ? "restarted" : "finished"); Made();
        var one = Assert.Single(Regex.Matches(Shell.Sheet(Page("/admin/explore/ends")).Body.ToString()!, "<a class=\"rd-q\" href=\"([^\"]+)\".*?aria-label=\"([^\"]+)\"")); Assert.EndsWith(": 20 ended early, Gave up: 10, Crashed: 10, Started over: 10", one.Groups[2].Value);
        Assert.Equal(20, Page(System.Net.WebUtility.HtmlDecode(one.Groups[1].Value)).View.Scope.Rows(From.Races).Count);
    }

    [Fact]
    public void A_column_and_a_bar_say_their_parts_also_without_a_pointer()
    {
        Hold(At(22, 19)).Many();
        foreach (var how in new[] { "", "?as=rows" })
        {
            var labels = LinksOf(Shell.Sheet(Page("/admin/explore/people" + how)).Body).Where(l => Regex.IsMatch(l.Key, "^(ch|sb)-")).Select(l => l.Label).ToList(); Assert.NotEmpty(labels);
            Assert.All(labels, l => { var m = Regex.Match(l, "^[^,]+(?:, Came back ([\\d,]+))?(?:, New ([\\d,]+))?: ([\\d,]+)$"); Assert.True(m.Success, l); int N(int g) => m.Groups[g].Success ? int.Parse(m.Groups[g].Value.Replace(",", "")) : 0; Assert.Equal(N(3), N(1) + N(2)); });
        }
        var chosen = Plainly(Behind(Page("/admin/explore/people/2026-12-19"))); Assert.Matches("Came back \\d+", chosen);
        static Markup Behind(Screen d) => Markup.Raw(Regex.Match(Shell.Sheet(d).Body.ToString()!, "<section class=\"bh\".*?</header>.*?</div>", RegexOptions.Singleline).Value);
    }
}
