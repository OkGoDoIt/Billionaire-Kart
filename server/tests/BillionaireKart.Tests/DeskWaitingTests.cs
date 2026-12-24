using BillionaireKart.Server.Desk;
using BillionaireKart.Server.Problems;

namespace BillionaireKart.Tests;

/// <summary>What waits in To do, and what the pages of a device and of a release are about.</summary>
public sealed partial class DeskNumbersTests
{
    [Fact]
    public void To_do_grows_only_by_what_happened_and_has_no_number_before_it_is_whole()
    {
        Hold(At(22, 19)); var people = Enumerable.Range(0, 12).Select(_ => Somebody()).ToList(); foreach (var p in people) for (int day = 16; day < 19; day++) Visit(p, At(day, 12), 5);
        // one person crashed three times in a week, far more than one visit in a hundred, and hardly anybody was here today
        foreach (var v in people[0].Visits) Report(v, ProblemKind.Crash, "certain"); Visit(people[1], At(22, 12), 5); Made(); foreach (var p in _book.Problems) p.Arrived = p.First;
        int Waiting() => Page("/admin/todo").View.Gather().Count; string Side() => Shell.Side(Page("/admin/racing")).ToString();
        Assert.Equal(0, Waiting());
        Report(people[2].Visits[0], ProblemKind.Crash, "certain"); _book.Suggest([], 0, false); Assert.Equal(1, Waiting()); Assert.DoesNotContain("<span class=\"soft n\">", Side());
        _book.Suggest([], 0, true); Assert.Contains("<span class=\"soft n\">1</span>", Side());
        Hold(At(28, 19)); _book.Suggest([], 0, true); Assert.Equal(0, Waiting());   // nobody had it for a week
    }

    [Fact]
    public void The_page_of_a_device_is_about_the_period_and_the_filters_and_a_problem_is_new_only_where_it_was_met()
    {
        Hold(At(22, 19)); Release older = new("aaaaaaa", At(16, 0), false, "Dec 16"), live = new("bbbbbbb", At(20, 0), true, "Dec 20"); _book.Releases.AddRange([live, older]);
        var a = Somebody(); var b = Somebody("DE"); Visit(a, At(17, 12), 5); Visit(a, At(22, 12), 5); Visit(b, At(22, 13), 5, country: "DE", kind: "tablet"); Report(a.Visits[0], ProblemKind.Error); Report(b.Visits[0], ProblemKind.Error); Made(); foreach (var p in _book.Problems) p.Born = older;
        string Body(string address) => Shell.Sheet(Page(address)).Body.ToString();
        Assert.Matches("<b class=\"n\">2</b><span>Visits", Body("/admin/problems/devices/phone")); var today = Body("/admin/problems/devices/phone?in=today&where=US"); Assert.Matches("<b class=\"n\">1</b><span>Visits", today); Assert.Contains("in the United States today", today);
        int New(string address, Release r) => ReleaseRow.All(Page(address).View).Single(x => x.R == r).Fresh;
        Assert.Equal((1, 0), (New("/admin/problems/releases", older), New("/admin/problems/releases", live))); Assert.Equal((0, 0), (New("/admin/problems/releases?model=tablet", older), New("/admin/problems/releases?model=tablet", live)));
    }

    [Theory]
    [InlineData(true, 17, "lost", "cut")] [InlineData(true, 451, "lost", "stayed")] [InlineData(true, 12, "play_here", "stayed")] [InlineData(true, null, null, "stayed")] [InlineData(false, null, null, "never")]
    public void A_try_on_a_TV_that_ended_by_itself_within_a_minute_did_not_work(bool there, int? seconds, string? why, string kind) =>
        Assert.Equal(kind, new TvTry(At(22, 1), there, null, null, seconds, why) is var t && t.CutOut ? "cut" : t.Stayed ? "stayed" : "never");

    [Fact]
    public void Whatever_is_pressed_on_the_page_of_a_release_or_a_device_keeps_what_it_is_narrowed_to()
    {
        Hold(At(22, 19)); Release live = new("bbbbbbb", At(14, 0), true, "Dec 14"); _book.Releases.Add(live); foreach (var kind in new[] { "phone", "tablet" }) { var v = Visit(Somebody(), At(22, 12), 5, kind: kind, release: live); Race(v, At(22, 12)); } Made();
        string Href(string address, string key) => System.Text.RegularExpressions.Regex.Match(Shell.Sheet(Page(address)).Body.ToString().Replace("&amp;", "&"), $"href=\"([^\"]*)\" data-k=\"{key}\"").Groups[1].Value;
        void Has(string href, params string[] parts) { foreach (var x in parts) Assert.Contains(x, href); }
        Has(Href("/admin/problems/releases/bbbbbbb?in=today&where=US", "sp-tablet"), "/devices/tablet?", "in=today", "where=US", "release=bbbbbbb");
        Has(Href("/admin/problems/devices?in=today&where=US", "sp-tablet"), "/devices/tablet?", "in=today", "where=US");
        Has(Href("/admin/problems/devices/tablet?in=today&where=US", "rl-bbbbbbb"), "/releases/bbbbbbb?", "in=today", "where=US", "model=tablet");
        Has(Href("/admin/problems/releases?in=today&where=US", "rl-bbbbbbb"), "/releases/bbbbbbb?", "where=US"); Has(Href("/admin/problems/current?in=today&where=US", "ro-bbbbbbb"), "/releases/bbbbbbb?", "where=US");
    }

    [Theory]
    [InlineData("racing/left?end=quit&track=apple-park", "No race on Apple Park was given up.")] [InlineData("racing/left?end=quit&spot=6&in=today", "No race was given up in the third quarter of lap 2 today.")] [InlineData("racing/left?spot=!6", "No race ended, but not in the third quarter of lap 2.")]
    [InlineData("racing/all?back=back&where=JP", "No races in Japan by people who came back.")] [InlineData("racing/online?place=1", "No online race finished 1st.")]
    [InlineData("problems/current?back=new&in=2026-12-14", "No problems that hit people here for the first time on Dec 14.")] [InlineData("problems/devices?back=back", "No devices of people who came back.")]
    [InlineData("growth/from?q=zz", "Nobody came from “zz”.")] [InlineData("growth/friends?back=new&where=JP&in=today", "Nobody here for the first time in Japan was brought by a friend today.")] [InlineData("growth/from?in=2026-12-01", "Nobody new was here on Dec 1.")]
    public void An_empty_list_says_in_a_whole_sentence_what_there_is_none_of(string address, string said) { Hold(At(22, 19)); Visit(Somebody(), At(20, 12), 5); Made(); var v = Page("/admin/" + address).View; Assert.Equal(said, v.List.None!(v).ToString()); }

    [Fact]
    public void People_stand_in_the_order_that_was_chosen()
    {
        var b = Hold(At(22, 19)).Many(); Gathered In(string? sort) { var v = new Screen(b, new Ask { Place = Place.People, ListKey = "all", Sort = sort }, Room.Usual, app.Settings.Current, app.Factory.Services).View; return v.List.Gather!(v); }
        var usual = In(null); var seen = Seen.In(Of(b)).Where(s => s.Played).ToDictionary(s => s.P.Key);
        foreach (var sort in PeopleSort.All) { var g = In(sort.Key); Assert.Equal(usual.Items.Select(i => i.Id).Order(), g.Items.Select(i => i.Id).Order()); foreach (var i in g.Items) Assert.DoesNotContain("NaN", i.Inner().ToString()); }   // an order hides nobody
        void Falls(string sort, Func<Seen, double> of) { var all = In(sort).Items.Select(i => of(seen[i.Id])).ToList(); Assert.True(all[0] > all[^1]); Assert.Equal(all.OrderDescending(), all); }
        Falls("time", s => s.Visits.Where(v => v.Opened).Sum(v => v.Minutes)); Falls("races", s => s.Races); Falls("days", s => s.Visits.Where(v => v.Opened).Select(v => v.Day).Distinct().Count()); Falls("wins", s => s.Starts.Count(r => r.Place == 1));
        Assert.Equal(usual.Items.Select(i => i.Id), In("nonsense").Items.Select(i => i.Id));
    }

    [Fact]
    public void Every_list_keeps_its_rows_in_every_order_that_it_offers()
    {
        var b = Hold(At(22, 19)).Many(); int orders = 0;
        foreach (var list in new[] { Place.Racing, Place.Growth, Place.Problems }.SelectMany(Lists.In)) foreach (var order in Orders.For(list))
        {
            View usualView() => new Screen(b, new Ask { Place = list.Place, ListKey = list.Key }, Room.Usual, app.Settings.Current, app.Factory.Services).View;
            Gathered In(string? sort) => new Screen(b, new Ask { Place = list.Place, ListKey = list.Key, Sort = sort }, Room.Usual, app.Settings.Current, app.Factory.Services).View.Gather(); var (usual, g) = (In(null), In(order.Key));
            Assert.Equal(usual.Items.Select(i => i.Id).Order(), g.Items.Select(i => i.Id).Order()); Assert.Equal(usual.Say.ToString(), System.Text.RegularExpressions.Regex.Replace(g.Say.ToString(), @"(&amp;|\?)sort=\w+", ""));
            foreach (var i in g.Items.Take(40)) { var row = i.Inner().ToString(); if (order.Text != null && i.Of != null && order.Of!(i.Of, usualView()) is double n && order.Text(n, i.Of) is { Length: > 0 } amount) Assert.Contains($"<b>{Markup.Of($"{amount}")}</b>", row); Assert.DoesNotContain("NaN", row); Assert.Equal(System.Text.RegularExpressions.Regex.Count(row, "<span"), System.Text.RegularExpressions.Regex.Count(row, "</span>")); }
            if (order.Of is { } of && g.Items.Count > 0) { var v = usualView(); var all = g.Items.Select(i => i.Of == null ? null : of(i.Of, v) ).ToList(); Assert.Equal(all.OrderByDescending(n => n ?? double.MinValue), all); }
            orders++;
        }
        Assert.True(orders > 80, $"{orders} orders");
    }

    [Fact]
    public void A_first_day_says_nothing_of_coming_back()
    {
        var v = new Screen(Hold(At(22, 19)).Many(), new Ask { Place = Place.People, ListKey = "new" }, Room.Usual, app.Settings.Current, app.Factory.Services).View; var say = v.List.Gather!(v).Say.ToString();
        Assert.Contains("on their first day", say); Assert.DoesNotContain("came back", say);
    }

    [Fact]
    public void Filters_on_people_and_on_races_fit_what_is_counted()
    {
        Hold(At(22, 19)); var p = Somebody(); Visit(p, At(20, 12), 5); var v = Visit(p, At(22, 12), 5); Race(v, At(22, 12), "quit"); Report(v, ProblemKind.Error); Made(); string Say(string address) => Page("/admin/" + address).View.Gather().Say.ToString();
        Assert.StartsWith("<b>1 race was given up since Dec 20</b>, by Player 1 from US, who came back.", Say("racing/all?end=quit&back=back")); Assert.StartsWith("<b>1 person with a race on Davos Circuit that was given up played", Say("people/all?end=quit&track=davos"));
        Assert.Contains("1 problem that hit people who came back", Say("problems/current?back=back")); Assert.Contains("Nobody tried a TV yesterday.", Say("problems/tv?in=2026-12-21")); Assert.Contains("has tried a TV today.", Say("problems/tv?in=today"));
    }

    [Fact]
    public void Reports_of_nobody_known_are_counted_apart_from_the_people()
    {
        Hold(At(22, 19)); var v = Visit(Somebody(), At(20, 12), 5); Report(v, ProblemKind.Error); var p = _book.Problems[0]; string Said() => ProblemsPlace.Amount(new(p, [.. p.Reports], false)); Assert.Equal("1 person", Said());
        void Lost() => p.Reports.Add(new Report { Id = 90 + p.Reports.Count, Problem = p, At = At(21, 1), Model = "" }); Lost(); Lost(); Assert.Equal("1 person, and 2 not known", Said());
        Report(v, ProblemKind.Error); Assert.Equal("1 person, 2 times, and 2 not known", Said()); p.Reports.RemoveAll(r => r.P != null); Assert.Equal("not known who, 2 times", Said());
    }

    [Fact]
    public void Beside_a_valuation_stand_the_rated_races_of_the_open_period()
    {
        Hold(At(22, 19)); var p = Somebody(); p.Online = [new(Guid.NewGuid(), "One", 30, 2, 2, At(20, 1), null, At(22, 1))];
        foreach (int day in new[] { 20, 22 }) Race(Visit(p, At(day, 12), 5), At(day, 12), meet: new Meet { At = At(day, 12), Day = new(2026, 12, day), Room = "R" + day, Track = "davos", Public = true, Rated = new(day, false, []) }); Made();
        string Row(string address) => Standings.Of(Page(address).View).ToString(); Assert.Contains(">2 races<", Row("/admin/racing/rated")); Assert.Contains(">1 race<", Row("/admin/racing/rated?in=today"));
    }

    [Fact]
    public void Names_with_commas_in_them_stay_apart()
    {
        Assert.Equal("Frieda; Jonas, my old flatmate; and emre_42", Say.List(new[] { "Frieda", "Jonas, my old flatmate", "emre_42" })); Assert.Equal("a, b, and c", Say.List(new[] { "a", "b", "c" })); Assert.Equal("a and b, c", Say.List(new[] { "a", "b, c" }));
    }
}
