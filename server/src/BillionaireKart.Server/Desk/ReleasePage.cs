using BillionaireKart.Server.Problems;

namespace BillionaireKart.Server.Desk;

/// <summary>One release: how long it was live, how the game did on it, what broke that had not before, and what it fixed.</summary>
public static class ReleasePage
{
    /// <summary>"live for 14 h", up to when the next one came.</summary>
    public static string LiveFor(DeskBook b, Release r)
    {
        int i = b.Releases.IndexOf(r); var until = i > 0 ? b.Releases[i - 1].At : DeskClock.Now; return "live for " + ProblemPage.Spell(Math.Max(1, (until - r.At).TotalMinutes));
    }
    public static Page? Of(View v, string id)
    {
        var d = v.Screen; var b = d.Book; int i = b.Releases.FindIndex(r => r.Key == id || r.Sha == id); if (i < 0) return null; var r = b.Releases[i]; var next = i > 0 ? b.Releases[i - 1] : null; var before = i + 1 < b.Releases.Count ? b.Releases[i + 1] : null; var f = PartPage.F(v, "release", r.Key); var own = PartPage.Of(v, f); bool any = own.Rows(From.Everything).Count > 0;
        Markup Step(Release? to, string name, string icon, string which, string key) => to != null ? Markup.Of($"<a class=\"ib\" href=\"{d.Ask with { Id = to.Key }}\" data-stay data-{which} data-k=\"rs-{which}\" aria-label=\"{name}: {to.Name}\" title=\"{name} ({key})\">{Draw.Icon(icon)}</a>") : Markup.Of($"<span class=\"ib off\" aria-hidden=\"true\">{Draw.Icon(icon)}</span>");
        var changes = ProblemPage.Changes(r, before) is { } url ? Markup.Of($"<a class=\"quiet\" href=\"{url}\" target=\"_blank\" rel=\"noopener\">What changed, on GitHub</a>") : null;
        var top = Markup.Of($"<div class=\"pb-top\"><div><p class=\"kind\">Release · {(r.Live ? "" : "was ")}{LiveFor(b, r)}{(r.Live ? Markup.Raw("<span class=\"tag now\">Live</span>") : null)}</p><h1>{r.Name}</h1>{(any ? PartPage.Narrowed(v, "release") : null)}</div><div class=\"do\">{changes}{Step(before, "The release before", "back", "prev", "left key")}{Step(next, "The release after", "next", "next", "right key")}</div></div>");
        Markup? Tag(Hit h) => h.P.Born == r ? Markup.Raw("<span class=\"tag now\">New here</span>") : h.P.ReopenedAt is { } back && ProblemsPlace.LiveAt(b, back) == r ? Markup.Raw("<span class=\"tag now\">Back again</span>") : null;
        var solved = b.Problems.Where(p => ProblemPage.FixedIn(b, p) == r).Select(p => new Hit(p, p.Reports, ProblemsPlace.OnlyYours(p))).OrderByDescending(h => h.Last).ToList();
        var fixedHere = solved.Count == 0 ? Markup.Empty : ProblemPage.Section("What it fixed", Markup.Of($"<div class=\"two\">{solved.Select(h => ProblemPage.HitLine(d, h, "Last seen " + Say.OnDay(DeskClock.Day(h.Last)), status: false))}</div>"));
        var broke = ProblemPage.Section("What broke on it", PartPage.Broke(v, f, Tag)); if (!any) return new(r.Name, Markup.Of($"<div class=\"pb\">{top}<p class=\"pb-is\">Nobody{v.Phrase(Noun.People, "release")} {(v.Span.IsAll ? "has been here on it" : "was here on it" + v.When)}{(r.Live && v.Span.IsAll ? " yet" : "")}.</p>{(b.Reports.Exists(x => x.Release == r) ? broke : null)}{fixedHere}</div>"));
        var cards = Markup.Of($"<div class=\"bd-g\">{PartPage.Card(v, "Device", "model", f)}{PartPage.Card(v, "System", "system", f)}{PartPage.Card(v, "App or browser", "app", f)}{PartPage.Card(v, "App version", "version", f)}{PartPage.Card(v, "Loading time", "load", f)}{PartPage.Card(v, "Track", "track", f, PartPage.Races(v, f, "track"), "races")}</div>");
        return new(r.Name, Markup.Of($"<div class=\"pb\">{top}{PartPage.Tiles(v, f, before != null ? PartPage.F(v, "release", before.Key) : null, "Before")}{broke}{fixedHere}{Speed.Line(own, ProblemPage.PageWidth(d.Room), m => d.ToDevice(m) with { F = [.. f.Where(x => x.Key != "model")] }, v["model"], Speed.Races(own.Rows(From.Races)))}{cards}{ProblemPage.Section("Who played on it", PartPage.Played(v, f))}</div>"));
    }
}
