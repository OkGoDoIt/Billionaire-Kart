using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>What one release did, in the figures that tell whether it is a good one.</summary>
public sealed record ReleaseRow(Release R, Figure Visits, Figure Crashed, int Fresh, Figure Load, Figure Fps)
{
    /// <summary>All releases, counted as the open list is narrowed; a filter on the release itself is left out, so that the others stand beside it.</summary>
    public static IReadOnlyList<ReleaseRow> All(View v, IReadOnlyList<KeyValuePair<string, string>>? f = null) =>
        v.Book.Keep($"releases:{(f != null ? "all" : v.List.Key == "devices" ? "slow " + v.Span.Key : v.Span.Key)}:{v.You}:{string.Join('&', (f ?? v.F).Where(x => x.Key != "release" || v.List.Key == "devices").Select(x => x.Key + "=" + x.Value))}", () => Count(v, f));
    static IReadOnlyList<ReleaseRow> Count(View v, IReadOnlyList<KeyValuePair<string, string>>? f)
    {
        var rest = (f ?? v.F).Where(x => x.Key != "release").ToList(); var scope = new Scope(v.Book, f == null ? v.Span : Span.All, rest, v.You, f == null && v.List.Key == "devices" ? v.List.Only?.Invoke(v) : null); var none = new Figure(null, 0);
        Dictionary<string, Figure> By(string m) => scope.Count(m, "release").Items.ToDictionary(i => i.Key, i => i.F); var visits = By("visits"); var crashed = By("crashed"); var load = By("load"); var fps = By("fps");
        var fresh = ProblemsPlace.Hits(scope).Where(h => scope.Span.Has(DeskClock.Day(h.P.First))).Select(h => ProblemsPlace.Born(v.Book, h.P)?.Key).OfType<string>().CountBy(k => k).ToDictionary();
        return [.. v.Book.Releases.Select(r => new ReleaseRow(r, visits.GetValueOrDefault(r.Key), crashed.GetValueOrDefault(r.Key, none), fresh.GetValueOrDefault(r.Key), load.GetValueOrDefault(r.Key, none), fps.GetValueOrDefault(r.Key, none)))];
    }
}

/// <summary>The right side of Problems while nothing is picked: the figures of the list, with its releases beside each other and its devices on one line.</summary>
public static class ProblemBoard
{
    static Ask Bare(View v) => v.Ask with { Id = null };
    static Markup Frame(params IEnumerable<Markup> parts) => Markup.Of($"<div class=\"board\"><h1 class=\"vh\">Figures</h1>{parts}</div>");
    /// <summary>A period or a filter with nothing in it has no pictures either.</summary>
    static bool Nothing(View v) => (v.Scope with { Only = null }) is var s && s.Rows(From.Reports).Count == 0 && s.Rows(From.Everything).Count == 0;
    static Markup None => Frame(Markup.Raw("<p class=\"m\">Nobody was here, and nothing broke.</p>"));
    /// <summary>A share says of how many visits it is, here and wherever crashes are told.</summary>
    static string? Note(string m, Figure f) => m == "crashed" && Say.Share(f.Hit ?? 0, f.N).Length > 0 ? $"{Say.Num(f.Hit ?? 0)} of {Say.Num(f.N)}" : null;
    static Markup Pictures(View v, BoardKind kind) => Board.OverTime(v, kind, Board.Chosen(v, kind));
    static Markup Line(View v, Func<string, Ask>? to = null) => Speed.Line(v.Scope with { Only = v.List.Key == "new" ? v.List.Only?.Invoke(v) : null }, v.Room.Sheet, to ?? (m => Bare(v).Toggle("model", m)), v["model"]);
    static readonly Card[] Cards = [.. BoardKind.Problems.Cards.Where(c => c.Name != "Release")];   // the table of releases says it

    public static Markup Of(View v)
    {
        if (Nothing(v)) return None; var k = BoardKind.Problems;
        return Frame(Board.Figures(v, k, Note), Pictures(v, k), Releases(v, r => Bare(v).Toggle("release", r.Key), v["release"]), Line(v), Board.Cards(v, k, Board.Chosen(v, k), Cards));
    }
    // how many visits crashed says nothing of what is fixed
    static readonly BoardKind Fixed = BoardKind.Problems with { Key = "fixed", Figures = ["reports", "hurt"] };
    public static Markup OfFixed(View v) => v.Scope.Rows(From.Reports).Count == 0 ? Frame(Markup.Raw("<p class=\"m\">Nothing fixed.</p>")) : Frame(Board.Figures(v, Fixed), Pictures(v, Fixed), Board.Cards(v, Fixed, Board.Chosen(v, Fixed)));
    public static Markup OfReleases(View v)
    {
        if (Nothing(v)) return None; var k = BoardKind.Problems;
        return Frame(Board.Figures(v, k, Note), Pictures(v, k), Releases(v, v.Screen.To, v["release"], all: true), Board.Cards(v, k, Board.Chosen(v, k), Cards));
    }
    public static Markup OfDevices(View v)
    {
        if (Nothing(v)) return None; var k = BoardKind.Devices;
        return Frame(Board.Figures(v, k, Note), Line(v, v.Screen.ToDevice), Pictures(v, k), Releases(v, r => Bare(v).Toggle("release", r.Key), v["release"]), Board.Cards(v, k, Board.Chosen(v, k)));
    }

    // ---- releases beside each other ----
    static readonly (string Key, string Name)[] Columns = [("visits", "Visits"), ("crashed", "Crashed"), ("fresh", "New problems"), ("load", "Loading"), ("fps", "Frames a second")];
    static readonly Figure NoFigure = new(null, 0);
    /// <param name="press">What a press on a row does. The arrow at its end opens the release.</param>
    /// <param name="f">Narrowed by this and nothing else, for the page of one device.</param>
    public static Markup Releases(View v, Func<Release, Ask> press, string? chosen = null, bool all = false, IReadOnlyList<KeyValuePair<string, string>>? f = null)
    {
        const int Few = 6; var on = chosen == null ? [] : Dims.Want(chosen).Any.ToHashSet(); var rows = ReleaseRow.All(v, f).Where(r => r.Visits.N > 0 || r.Fresh > 0 || r.R.Live && f == null).ToList(); if (rows.Count == 0) return Markup.Empty;
        bool open = all || v.Screen.Tabs.GetValueOrDefault("releases") == "all"; var shown = open ? rows : [.. rows.Take(Few).Union(rows.Where(r => on.Contains(r.R.Key)))]; bool self = press(rows[0].R).Id != null;
        double Top(string k) => k == "fps" ? 60 : Math.Max(shown.Max(r => Of(r, k).V ?? 0), double.Epsilon);
        var tops = Columns.ToDictionary(c => c.Key, c => Top(c.Key));
        var head = !all && rows.Count > Few ? Markup.Of($"<button type=\"button\" class=\"quiet\" data-tab=\"releases:{(open ? "few" : "all")}\" data-k=\"releases\">{(open ? $"Latest {Few}" : $"All {Say.Num(rows.Count)}")}</button>") : null;
        return Markup.Of($"<section class=\"dg\"><header><h2>Releases</h2>{head}</header><div class=\"rl {(self ? "self" : "")}\"><div class=\"rl-h\" aria-hidden=\"true\"><span>Release</span>{Columns.Select(c => Markup.Of($"<span class=\"c-{c.Key}\">{c.Name}</span>"))}</div>{shown.Select(Row)}</div></section>");

        static Figure Of(ReleaseRow r, string k) => k switch { "visits" => r.Visits, "crashed" => r.Crashed, "fresh" => new(r.Fresh, r.Fresh), "load" => r.Load, "fps" => r.Fps, _ => NoFigure };
        static string Said(ReleaseRow r, string k) => k == "visits" ? Say.Num(r.Visits.N) : k == "fresh" ? Say.Num(r.Fresh) : Of(r, k).V == null ? "–" : Measures.Write(Measures.All[k], Of(r, k));
        Markup Cell(ReleaseRow r, string k)
        {
            var x = Of(r, k); double v = x.V ?? 0;
            return Markup.Of($"<span class=\"c c-{k} {(k is "crashed" or "fresh" ? "badly" : "")} {(k is "load" or "fps" && x.N < 5 ? "few" : "")} {(v > 0 ? "" : "zero")}\"><i class=\"bar\" style=\"width:{Math.Min(100, v / tops[k] * 100)}%\"></i>{Said(r, k)}</span>");
        }
        Markup Row(ReleaseRow r)
        {
            var tip = Draw.Tip(r.R.Name, r.Visits.N == 0 ? "No visits" : $"{Say.Many(r.Visits.N, "visit")}{(r.Crashed.Hit > 0 ? $", {Say.Num(r.Crashed.Hit.Value)} crashed" : "")}", r.Load.N > 0 ? $"Loading time: {Said(r, "load")} ({Say.Many(r.Load.N, "visit")})" : null, r.Fps.N > 0 ? $"Frames a second: {Said(r, "fps")} ({Say.Races(r.Fps.N)})" : null);
            var said = string.Join(", ", Columns.Select(c => $"{c.Name} {(Said(r, c.Key) is "–" ? "not known" : Said(r, c.Key))}"));
            var arrow = self ? null : Markup.Of($"<a class=\"ib\" href=\"{v.Screen.To(r.R)}\" data-k=\"ro-{r.R.Key}\" aria-label=\"Open the release of {r.R.Name}\" title=\"Open\">{Draw.Icon("next")}</a>");
            return Markup.Of($"<div class=\"rl-w\" data-on=\"{(on.Contains(r.R.Key) ? "true" : "false")}\"><a class=\"rl-r\" href=\"{press(r.R)}\" data-k=\"rl-{r.R.Key}\" {tip} aria-label=\"{r.R.Name}{(r.R.Live ? ", live" : "")}: {said}\"><span class=\"nm\"><span class=\"nw\">{r.R.Name}</span> {(r.R.Live ? Markup.Raw("<span class=\"tag now\">Live</span>") : null)}</span>{Columns.Select(c => Cell(r, c.Key))}</a>{arrow}</div>");
        }
    }

    // ---- on a TV ----
    public static Markup OfTv(View v)
    {
        var k = BoardKind.Tv; var tries = ProblemsPlace.Tries(v); var also = Also(v); var reports = v.Scope.Total("reports").N;
        return Frame(tries.Count > 0 ? TryBox(v, tries) : Markup.Empty, reports > 0 ? Board.Figures(v, k) + Pictures(v, k) : Markup.Empty, also, reports > 0 ? Board.Cards(v, k, Board.Chosen(v, k)) : Markup.Empty, tries.Count == 0 && reports == 0 ? Markup.Of($"<p class=\"m\">Nobody{v.Phrase()} has tried a TV{v.When}.</p>") : Markup.Empty);
    }
    static Markup TryBox(View v, IReadOnlyList<(Visit V, TvTry T)> tries)
    {
        var d = v.Screen; int worked = tries.Count(t => t.T.Worked), not = tries.Count - worked, people = tries.Select(t => t.V.P).Distinct().Count(); bool dots = tries.Count <= 60;
        var raced = (v.Scope with { Only = null, F = [.. v.F, new("tv", "yes")] }).Rows(From.Races).Count;
        Markup One((Visit V, TvTry T) t) => Markup.Of($"<a href=\"{d.To(t.V.P!)}\" {Draw.Tip(Draw.Name(t.V.P), Say.WhenFull(t.T.At), Say.Cap(t.T.Worked ? "It worked" : TvWords.Failure(t.T.Why, t.V.Edition)), $"{BookLoader.EditionName(t.V.Edition)}{(t.T.Link != null ? ", " + TvWords.Link(t.T.Link) : "")}")} aria-label=\"{Draw.Name(t.V.P)}, {Say.WhenFull(t.T.At)}: {(t.T.Worked ? "it worked" : "it did not work")}\">{(t.T.Worked ? Draw.Mark() : Draw.Mark("x", "var(--bad)"))}</a>");
        var picture = dots ? Markup.Of($"<div class=\"tv-d\">{tries.Select(One)}</div>") : Markup.Of($"<div class=\"tv-b\"><i style=\"flex:{worked}\"></i>{(not > 0 ? Markup.Of($"<i class=\"bad\" style=\"flex:{not}\"></i>") : null)}</div>");
        Markup By(string name, Func<(Visit V, TvTry T), string> of)
        {
            var all = tries.GroupBy(of).Select(g => (g.Key, N: g.Count(), Ok: g.Count(t => t.T.Worked))).OrderByDescending(g => g.N).ToList(); double max = all.Max(g => g.N);
            return Markup.Of($"<section><h2>{name}</h2>{all.Select(g => Markup.Of($"<div class=\"tv-w\"><span class=\"nm\">{g.Key}</span><span class=\"n\"><b>{Say.Num(g.Ok)}</b> of {Say.Num(g.N)}</span><span class=\"tv-b\" style=\"width:{g.N / max * 100}%\">{(g.Ok > 0 ? Markup.Of($"<i style=\"flex:{g.Ok}\"></i>") : null)}{(g.Ok < g.N ? Markup.Of($"<i class=\"bad\" style=\"flex:{g.N - g.Ok}\"></i>") : null)}</span></div>"))}</section>");
        }
        var failed = tries.Where(t => !t.T.Worked).GroupBy(t => TvWords.Failure(t.T.Why, t.V.Edition)).OrderByDescending(g => g.Count()).ToList();
        var why = failed.Count == 0 ? null : Markup.Of($"<section><h2>Why it did not</h2>{failed.Select(g => Markup.Of($"<div class=\"tv-r\"><span class=\"nm\">{Say.Cap(g.Key)}</span><span class=\"m s\">{Whose(d, [.. g.Select(t => t.V.P!).Distinct()])}</span><b class=\"n\">{Say.Num(g.Count())}</b></div>"))}</section>");
        return Markup.Of($"<div class=\"tv\"><section><h2>Tries</h2>{picture}<div class=\"key\"><span><i class=\"d\"></i><b class=\"n\">{Say.Num(worked)}</b> worked</span>{(not > 0 ? Markup.Of($"<span><i class=\"d {(dots ? "x" : "")}\" style=\"--c:var(--bad)\"></i><b class=\"n\">{Say.Num(not)}</b> did not</span>") : null)}</div><p class=\"m s\">By {Say.People(people)}{(raced > 0 ? Markup.Of($", with <a class=\"lk\" href=\"{d.Ask.Go(Place.Racing, "all", [.. v.F.Where(f => Dims.Fits(Kind.Races, f.Key)), new("tv", "yes")])}\">{Say.Races(raced)} on the TV</a>") : null)}</p></section>{why}{By("App", t => t.V.Edition == null ? "Not known" : BookLoader.EditionName(t.V.Edition))}{By("Connection", t => t.T.Link is { } l ? TvWords.Link(l) : "Not known")}</div>");
    }
    static Markup Whose(Screen d, IReadOnlyList<Person> people) => people.Count > 2 ? Markup.Of($"{Say.People(people.Count)}") : Say.List(people.Select(p => Draw.NameLink(d, p)));
    /// <summary>Problems that a TV has nothing to do with, and that happened on one as well.</summary>
    static Markup Also(View v)
    {
        var some = ProblemsPlace.Hits(v.Scope).Where(h => !ProblemsPlace.AlwaysTv(h.P)).Select(h => (h, All: v.You || h.OnlyYou ? h.P.Reports.Count : h.P.Reports.Count(r => r.P is not { You: true }))).OrderByDescending(x => x.h.Times).ToList();
        return some.Count == 0 ? Markup.Empty : Markup.Of($"<section class=\"dg\"><header><h2>Also away from a TV</h2></header><div class=\"tv-also\">{some.Select(x => Markup.Of($"<div class=\"tv-r\"><span class=\"nm\"><a class=\"lk\" href=\"{v.Screen.To(x.h.P)}\">{x.h.P.Title}</a></span><span class=\"m s\">{Say.Cap(ProblemsPlace.OnText(x.h.P) ?? "")}</span><span class=\"n\"><b>{Say.Num(x.h.Times)}</b> of {Say.Num(x.All)} on a TV</span></div>"))}</div></section>");
    }
}
