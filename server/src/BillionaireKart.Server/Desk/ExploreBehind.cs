namespace BillionaireKart.Server.Desk;

/// <summary>What is behind a picture, or behind one value of it: the people, the races, or the problems themselves, and the ways on from there.</summary>
public static class Behind
{
    /// <summary>One step closer: from a country to its cities, from a day to its hours.</summary>
    static readonly Dictionary<string, string> Closer = new()
    {
        ["day"] = "hour", ["week"] = "day", ["hour"] = "weekday", ["weekday"] = "hour", ["where"] = "city", ["city"] = "who", ["language"] = "where", ["came"] = "where", ["landed"] = "came", ["back"] = "where", ["far"] = "where", ["first"] = "far", ["days"] = "where", ["many"] = "where", ["given"] = "steering", ["who"] = "day",
        ["on"] = "model", ["model"] = "system", ["system"] = "app", ["app"] = "version", ["version"] = "model", ["beta"] = "version", ["release"] = "kind", ["load"] = "model", ["connection"] = "provider", ["provider"] = "where",
        ["track"] = "spot", ["racer"] = "track", ["skill"] = "track", ["cc"] = "track", ["end"] = "track", ["place"] = "track", ["spot"] = "track", ["online"] = "track", ["mode"] = "track", ["controls"] = "track", ["steering"] = "track", ["tv"] = "model", ["humans"] = "track", ["kind"] = "problem", ["problem"] = "model", ["place_on"] = "model",
    };
    static string Next(Ask ask, Shown a)
    {
        bool Fits(string k) => k != a.By && Sense.Goes(a.M, k) && ask[k] == null && !(k == "day" && (a.By == "day" || Span.Of(ask.In).IsOneDay));
        return new[] { Closer.GetValueOrDefault(a.By, "day"), a.Measure.From switch { From.Reports => "kind", From.Races => "track", _ => "model" }, "day", "where" }.FirstOrDefault(Fits) ?? "hour";
    }

    /// <summary>Behind the value that was pressed. Of a column or a bar in parts, what they are stands first.</summary>
    public static Markup Chosen(Screen d, Shown a, Slot it, Slot? part, Counted? once = null)
    {
        var fig = part ?? it; var ask = d.Ask with { Id = null, Sort = null, As = null };
        // a day is a period, and everything else a filter. Who brought somebody is only looked at.
        Ask In(Ask x, string dim, string key) => dim switch { "day" => x with { In = key }, "week" => x with { In = Board.Days(d.View.Span, dim, key) }, "by" => x, _ => x.With(dim, key) };
        var narrow = In(ask, a.By, it.Key); if (part != null) narrow = In(narrow, a.And!, part.Key); var next = Next(narrow, a); bool can = a.By != "by" && (part == null || a.And != "by");
        var (rows, _) = Rows(d, a, fig.Rows, 8, new(d.Book, Span.Of(narrow.In), narrow.F, d.Ask.You)); var lists = can ? ListsOf(d, a, narrow, fig.Rows) : [];
        var others = part == null && a.By is not ("day" or "week" or "by" or "who") && Compare.With(d, a.Measure.From == From.Races ? Place.Racing : Place.People, narrow, a.By) is { } pair && a.Measure.From != From.Reports ? pair : null; var own = PageOf(d, a.By, it.Key);
        return Markup.Of($"""
            <section class="bh" data-view><header><h2>{it.Label}{(part != null ? $", {part.Label}" : "")} <span class="m n">{Said(a.Measure, fig.F)}</span></h2><a class="ib" href="{d.Ask with { Id = null }}" data-close aria-label="Close" title="Close (Esc)">{Draw.Icon("close")}</a></header>{(once != null ? Parts(once, it.Key) : null)}{rows}
            <div class="acts">{(can ? Markup.Of($"<a class=\"btn\" href=\"{ExplorePlace.To(narrow, a.M, next)}\">See it by {ExplorePlace.Low(Dims.All[next])}</a>") : null)}{(own != null ? Markup.Of($"<a class=\"btn\" href=\"{own.Value.To}\">{own.Value.Text}</a>") : null)}{lists.Select(l => Markup.Of($"<a class=\"btn\" href=\"{l.To}\">{l.Text}</a>"))}{(others != null ? Markup.Of($"<a class=\"btn\" href=\"{others}\">Compare with the others</a>") : null)}{(part == null && can && a.By is not ("day" or "week") ? Markup.Of($"<a class=\"btn\" href=\"{Without(d.Ask with { Id = null }, a, it.Key)}\">Leave it out</a>") : null)}</div></section>
            """);
    }
    static Markup Parts(Counted c, string key) => Markup.Of($"<div class=\"key bh-k\">{c.Parts.Select((p, i) => (p, i, N: c.Items.FirstOrDefault(x => x.Key == key)?.Part(p.Key).F.V ?? 0)).Where(x => x.N > 0).Select(x => Markup.Of($"<span>{Draw.Mark("", Colors.Of(c.And!.Key, x.p.Key, x.i))}{x.p.Label} <b class=\"n\">{Say.Num(x.N)}</b></span>"))}</div>");
    /// <summary>The figure with what it is of: "19 people", "Finished: 86% of 37 races".</summary>
    static string Said(Measure m, Figure f)
    {
        int n = (int)(f.V ?? 0); string Folk(string more) => Say.People(n) + more; var said = Measures.Write(m, f);
        return m.Key switch { "people" or "found" => Folk(""), "fresh" => Say.Many(n, "new person", "new people"), "back" => Folk(" came back"), "racers" => Folk(" raced"), "hurt" => Folk(" affected"), "visits" => Say.Many(n, "visit"), "races" => Say.Races(n), "meets" => Say.Many(n, "online race"), "reports" => Say.Many(n, "report"), "problems" => Say.Many(n, "problem"),
            _ when f.N == 0 => "nothing on record", _ when m.Unit == Unit.Share => $"{m.Name}: {said}{(f.N >= Say.EnoughForShare ? $" of {Say.Num(f.N)}" : "")} {m.Cases(f.N)}", _ => $"{m.Name}: {said}, {Say.Num(f.N)} {m.Cases(f.N)}" };
    }
    /// <summary>Behind all of it, below the table.</summary>
    public static Markup All(Screen d, Shown a, Counted c)
    {
        if (a.By == "who" && a.Measure.From == From.Visits) return Markup.Empty;   // the picture has the people themselves
        // only what is in the picture: a race that was not finished has no place in the one by places
        var shown = c.Rows.Where(r => d.View.Scope.Has(a.D, r)).ToList(); var (rows, n) = Rows(d, a, shown, 12, d.View.Scope); if (n == 0) return Markup.Empty; var lists = shown.Count == c.Rows.Count ? ListsOf(d, a, d.Ask with { Id = null, Sort = null, As = null }, c.Rows) : [];
        return Markup.Of($"<section class=\"bh-all\"><header><h2>Behind it</h2>{lists.Select(l => Markup.Of($"<a class=\"quiet\" href=\"{l.To}\">{l.Text}</a>"))}</header>{rows}</section>");
    }

    /// <summary>All others but this one: beside those that are left out already, or no longer among the chosen ones.</summary>
    static Ask Without(Ask ask, Shown a, string key)
    {
        var d = a.D; if (d.Key == "far" && a.M == "found" && ask["far"] == null) return ask.With("far", Dims.Join(d, Dims.Steps.Where(s => s != key), false));   // with those who only saw the website
        if (ask[d.Key] is not { } was) return ask.With(d.Key, Dims.Join(d, [key], true)); var (not, any) = Dims.Want(d, was); return ask.With(d.Key, not ? Dims.Join(d, [.. any, key], true) : any.Length > 1 ? Dims.Join(d, any.Where(x => x != key), false) : Dims.Join(d, [key], true));
    }
    static (Ask To, string Text)? PageOf(Screen d, string by, string key) => by switch
    {
        "who" or "by" => d.Book.Find(key) is { } p ? (d.To(p), "Open their page") : null, "track" => (d.ToTrack(key), "Open the track"), "model" => (d.ToDevice(key), "Open the device"), "release" => d.Book.Releases.FirstOrDefault(r => r.Key == key) is { } r ? (d.To(r), "Open the release") : null,
        "problem" => d.Book.Problems.FirstOrDefault(p => p.Id.ToString(System.Globalization.CultureInfo.InvariantCulture) == key) is { } t ? (d.To(t), "Open the problem") : null, _ => null,
    };
    /// <summary>The list in another place that holds the same things, where there is one: every filter has to mean something there, and what the figure itself asks for has to be one.
    /// Problems have two, as what is fixed stands apart from what is open.</summary>
    static IReadOnlyList<(Ask To, string Text)> ListsOf(Screen d, Shown a, Ask ask, IReadOnlyList<Fact> rows)
    {
        var (place, list, dim, only) = a.M switch
        {
            "people" or "visits" or "minutes" or "stay" => (Place.People, "all", "", ""), "found" => (Place.People, "all", "far", Dims.Least(Dims.FoundIt)), "load" => (Place.People, "all", "load", Dims.LoadKnown),
            "fresh" => (Place.People, "all", "back", "new"), "back" => (Place.People, "all", "back", "back"), "crashed" => (Place.People, "all", "kind", "crash"),
            // a visit has the hour at which it began, so races at some hour are only among the races
            "racers" when ask["hour"] == null => (Place.People, "all", "far", Dims.Least(Dims.Started)), "meets" => (Place.Racing, "online", "", ""), "finished" => (Place.Racing, "all", "end", "finished"), "early" => (Place.Racing, "all", "end", Dims.EndedEarly), "won" => (Place.Racing, "all", "place", "1"), "debut" => (Place.Racing, "all", "debut", "first"),
            "reports" or "problems" or "hurt" => (Place.Problems, "current", "", ""), _ => (Place.Racing, "all", "", ""),
        };
        if (place == Place.Problems)
        {
            var state = ask["state"]; var to = ask.With("state", null); if (to.F.Any(f => !Dims.Fits(Kind.Problems, f.Key))) return [];
            (Ask, string)? One(string key, string one, bool open) => rows.Any(r => ((Report)r).Problem.Open == open) && d.CountOf(to.Go(place, key, to.F)) is > 0 and var n ? (to.Go(place, key, to.F), Say.Many(n, one, one.Replace("problem", "problems"))) : null;
            return [.. new[] { One("current", "open problem", true), state is null or Dims.DealtWith ? One("fixed", "problem dealt with", false) : null }.OfType<(Ask, string)>()];
        }
        var kind = Lists.Of(place, list).Kind; if (ask.F.Any(f => !Dims.Fits(kind, f.Key))) return []; var open = ask.Go(place, list, ask.F);
        // how far somebody got is asked of what all other filters leave, so one more filter, or a list of only the races online, would make it another question
        bool far = ask["far"] != null || ask["ever"] != null; if (far && a.M == "meets") return [];
        if (dim.Length > 0)
        {
            // what the figure asks for and what is chosen already, together. A visit without some reports is none that only has others.
            var had = ask[dim]; if (Dims.Both(Dims.All[dim], had, only) is not { } both || dim == "kind" && had?[0] == '!') return []; if (dim != "far" && far && both != had) return []; open = open.With(dim, both);
        }
        return [(open, "Open the list")];
    }

    // ---- the things themselves ----
    static (Markup Rows, int N) Rows(Screen d, Shown a, IReadOnlyList<Fact> rows, int most, Scope of) => a.M == "reports" ? Problems(d, rows, most) : a.Measure.From == From.Races && a.M != "racers" && !a.Measure.Each ? Races(d, a, rows.Cast<RaceRun>(), most, of.Span.IsOneDay) : People(d, a.M, rows, most, of);
    /// <summary>On one day the day says nothing.</summary>
    static string When(DateTimeOffset t, bool oneDay) => oneDay ? Say.Time(t) : Say.When(t);
    static (Markup, int) List(IEnumerable<Markup> rows, int n, int most, string cls) => (Markup.Of($"<div class=\"{cls}\">{rows}</div>{(n > most ? Markup.Of($"<p class=\"m s bh-more\">And {Say.Num(n - most)} more</p>") : n == 0 ? Markup.Of($"<p class=\"m bh-more\">Nobody</p>") : null)}"), n);

    /// <summary>The ones that the figure is about: of "Ended early 4 of 12" the four.</summary>
    static (Markup, int) Races(Screen d, Shown a, IEnumerable<RaceRun> rows, int most, bool oneDay)
    {
        var all = (a.M switch
        {
            "finished" => rows.Where(r => r.Finished), "early" => rows.Where(r => r.Early), "won" => rows.Where(r => r.Place == 1), "debut" => rows.Where(r => r is { First: true, Finished: true }), "again" => rows.Where(r => r.Next != null), "slow" => rows.Where(r => r.Fps < Measures.SlowFps), "meets" => rows.Where(r => r.Meet != null).DistinctBy(r => r.Meet),
            "fps" => rows.Where(r => r.Fps != null), "time" => rows.Where(r => r.Seconds != null), "place" => rows.Where(r => r.Place != null), "walls" => rows.Where(r => r is { Finished: true, Walls: not null }), "falls" => rows.Where(r => r is { Finished: true, Falls: not null }), _ => rows,
        }).OrderByDescending(r => r.At).ToList(); if (a.M == "races") all = [.. all.DistinctBy(r => r.Race)];
        all = a.M switch { "fps" or "slow" => [.. all.OrderBy(r => r.Fps)], "time" => [.. all.OrderBy(r => r.Seconds)], "place" => [.. all.OrderBy(r => r.Place)], "walls" => [.. all.OrderByDescending(r => r.Walls)], "falls" => [.. all.OrderByDescending(r => r.Falls)], _ => all }; if (all.Count == 0) return (Markup.Of($"<p class=\"m bh-more\">None of these races</p>"), 0);
        return List(all.Take(most).Select(r => (a.M == "meets" || a.M == "races" && r.Meet?.Runs.Count > 1) && r.Meet is { } m
            ? Markup.Of($"<a class=\"rr who\" href=\"{d.To(m)}\">{Draw.Face(m.Runs[0].P, 26, flag: false)}<span><span class=\"nm\">{Say.List(m.Runs.Take(4).Select((x, i) => Draw.Name(x.P, i == 0)).Concat(m.Runs.Count > 4 ? [$"{Say.Num(m.Runs.Count - 4)} more"] : []))}</span> <span class=\"m s\">{Draw.Track(m.Track)}</span></span><span class=\"r m s\">{When(m.At, oneDay)}</span></a>")
            : Markup.Of($"<a class=\"rr who\" href=\"{d.To(r)}\">{Draw.Face(r.P, 26, flag: false)}<span><span class=\"nm\">{Draw.Name(r.P)}</span> <span class=\"m s\">{(a.By == "track" ? "" : Draw.Track(r.Track) + ", ")}{(a.M == "time" && r.Seconds is double s ? Say.Lap(s) : Draw.Ended(r))}{(a.M is "fps" or "slow" && r.Fps is double f ? $", {Say.Num(Math.Round(f))} frames a second" : a.M == "walls" ? ", " + Say.Many((int)r.Walls!, "wall hit") : a.M == "falls" ? ", " + Say.Many((int)r.Falls!, "fall") : "")}</span></span><span class=\"r m s\">{When(r.At, oneDay)}</span></a>")), all.Count, most, "bh-l");
    }
    static (Markup, int) People(Screen d, string m, IReadOnlyList<Fact> rows, int most, Scope s)
    {
        bool oneDay = s.Span.IsOneDay;
        var of = rows.Where(r => r.P != null && m switch { "fresh" => !((Visit)r).Back, "back" => ((Visit)r).Back, "crashed" => ((Visit)r).Reports.Exists(x => x.Crash), "load" => ((Visit)r).Load != null, "stayed" => r.P!.Days.Count > 1, _ => true }).GroupBy(r => r.P!).Select(g => (P: g.Key, All: g.ToList(), Last: g.Max(r => r is Visit v ? v.Last : r.At)));
        double Much((Person P, List<Fact> All, DateTimeOffset Last) x) => m switch { "minutes" => x.All.Sum(r => s.MinutesOf((Visit)r)), "stay" => x.All.Max(r => ((Visit)r).Minutes), "load" => x.All.Max(r => ((Visit)r).Load ?? 0), "visits" or "crashed" or "racers" or "each" or "hurt" => x.All.Count, "stayed" => x.P.Days.Count, _ => 0 };
        string Amount((Person P, List<Fact> All, DateTimeOffset Last) x) => m switch { "minutes" or "stay" or "load" => Measures.Write(Measures.All[m], new(Much(x), 1)), "visits" => Say.Many(x.All.Count, "visit"), "crashed" => $"crashed {Say.Times(x.All.Count)}", "stayed" => Say.Many(x.P.Days.Count, "day"), "racers" or "each" => Say.Races(RaceRun.Races(x.All.Cast<RaceRun>())), "hurt" => Say.Times(x.All.Count), _ => x.P.Here && x.Last == x.P.Last ? "now" : When(x.Last, oneDay) };
        var all = of.OrderByDescending(Much).ThenByDescending(x => x.Last).ToList(); return List(all.Take(most).Select(x => Draw.PersonRow(d, x.P, right: Markup.Of($"{Amount(x)}"))), all.Count, most, "fkl bh-p");
    }
    static (Markup, int) Problems(Screen d, IReadOnlyList<Fact> rows, int most)
    {
        var all = rows.Cast<Report>().GroupBy(r => r.Problem).OrderByDescending(g => g.Count()).ThenByDescending(g => g.Key.Last).ToList();
        return List(all.Take(most).Select(g => { int people = g.Select(r => r.P).OfType<Person>().Distinct().Count(); return Markup.Of($"<a class=\"rr of-kind\" href=\"{d.To(g.Key)}\">{Glyphs.Of(d.Book, "kind", g.Key.Group)}<span class=\"nm\">{g.Key.Title}</span><span class=\"r m s\">{Say.Times(g.Count())}{(people > 0 ? ", " + Say.People(people) : "")}</span></a>"); }), all.Count, most, "bh-l");
    }
}
