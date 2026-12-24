using System.Globalization;
using System.Net;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Desk;
using BillionaireKart.Server.Settings;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Place = BillionaireKart.Server.Desk.Place;

namespace BillionaireKart.Tests;

/// <summary>The same as it stands on the screen: pages are drawn from the book, their links are followed, and what a link says has to be what the page it opens has.</summary>
public sealed partial class DeskNumbersTests
{
    static readonly string[] Narrowed = ["", "in=7", "in=today", "in=2026-12-16..2026-12-19", "on=phone", "far=again", "far=!again", "far=!opened&in=7", "far=found", "track=davos&end=!finished", "end=quit&in=7", "back=!back", "day=2026-12-18", "week=2026-12-14&in=7", "weekday=Friday", "hour=0", "began=7&in=2026-12-20", "began=30&in=7", "began=!2026-12-18&in=7", "kind=crash", "q=davos", "q=from vn&in=7"];
    static readonly string[] Pages = [.. new[] { "people/all", "people/new", "people/back", "people/here", "people/today", "racing/all", "racing/left", "racing/online", "racing/tracks", "growth/from", "growth/friends", "growth/apps", "problems/current", "problems/fixed" }];

    sealed record Link(string To, string Key, string Label, string Text, bool On) { public int? Number(string s) => Regex.Match(s, "[\\d,]+") is { Success: true } m ? int.Parse(m.Value, NumberStyles.AllowThousands, CultureInfo.InvariantCulture) : null; public int? Labeled => Number(Label[(Label.LastIndexOf(": ", StringComparison.Ordinal) + 1)..]); public int? Last => Number(Regex.Match(Text, "[\\d,]+$").Value); }
    static List<Link> LinksOf(Markup part) => [.. Regex.Matches(Regex.Replace(part.ToString()!, "<svg.*?</svg>", "", RegexOptions.Singleline), "<a\\b([^>]*)>(.*?)</a>", RegexOptions.Singleline).Select(m => { string At(string name) => WebUtility.HtmlDecode(Regex.Match(m.Groups[1].Value, $"(?:^|\\s){name}=\"([^\"]*)\"").Groups[1].Value); return new Link(At("href"), At("data-k"), At("aria-label"), WebUtility.HtmlDecode(Regex.Replace(m.Groups[2].Value, "<[^>]+>", " ")).Trim(), At("data-on") == "true"); })];
    Screen Page(string address)
    {
        int q = address.IndexOf('?'); var at = (q < 0 ? address : address[..q]).Split('/').Skip(2).Select(Uri.UnescapeDataString).ToArray(); var http = new DefaultHttpContext(); if (q >= 0) http.Request.QueryString = new(address[q..]);
        return new(_book, Ask.Read(http.Request, at.ElementAtOrDefault(0), at.ElementAtOrDefault(1), at.ElementAtOrDefault(2)), Room.Usual, app.Factory.Services.GetRequiredService<SettingsService>().Current, app.Factory.Services);
    }
    static string Address(string page, params string[] narrowed) => string.Join('&', narrowed.Where(n => n.Length > 0)) is { Length: > 0 } q ? $"/admin/{page}?{q}" : "/admin/" + page;
    /// <summary>The number of an open list, and that it has as many rows where its rows are what it counts.</summary>
    static int Count(Screen d) { var g = d.View.Gather(); if (d.Ask.Place is Place.People || d.Ask is { Place: Place.Racing, List: not "tracks" }) Assert.Equal((d.Ask.ToString(), g.Count), (d.Ask.ToString(), g.Items.Count)); return g.Count; }
    static string? Figure(Screen d) => Regex.Match(Shell.Sheet(d).Body.ToString()!, "data-k=\"fg-\\w+\" aria-current=\"true\"[^>]*><b class=\"n\">([^<]*)</b>") is { Success: true } m ? m.Groups[1].Value : null;
    int _followed; void Same(string from, Link l, int? said, int opened) { _followed++; Assert.True(said == opened, $"{from}\n  {l.Key} {l.Label} {l.Text}: {said} opens {opened}\n  {l.To}"); }

    [Fact]
    public void What_a_link_says_is_what_the_page_it_opens_has()
    {
        Hold(At(22, .2)).Many();
        foreach (var page in Pages) foreach (var narrowed in Narrowed)
        {
            var from = Address(page, narrowed); var d = Page(from); var side = Shell.Side(d); var mid = Shell.Mid(d, 0); var sheet = Shell.Sheet(d).Body;
            foreach (var l in LinksOf(side).Where(l => l.Key.StartsWith("li-", StringComparison.Ordinal))) Same(from, l, l.Last, Count(Page(l.To)));
            foreach (var l in LinksOf(mid).Where(l => l.Text.Contains("only saw the website") && !l.To.Contains("sort="))) Same(from, l, Say.Word(Count(Page(l.To))) is var word && l.Text.StartsWith(word, StringComparison.OrdinalIgnoreCase) ? Count(Page(l.To)) : l.Last, Count(Page(l.To)));
            foreach (var l in LinksOf(Shell.SpanButton(d)).Where(l => l.Last != null)) Same(from, l, l.Last, Count(Page(l.To)));
            // the pictures: the figure that is shown, on the page of the pressed part, also where nothing fits and a card offers what a filter can be changed to
            foreach (var l in LinksOf(sheet).Where(l => !l.On && Regex.IsMatch(l.Key, "^(ch|br|s)-")).GroupBy(l => l.Key[..(l.Key.IndexOf('-', 3) + 1)]).SelectMany(g => g.Take(3)))
            {
                var opened = Figure(Page(l.To)); _followed++; Assert.True(l.Label.EndsWith(": " + opened, StringComparison.Ordinal), $"{from}\n  {l.Label} opens {opened}\n  {l.To}");
            }
        }
        Assert.True(_followed > 5000, $"{_followed} links");
    }

    [Fact]
    public void What_is_pressed_on_the_pages_of_Growth_Explore_and_Today_opens_the_same_things()
    {
        var b = Hold(At(22, 19)).Many(); var narrowed = Narrowed.Where(n => !n.StartsWith("q=", StringComparison.Ordinal)).ToList();
        foreach (var n in narrowed) foreach (var page in new[] { "growth/from/Our%20app", "growth/from/Reddit", "growth/friends/" + b.People.MaxBy(p => p.Brought.Count)!.Key })
        {
            var from = Address(page, n); foreach (var l in LinksOf(Shell.Sheet(Page(from)).Body).Where(l => Regex.IsMatch(l.Key, "^(far|ch|br)-") && l.Labeled != null)) Same(from, l, l.Labeled, Count(Page(l.To)));
        }
        // "Coming back": those who began on a day or in the period, and those of them who came back
        foreach (var n in narrowed.Append("in=2026-12-15..2026-12-20&began=30")) { var from = Address("explore/return", n); foreach (var l in LinksOf(Shell.Sheet(Page(from)).Body).Where(l => l.Label.Contains(" came back"))) Same(from, l, l.Labeled, Count(Page(l.To))); }
        foreach (var n in new[] { "", "in=2026-12-16..2026-12-19", "in=today&began=7", "in=2026-12-20&began=30", "in=7&began=!2026-12-18" })
        {
            var d = Page(Address("explore/return", n)); var html = Shell.Sheet(d).Body.ToString()!; var all = Regex.Match(html, "href=\"([^\"]*)\">Everybody</a></th><td class=\"n\">([\\d,]+)"); if (!all.Success) continue; _followed++; Assert.Equal((n, int.Parse(all.Groups[2].Value, CultureInfo.InvariantCulture)), (n, Count(Page(WebUtility.HtmlDecode(all.Groups[1].Value)))));
        }
        // Explore: a pressed value, and the list behind it
        foreach (var n in narrowed) foreach (var m in new[] { "people", "found", "fresh", "back", "racers", "races", "meets", "finished", "early", "won", "crashed", "reports" }) foreach (var by in new[] { "where", "week", "weekday", "hour", "track", "end", "far", "began" }.Where(by => Sense.Goes(m, by)))
        {
            var from = Address("explore/own", n, $"m={m}&by={by}"); var d = Page(from); if (d.Ask.F.Any(f => !Sense.Known(m, f.Key))) continue;
            foreach (var i in d.View.Scope.Count(m, by).Items.Where(i => i.F.N > 0).Take(3)) foreach (var l in LinksOf(Shell.Sheet(Page((d.Ask with { Id = i.Key }).ToString())).Body))
            {
                if (l.Text.EndsWith("problem", StringComparison.Ordinal) || l.Text.EndsWith("problems", StringComparison.Ordinal) || l.Text.Contains("dealt with")) { if (l.To.StartsWith("/admin/problems/", StringComparison.Ordinal) && l.Labeled == null && l.Number(l.Text) is { } k) Same(from, l, k, Count(Page(l.To))); continue; }
                if (l.Text != "Open the list") continue; var opened = Page(l.To); Count(opened); int was = i.F.Hit ?? i.F.N;
                Same(from, l, was, m switch { "finished" or "early" or "won" => opened.View.Scope.Rows(From.Races).Count, "crashed" => opened.View.Scope.Rows(From.Visits).Count, "racers" => opened.View.Scope.Total("racers").N, _ => Count(opened) });
            }
        }
        // the first page: its sentence, and its days
        foreach (var n in narrowed.Concat(["in=2026-12-18", "kind=crash&in=2026-12-18", "far=!again&in=2026-12-17", "track=davos&in=2026-12-19"]))
        {
            var from = Address("", n).Replace("/admin/", "/admin"); var d = Page(from); var mid = Shell.Mid(d, 0); Shell.Sheet(d); int people = 0;
            foreach (var l in LinksOf(mid).Where(l => !l.On && l.Key.StartsWith("day-", StringComparison.Ordinal))) { var said = Regex.Match(Shell.Mid(Page(l.To), 0).ToString()!, "<p class=\"say\"><b>(Nobody|[\\d,]+)").Groups[1].Value; Same(from, l, l.Labeled, said == "Nobody" ? 0 : int.Parse(said, CultureInfo.InvariantCulture)); people += l.Labeled ?? 0; }
            foreach (var l in LinksOf(mid).Where(l => l.Key.Length == 0 && Regex.IsMatch(l.Text, "^\\d+ (is|are|was|were) new$|^\\d+ came back$|^\\d+ races?$"))) Same(from, l, l.Number(l.Text), Count(Page(l.To)));
            if (n is "far=found") Assert.True(people > 0);
        }
        Assert.True(_followed > 4000, $"{_followed} links");
    }

    [Fact]
    public void A_list_that_is_narrowed_to_nothing_says_that_and_an_open_thing_is_marked_in_its_row()
    {
        var b = Hold(At(22, 19)).Many(); string Mid(string address) => Shell.Mid(Page(address), 0).ToString()!;
        foreach (var page in Pages) foreach (var nothing in new[] { "where=ZZ", "q=zzz" })
        {
            var from = Address(page, nothing); Assert.Matches("<h2>(Nobody|No [a-z]+) [^<]*\\.</h2>", Mid(from)); var d = Page(from); foreach (var m in d.List.Figures!.Figures) Assert.True(d.View.Scope.Total(m).N == 0, $"{from}: {m}");
        }
        // one person's start in a race with others stands in the row of that race, and the race itself in the row of its one start in a narrowed list
        var meet = b.Meets.First(m => m.Runs.Count > 2); var other = meet.Runs[1]; Assert.Contains($"data-id=\"{meet.Key}\" data-k=\"r-{meet.Key}\" href=\"/admin/racing/all/{meet.Key}\" aria-current=\"true\"", Mid($"/admin/racing/all/r{other.Id}"));
        Assert.Contains($"data-id=\"r{other.Id}\" data-k=\"r-r{other.Id}\" href=\"/admin/racing/all/r{other.Id}?who={other.P!.Key}\" aria-current=\"true\"", Mid($"/admin/racing/all/{meet.Key}?who={other.P.Key}"));
        // a day that was pressed in a list that keeps its period becomes the period of the next one, and the first page has a day of its own
        Assert.Contains("href=\"/admin/people/all?in=2026-12-18\"", Shell.Side(Page("/admin/people/here?day=2026-12-18")).ToString()); Assert.Contains("href=\"/admin\"", Shell.Side(Page("/admin/people/here?day=2026-12-18")).ToString()); Assert.Contains("played today", Mid("/admin?day=2026-12-18"));
        // and its sentence says that day, and not the period around it
        foreach (var page in new[] { "people/all", "people/new", "racing/all" }) { var say = Mid($"/admin/{page}?day=2026-12-18"); Assert.Contains(" on Dec 18", say[say.IndexOf("class=\"say\"", StringComparison.Ordinal)..]); Assert.DoesNotContain("since Dec", Regex.Match(say, "class=\"say\">(.*?)</p>", RegexOptions.Singleline).Value); }
    }

    [Fact]
    public void A_sentence_says_which_days_its_number_is_of()
    {
        Hold(At(22, 19)); var old = Somebody(); Race(Visit(old, At(10, 12), 9), At(10, 12.1)); Race(Visit(old, At(19, 12), 9), At(19, 12.1)); var kid = Somebody("DE"); Race(Visit(kid, At(18, 9), 9), At(18, 9.1)); var meet = new Meet { At = At(19, 9), Room = "BCDF", Track = "davos" }; Race(Visit(kid, At(19, 9), 9), meet.At, meet: meet); Visit(Somebody(), At(19, 15), 9); Visit(Somebody(), At(20, 15), 9);
        var me = Somebody(); me.You = true; Race(Visit(me, At(19, 9), 9), meet.At, meet: meet); kid.By = me; me.Brought.Add(kid); kid.Friend = true; Made().You = me; string Text(Markup m) => System.Net.WebUtility.HtmlDecode(Regex.Replace(m.ToString()!, "<[^>]+>", "")).Replace('\u00a0', ' '); string Say(string address) => Text(Page(address).View.Gather().Say); string Phone(string address) => Text(Markup.Raw(Regex.Match(Shell.Sheet(Page(address)).Body.ToString()!, "fig-of\">(.*?)</p>").Groups[1].Value));
        // new in the period and here on a day of it are two things, and somebody new on the 18th was here on the 19th
        Assert.StartsWith("3 new people in the last 7 days.", Say("/admin/growth/from?in=7")); Assert.StartsWith("2 people who were new in the last 7 days played on Dec 19.", Say("/admin/growth/from?in=7&day=2026-12-19")); Assert.StartsWith("3 people played on Dec 19.", Say("/admin/growth/from?day=2026-12-19")); Assert.StartsWith("1 new person on Dec 19.", Say("/admin/growth/from?in=2026-12-19&day=2026-12-19"));
        Assert.StartsWith("1 person who was brought by a friend and was new in the last 7 days played on Dec 19.", Say("/admin/growth/friends?in=7&day=2026-12-19")); Assert.StartsWith("1 new person was brought by a friend in the last 7 days.", Say("/admin/growth/friends?in=7")); Assert.StartsWith("2 people who were new in the last 7 days played on Dec 19.", Say("/admin/people/all?began=7&in=7&day=2026-12-19")); Assert.StartsWith("1 new person on Dec 19.", Say("/admin/people/new?in=7&day=2026-12-19"));
        // a day that is left out does not say when, and a week that is only partly in the period is only partly counted
        Assert.StartsWith("2 people played in the last 7 days, not counting Dec 19.", Say("/admin/people/all?in=7&day=!2026-12-19")); Assert.StartsWith("2 people who were new in the last 7 days played, not counting Dec 19.", Say("/admin/growth/from?in=7&day=!2026-12-19")); Assert.StartsWith("3 people played on Dec 19.", Say("/admin/people/all?in=2026-12-19&week=2026-12-14")); Assert.StartsWith("4 people played from Dec 16 to Dec 20.", Say("/admin/people/all?in=7&week=2026-12-14")); Assert.StartsWith("1 person played around noon since Dec 10, not counting Dec 10.", Say("/admin/people/all?hour=12&day=!2026-12-10"));
        // on a phone the figures say it too, where the name of the list does not
        Assert.Equal("New this week, around 9 AM", Phone("/admin/people/new/figures?hour=9")); Assert.Equal("New, in the United States on Dec 19", Phone("/admin/people/new/figures?in=2026-12-19&where=US")); Assert.Equal("Everyone, in the last 7 days, not counting Dec 19", Phone("/admin/people/all/figures?in=7&day=!2026-12-19"));
        Assert.EndsWith("came back since Dec 10. Both raced.", Say("/admin/people/back")); Assert.Contains("You brought them, 1 race together on 1 day", Text(Shell.Mid(Page("/admin/people/friends"), 0)));
    }
}
