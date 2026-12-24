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
    public void Names_with_commas_in_them_stay_apart()
    {
        Assert.Equal("Frieda; Jonas, my old flatmate; and emre_42", Say.List(new[] { "Frieda", "Jonas, my old flatmate", "emre_42" })); Assert.Equal("a, b, and c", Say.List(new[] { "a", "b", "c" })); Assert.Equal("a and b, c", Say.List(new[] { "a", "b, c" }));
    }
}
