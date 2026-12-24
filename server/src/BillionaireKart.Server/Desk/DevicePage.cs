using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>The pages of a part of all visits: one device, or one release. They ask the same questions, in the period and as the list they are opened from is narrowed.</summary>
static class PartPage
{
    static readonly string[] Figures = ["visits", "people", "races", "fps", "load", "crashed"];
    public static IReadOnlyList<KeyValuePair<string, string>> F(View v, string key, string value) => [.. v.F.Where(f => f.Key != key), new(key, value)];
    public static Scope Of(View v, IReadOnlyList<KeyValuePair<string, string>> f) => new(v.Book, v.Span, f, v.You);
    /// <summary>"Visits in the United States today", below the title, as soon as the page is not about everything.</summary>
    public static Markup Narrowed(View v, string own) => v.Phrase(Noun.Visits, own) is var how && how.IsEmpty && v.Span.IsAll ? Markup.Empty : Markup.Of($"<p class=\"pb-is\">Visits{how}{(v.Span.IsAll ? "" : v.When)}</p>");
    static Ask Explore(View v, IReadOnlyList<KeyValuePair<string, string>> f, string m, string by) => v.Ask.Go(Place.Explore, "own", f) with { M = m, By = by };

    /// <summary>The figures, with the same of something else below them.</summary>
    public static Markup Tiles(View v, IReadOnlyList<KeyValuePair<string, string>> f, IReadOnlyList<KeyValuePair<string, string>>? beside, string name)
    {
        var own = Of(v, f); var other = beside != null ? Of(v, beside) : null;
        return Markup.Of($"<div class=\"fgs tiles\">{Figures.Select(k =>
        {
            var m = Measures.All[k]; var x = own.Total(k); var o = m.Unit == Unit.Count ? null : other?.Total(k); if (x.N == 0 && m.Unit != Unit.Count) return Markup.Empty; var note = k == "crashed" && Say.Share(x.Hit ?? 0, x.N).Length > 0 ? $"{Say.Num(x.Hit ?? 0)} of {Say.Num(x.N)}" : k == "fps" ? "Slow: " + Measures.Write(Measures.All["slow"], own.Total("slow")) : null;
            return Markup.Of($"<a class=\"fg\" href=\"{Explore(v, f, k, "day")}\" data-k=\"tl-{k}\"><b class=\"n\">{Measures.Write(m, x)}</b><span>{m.Name}</span>{(note != null ? Markup.Of($"<span class=\"o n\">{note}</span>") : null)}{(o is { N: > 0 } y ? Markup.Of($"<span class=\"o n\">{name}: {Measures.Write(m, y)}</span>") : null)}</a>");
        })}</div>");
    }
    public static Markup Card(View v, string name, string key, IReadOnlyList<KeyValuePair<string, string>> f, Func<string, Ask>? to = null, string m = "people")
    {
        var c = Of(v, f).Count(m, key); c = c with { Items = [.. c.Items.Where(i => i.F.N > 0)] }; if (c.Items.Count == 0) return Markup.Empty;
        return Markup.Of($"<section class=\"bd-c\"><header><h2>{name}</h2><span class=\"m s\">{(m == "fps" ? "" : Measures.All[m].Name)}</span></header>{Charts.Rows(v.Book, c, new(to ?? (x => v.Ask.Go(Place.People, "all", [.. f, new(key, x)]))), 6, Markup.Of($"<a class=\"br-more\" href=\"{Explore(v, f, m, key)}\" data-k=\"more-{key}\">All {Say.Num(c.Items.Count)}</a>"))}</section>");
    }
    public static Func<string, Ask> Races(View v, IReadOnlyList<KeyValuePair<string, string>> f, string key) => x => v.Ask.Go(Place.Racing, "all", [.. f, new(key, x)]);

    /// <summary>What went wrong there: every problem with how often it was there.</summary>
    public static Markup Broke(View v, IReadOnlyList<KeyValuePair<string, string>> f, Func<Hit, Markup?>? tag = null)
    {
        const int Most = 12; var d = v.Screen; var all = ProblemsPlace.Hits(Of(v, f)).OrderByDescending(h => tag?.Invoke(h) != null).ThenByDescending(h => h.Times).ThenByDescending(h => h.Last).ToList(); if (all.Count == 0) return Markup.Raw("<p class=\"m\">Nothing</p>");
        return Markup.Of($"<div class=\"two\">{all.Take(Most).Select(h => ProblemPage.HitLine(d, h, Say.DayName(h.Last), tag?.Invoke(h)))}</div>{(all.Count > Most ? Markup.Of($"<details class=\"more\" id=\"broke-more\"><summary>{Say.Num(all.Count - Most)} more</summary><div class=\"two\">{all.Skip(Most).Select(h => ProblemPage.HitLine(d, h, Say.DayName(h.Last), tag?.Invoke(h)))}</div></details>") : null)}");
    }
    /// <summary>The people there, whoever raced most first.</summary>
    public static Markup Played(View v, IReadOnlyList<KeyValuePair<string, string>> f)
    {
        const int Most = 10; var fps = Measures.All["fps"]; var all = Of(v, f).Rows(From.Visits).Cast<Visit>().GroupBy(x => x.P!).Select(g => (P: g.Key, N: g.Count(), Races: g.SelectMany(x => x.Races).ToList(), Last: g.Max(x => x.Last))).OrderByDescending(x => x.Races.Count).ThenByDescending(x => x.Last).ToList();
        string Right((Person P, int N, List<RaceRun> Races, DateTimeOffset Last) x) { if (x.Races.Count == 0) return Say.Many(x.N, "visit"); var s = fps.Of(x.Races); return Say.Races(RaceRun.Races(x.Races)) + (s.N > 0 ? $", {Measures.Write(fps, s)} frames a second" : ""); }
        return all.Count == 0 ? Markup.Empty : Markup.Of($"<div class=\"fkl two\">{all.Take(Most).Select(x => Draw.PersonRow(v.Screen, x.P, Markup.Of($"{Draw.Spot(x.P)}"), Markup.Of($"{Right(x)}")))}</div>{(all.Count > Most ? Markup.Of($"<a class=\"br-more\" href=\"{v.Ask.Go(Place.People, "all", f)}\" data-k=\"who-more\">All {Say.Num(all.Count)}</a>") : null)}");
    }
}

/// <summary>One device: who plays on it, how smoothly, and what goes wrong there.</summary>
public static class DevicePage
{
    static string KindName(string k) => k switch { "phone" => "Phone", "tablet" => "Tablet", "tv" => "TV", _ => "Computer" };
    public static Page? Of(View v, string id)
    {
        var d = v.Screen; var visits = d.Book.Visits.Where(x => x.Model == id).ToList(); var reports = d.Book.Reports.Where(r => r.Model == id).ToList(); if (visits.Count == 0 && reports.Count == 0) return null;
        var f = PartPage.F(v, "model", id); var own = PartPage.Of(v, f); bool counted = own.Rows(From.Everything).Count > 0; var kind = visits.Count > 0 ? KindName(visits[^1].Kind) : "Device";
        var top = Markup.Of($"<div class=\"pb-top\"><div><p class=\"kind\">{kind}</p><h1>{id}</h1>{(counted ? PartPage.Narrowed(v, "model") : null)}</div></div>");
        var none = counted ? null : Markup.Of($"<p class=\"pb-is\">{(visits.Count == 0 ? Markup.Of($"It is not known who used it.") : visits.All(x => x.P!.You) ? Markup.Of($"Only you have used it.") : Markup.Of($"Nobody{v.Phrase(Noun.People, "model")} used it{(v.Span.IsAll ? "" : v.When)}."))}</p>");
        // a browser on an iPhone says only that it is one
        var plain = id is "iPhone" or "iPad" ? Markup.Of($"<p class=\"pb-is\">{(id == "iPhone" ? "Every iPhone" : "Every iPad")} that plays in a browser. Which one it is, only our app knows.</p>") : null;
        var tiles = counted ? PartPage.Tiles(v, f, PartPage.F(v, "model", "!" + id), "Others") + (own.Total("fps").N > 0 ? Speed.Line(own, ProblemPage.PageWidth(d.Room), m => d.Ask with { Id = m, At = null }, id, Speed.Races(own.Rows(From.Races))) : Markup.Empty) : Markup.Empty;
        var cards = Markup.Of($"<div class=\"bd-g\">{PartPage.Card(v, "System", "system", f)}{PartPage.Card(v, "Plays in", "app", f)}{PartPage.Card(v, "App version", "version", f)}{PartPage.Card(v, "Loading time", "load", f)}{PartPage.Card(v, "Frames a second, by track", "track", f, PartPage.Races(v, f, "track"), "fps")}</div>");
        return new(id, Markup.Of($"<div class=\"pb\">{top}{plain}{none}{tiles}{ProblemPage.Section("What broke on it", PartPage.Broke(v, f))}{(counted ? ProblemBoard.Releases(v, r => d.To(r) with { F = [.. f.Where(x => x.Key != "release")] }, f: f) + cards + ProblemPage.Section("Who plays on it", PartPage.Played(v, f)) : null)}</div>"));
    }
}
