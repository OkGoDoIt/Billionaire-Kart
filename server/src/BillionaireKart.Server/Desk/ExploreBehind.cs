namespace BillionaireKart.Server.Desk;

/// <summary>What is behind a picture, or behind one value of it: the people, the races, or the problems themselves, and the ways on from there.</summary>
public static class Behind
{
    /// <summary>One step closer: from a country to its cities, from a day to its hours.</summary>
    static readonly Dictionary<string, string> Closer = new()
    {
        ["day"] = "hour", ["week"] = "day", ["hour"] = "weekday", ["weekday"] = "hour", ["where"] = "city", ["city"] = "who", ["language"] = "where", ["came"] = "where", ["landed"] = "came", ["back"] = "where", ["far"] = "where", ["first"] = "far", ["days"] = "where", ["many"] = "where", ["who"] = "day",
        ["on"] = "model", ["model"] = "system", ["system"] = "app", ["app"] = "version", ["version"] = "model", ["beta"] = "version", ["release"] = "kind", ["load"] = "model", ["connection"] = "provider", ["provider"] = "where",
        ["track"] = "spot", ["racer"] = "track", ["skill"] = "track", ["cc"] = "track", ["end"] = "track", ["place"] = "track", ["spot"] = "track", ["online"] = "track", ["mode"] = "track", ["controls"] = "track", ["tv"] = "model", ["humans"] = "track", ["kind"] = "problem", ["problem"] = "model", ["place_on"] = "model",
    };
    static string Next(Ask ask, Shown a)
    {
        bool Fits(string k) => k != a.By && Sense.Goes(a.M, k) && ask[k] == null && !(k == "day" && (a.By == "day" || Span.Of(ask.In).IsOneDay));
        return new[] { Closer.GetValueOrDefault(a.By, "day"), a.Measure.From switch { From.Reports => "kind", From.Races => "track", _ => "model" }, "day", "where" }.FirstOrDefault(Fits) ?? "hour";
    }

    /// <summary>Behind the value that was pressed.</summary>
    public static Markup Chosen(Screen d, Shown a, Slot it, Slot? part)
    {
        var fig = part ?? it; var ask = d.Ask with { Id = null, Sort = null, As = null };
        // a day is a period, and everything else a filter. Who brought somebody is only looked at.
        Ask In(Ask x, string dim, string key) => dim switch { "day" => x with { In = key }, "week" => Dims.DayOf(key) is { } w ? x with { In = Span.Key2(w, w.AddDays(6)) } : x, "by" => x, _ => x.With(dim, key) };
        var narrow = In(ask, a.By, it.Key); if (part != null) narrow = In(narrow, a.And!, part.Key); var next = Next(narrow, a); bool can = a.By != "by" && (part == null || a.And != "by");
        var (rows, _) = Rows(d, a, fig.Rows, 8, Span.Of(narrow.In).IsOneDay); var list = can ? ListOf(a, narrow) : null;
        var others = part == null && a.By is not ("day" or "week" or "by" or "who") && Compare.With(d, a.Measure.From == From.Races ? Place.Racing : Place.People, narrow, a.By) is { } pair && a.Measure.From != From.Reports ? pair : null; var own = PageOf(d, a.By, it.Key);
        return Markup.Of($"""
            <section class="bh" data-view><header><h2>{it.Label}{(part != null ? $", {part.Label}" : "")} <span class="m n">{Said(a.Measure, fig.F)}</span></h2><a class="ib" href="{d.Ask with { Id = null }}" data-close aria-label="Close" title="Close (Esc)">{Draw.Icon("close")}</a></header>{rows}
            <div class="acts">{(can ? Markup.Of($"<a class=\"btn\" href=\"{ExplorePlace.To(narrow, a.M, next)}\">See it by {ExplorePlace.Low(Dims.All[next])}</a>") : null)}{(own != null ? Markup.Of($"<a class=\"btn\" href=\"{own.Value.To}\">{own.Value.Text}</a>") : null)}{(list != null ? Markup.Of($"<a class=\"btn\" href=\"{list}\">Open the list</a>") : null)}{(others != null ? Markup.Of($"<a class=\"btn\" href=\"{others}\">Compare with the others</a>") : null)}{(part == null && can && a.By is not ("day" or "week") ? Markup.Of($"<a class=\"btn\" href=\"{Without(d.Ask with { Id = null }, a.D, it.Key)}\">Leave it out</a>") : null)}</div></section>
            """);
    }
    /// <summary>The figure with what it is of: "19 people", "Finished: 86% of 37 races".</summary>
    static string Said(Measure m, Figure f)
    {
        int n = (int)(f.V ?? 0); string Folk(string more) => Say.People(n) + more; var said = Measures.Write(m, f);
        return m.Key switch { "people" or "found" => Folk(""), "fresh" => Say.Many(n, "new person", "new people"), "back" => Folk(" came back"), "racers" => Folk(" raced"), "hurt" => Folk(" affected"), "visits" => Say.Many(n, "visit"), "races" => Say.Races(n), "meets" => Say.Many(n, "online race"), "reports" => Say.Many(n, "fault"),
            _ when f.N == 0 => "nothing on record", _ when m.Unit == Unit.Share => $"{m.Name}: {said}{(f.N >= Say.EnoughForShare ? $" of {Say.Num(f.N)}" : "")} {m.Cases(f.N)}", _ => $"{m.Name}: {said}, {Say.Num(f.N)} {m.Cases(f.N)}" };
    }
    /// <summary>Behind all of it, below the table.</summary>
    public static Markup All(Screen d, Shown a, Counted c)
    {
        if (a.By == "who" && a.Measure.From == From.Visits) return Markup.Empty;   // the picture has the people themselves
        var (rows, n) = Rows(d, a, c.Rows, 12, d.View.Span.IsOneDay); if (n == 0) return Markup.Empty; var list = ListOf(a, d.Ask with { Id = null, Sort = null, As = null });
        return Markup.Of($"<section class=\"bh-all\"><header><h2>Behind it</h2>{(list != null ? Markup.Of($"<a class=\"quiet\" href=\"{list}\">Open the list</a>") : null)}</header>{rows}</section>");
    }

    /// <summary>All others but this one: beside those that are left out already, or no longer among the chosen ones.</summary>
    static Ask Without(Ask ask, Dim d, string key)
    {
        if (ask[d.Key] is not { } was) return ask.With(d.Key, Dims.Join(d, [key], true)); var (not, any) = Dims.Want(d, was); return ask.With(d.Key, not ? Dims.Join(d, [.. any, key], true) : any.Length > 1 ? Dims.Join(d, any.Where(x => x != key), false) : Dims.Join(d, [key], true));
    }
    static (Ask To, string Text)? PageOf(Screen d, string by, string key) => by switch
    {
        "who" or "by" => d.Book.Find(key) is { } p ? (d.To(p), "Open their page") : null, "track" => (d.ToTrack(key), "Open the track"), "model" => (d.ToDevice(key), "Open the device"), "release" => d.Book.Releases.FirstOrDefault(r => r.Key == key) is { } r ? (d.To(r), "Open the release") : null,
        "problem" => d.Book.Problems.FirstOrDefault(p => p.Id.ToString(System.Globalization.CultureInfo.InvariantCulture) == key) is { } t ? (d.To(t), "Open the problem") : null, _ => null,
    };
    /// <summary>The list in another place that holds the same things, where there is one: every filter has to mean something there.</summary>
    static Ask? ListOf(Shown a, Ask ask)
    {
        var (place, kind, list, dim, only) = a.M switch
        {
            "people" or "visits" or "minutes" or "stay" or "load" or "found" => (Place.People, Kind.People, "all", "", ""), "fresh" => (Place.People, Kind.People, "new", "", ""), "back" => (Place.People, Kind.People, "back", "", ""), "crashed" => (Place.People, Kind.People, "all", "kind", "crash"), "racers" => (Place.People, Kind.People, "all", "far", $"{Dims.Started}|{Dims.FinishedOne}|{Dims.Again}"),
            "meets" => (Place.Racing, Kind.Online, "online", "", ""), "finished" => (Place.Racing, Kind.Races, "all", "end", "finished"), "early" => (Place.Racing, Kind.Races, "all", "end", "quit|closed"), "won" => (Place.Racing, Kind.Races, "all", "place", "1"), "reports" or "hurt" => (Place.Problems, Kind.Problems, "current", "", ""), _ => (Place.Racing, Kind.Races, "all", "", ""),
        };
        if (ask.F.Any(f => !Dims.Fits(kind, f.Key))) return null; var to = ask.Go(place, list, ask.F); if (a.M == "fresh" && ask.In == null) to = to with { In = "all" }; return dim.Length > 0 && ask[dim] == null ? to.With(dim, only) : to;
    }

    // ---- the things themselves ----
    static (Markup Rows, int N) Rows(Screen d, Shown a, IReadOnlyList<Fact> rows, int most, bool oneDay) => a.M == "reports" ? Problems(d, rows, most) : a.Measure.From == From.Races && a.M != "racers" ? Races(d, a, rows.Cast<RaceRun>(), most, oneDay) : People(d, a.M, rows, most, oneDay);
    /// <summary>On one day the day says nothing.</summary>
    static string When(DateTimeOffset t, bool oneDay) => oneDay ? Say.Time(t) : Say.When(t);
    static (Markup, int) List(IEnumerable<Markup> rows, int n, int most, string cls) => (Markup.Of($"<div class=\"{cls}\">{rows}</div>{(n > most ? Markup.Of($"<p class=\"m s bh-more\">And {Say.Num(n - most)} more</p>") : n == 0 ? Markup.Of($"<p class=\"m bh-more\">Nobody</p>") : null)}"), n);

    /// <summary>The ones that the figure is about: of "Ended early 4 of 12" the four.</summary>
    static (Markup, int) Races(Screen d, Shown a, IEnumerable<RaceRun> rows, int most, bool oneDay)
    {
        var all = (a.M switch
        {
            "finished" => rows.Where(r => r.Finished), "early" => rows.Where(r => r.Early), "won" => rows.Where(r => r.Place == 1), "again" => rows.Where(r => r.Next != null), "slow" => rows.Where(r => r.Fps < 30), "meets" => rows.Where(r => r.Meet != null).DistinctBy(r => r.Meet),
            "fps" => rows.Where(r => r.Fps != null), "time" => rows.Where(r => r.Seconds != null), "place" => rows.Where(r => r.Place != null), _ => rows,
        }).OrderByDescending(r => r.At).ToList();
        all = a.M switch { "fps" or "slow" => [.. all.OrderBy(r => r.Fps)], "time" => [.. all.OrderBy(r => r.Seconds)], "place" => [.. all.OrderBy(r => r.Place)], _ => all }; if (all.Count == 0) return (Markup.Of($"<p class=\"m bh-more\">None of these races</p>"), 0);
        return List(all.Take(most).Select(r => a.M == "meets" && r.Meet is { } m
            ? Markup.Of($"<a class=\"rr who\" href=\"{d.To(m)}\">{Draw.Face(m.Runs[0].P, 26, flag: false)}<span><span class=\"nm\">{Say.List(m.Runs.Take(4).Select((x, i) => Draw.Name(x.P, i == 0)).Concat(m.Runs.Count > 4 ? [$"{Say.Num(m.Runs.Count - 4)} more"] : []))}</span> <span class=\"m s\">{Draw.Track(m.Track)}</span></span><span class=\"r m s\">{When(m.At, oneDay)}</span></a>")
            : Markup.Of($"<a class=\"rr who\" href=\"{d.To(r)}\">{Draw.Face(r.P, 26, flag: false)}<span><span class=\"nm\">{Draw.Name(r.P)}</span> <span class=\"m s\">{(a.By == "track" ? "" : Draw.Track(r.Track) + ", ")}{(a.M == "time" && r.Seconds is double s ? Say.Lap(s) : Draw.Ended(r))}{(a.M is "fps" or "slow" && r.Fps is double f ? $", {Say.Num(Math.Round(f))} frames a second" : "")}</span></span><span class=\"r m s\">{When(r.At, oneDay)}</span></a>")), all.Count, most, "bh-l");
    }
    static (Markup, int) People(Screen d, string m, IReadOnlyList<Fact> rows, int most, bool oneDay)
    {
        var of = rows.Where(r => r.P != null && m switch { "fresh" => r.Day == r.P.FirstPlayed, "back" => r.Day > r.P.FirstPlayed, "crashed" => ((Visit)r).Reports.Any(Measures.Crash), "load" => ((Visit)r).Load != null, _ => true }).GroupBy(r => r.P!).Select(g => (P: g.Key, All: g.ToList(), Last: g.Max(r => r is Visit v ? v.Last : r.At)));
        double Much((Person P, List<Fact> All, DateTimeOffset Last) x) => m switch { "minutes" => x.All.Sum(r => ((Visit)r).Minutes), "stay" => x.All.Max(r => ((Visit)r).Minutes), "load" => x.All.Max(r => ((Visit)r).Load ?? 0), "visits" or "crashed" or "racers" or "hurt" => x.All.Count, _ => 0 };
        string Amount((Person P, List<Fact> All, DateTimeOffset Last) x) => m switch { "minutes" or "stay" or "load" => Measures.Write(Measures.All[m], new(Much(x), 1)), "visits" => Say.Many(x.All.Count, "visit"), "crashed" => $"crashed {Say.Times(x.All.Count)}", "racers" => Say.Races(x.All.Count), "hurt" => Say.Times(x.All.Count), _ => x.P.Here && x.Last == x.P.Last ? "now" : When(x.Last, oneDay) };
        var all = of.OrderByDescending(Much).ThenByDescending(x => x.Last).ToList(); return List(all.Take(most).Select(x => Draw.PersonRow(d, x.P, right: Markup.Of($"{Amount(x)}"))), all.Count, most, "fkl bh-p");
    }
    static (Markup, int) Problems(Screen d, IReadOnlyList<Fact> rows, int most)
    {
        var all = rows.Cast<Report>().GroupBy(r => r.Problem).OrderByDescending(g => g.Count()).ThenByDescending(g => g.Key.Last).ToList();
        return List(all.Take(most).Select(g => { int people = g.Select(r => r.P).OfType<Person>().Distinct().Count(); return Markup.Of($"<a class=\"rr of-kind\" href=\"{d.To(g.Key)}\">{Glyphs.Of(d.Book, "kind", g.Key.Group)}<span class=\"nm\">{g.Key.Title}</span><span class=\"r m s\">{Say.Times(g.Count())}{(people > 0 ? ", " + Say.People(people) : "")}</span></a>"); }), all.Count, most, "bh-l");
    }
}
