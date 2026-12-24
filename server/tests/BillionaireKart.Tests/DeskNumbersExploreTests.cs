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
    [InlineData("minutes", .5, "30 s"), InlineData("minutes", .999, "1 min"), InlineData("minutes", 5.3, "5 min"), InlineData("minutes", 540, "9 h"), InlineData("minutes", 547, "9 h 7 min"), InlineData("minutes", 9240, "154 h")]
    [InlineData("stay", 5.3, "5.3 min"), InlineData("stay", 1.02, "1 min"), InlineData("stay", 9.97, "10 min"), InlineData("stay", 18.4, "18 min")]
    public void Time_is_written_in_one_way(string measure, double minutes, string said) => Assert.Equal(said, Measures.Write(Measures.All[measure], new(minutes, 5)));

    [Fact]
    public void The_search_finds_every_row_of_Growth_and_Explore_by_its_name_and_the_lists_by_common_words()
    {
        Hold(At(22, 19)).Many(); var d = Page("/admin"); string Found(string q) => System.Net.WebUtility.HtmlDecode(Finder.Of(d, q, null).ToString()!);
        foreach (var list in new[] { "from", "pages", "apps" }) foreach (var row in Page("/admin/growth/" + list).View.Gather().Items) { var name = list switch { "apps" => row.Id == AppPage.Beta ? "TestFlight" : Dims.OurApp(row.Id), "pages" => Dims.Page(row.Id), _ => row.Id }; Assert.Contains($"href=\"{d.Ask.Go(Place.Growth, list, id: row.Id)}\"", Found(name)); }
        foreach (var l in Lists.In(Place.Explore)) Assert.Contains($"/admin/explore/{l.Key}\"", Found(l.Name));
        foreach (var (word, to) in new[] { ("testflight", "growth/apps/testflight"), ("ban", "people/all"), ("csv", "explore/own"), ("retention", "explore/return"), ("funnel", "explore/road"), ("version", "problems/releases"), ("install", "growth/apps"), ("yesterday", "?in=2026-12-21") }) Assert.Contains($"/admin{(to[0] == '?' ? "" : "/")}{to}\"", Found(word));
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
