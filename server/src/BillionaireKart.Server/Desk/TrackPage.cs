using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>One track, or one racer: every race there or with them, narrowed as the open list is, counted and shown in the ways that say something about it.</summary>
public static class TrackPage
{
    sealed record About(View V, Screen D, string Dim, string Id, string Name, Scope Scope, List<RaceRun> Runs)
    {
        /// <summary>How many races these starts were.</summary>
        public int Races { get; } = RaceRun.Races(Runs);
        /// <summary>What the page is narrowed to besides the thing itself, which its links keep.</summary>
        public IEnumerable<KeyValuePair<string, string>> F => V.F.Where(f => f.Key != Dim);
        public Ask To(string list, params (string Dim, string Value)[] more) => D.Ask.Go(Place.Racing, list, [new(Dim, Id), .. F.Where(f => more.All(m => m.Dim != f.Key)), .. more.Select(m => KeyValuePair.Create(m.Dim, m.Value))]);
        public Markup More(string list, string text) => Markup.Of($"<p class=\"s more\"><a class=\"lk\" href=\"{To(list)}\">{text}</a></p>");
    }
    static About Make(View v, string dim, string id, string name)
    {
        // the open list may hold only a part of all races (those that ended early), and this page is about all of them
        var scope = new Scope(v.Book, v.Span, [.. v.F.Where(f => f.Key != dim), new(dim, id)], v.You);
        return new(v, v.Screen, dim, id, name, scope, [.. scope.Rows(From.Races).Cast<RaceRun>().OrderByDescending(r => r.At)]);
    }

    public static Page? Of(View v, string id)
    {
        if (id.Contains('|') || id.StartsWith('!') || !Names.IsTrack(id) && !v.Book.Keep("tracks", () => v.Book.Races.Select(r => r.Track).OfType<string>().ToHashSet()).Contains(id)) return null;
        var a = Make(v, "track", id, Names.Track(id)); var d = v.Screen; var picture = Names.IsTrack(id) ? Draw.TrackPicture(id, "tp") : Markup.Empty;
        if (a.Runs.Count == 0) return new(a.Name, Markup.Of($"{Head(a, picture, "Track")}{Problems(a) switch { { IsEmpty: false } p => Markup.Of($"<div class=\"secs\">{RacePage.Sec("Problems", p)}</div>"), _ => null }}"));
        var lost = a.Runs.Where(r => r.Early).ToList();
        return new(a.Name, Markup.Of($"""
            {Head(a, picture, "Track")}<p class="lead">{Lead(a, lost)}</p>{Figures(a)}
            <div class="secs">{(lost.Count > 0 ? RacePage.Sec("Where", Charts.Laps(a.Scope.Count("races", "spot"), new Press(x => a.To("left", ("spot", x))))) : null)}{RacePage.Sec("Who stopped", Stopped(a, lost))}{RacePage.Sec("How it ends", Endings(a))}{RacePage.Sec("How hard", Hard(a))}{RacePage.Sec("Best times", Best(a))}{RacePage.Sec("Who races it", Who(a))}{RacePage.Sec("Latest", Latest(a, "All races here"))}{RacePage.Sec("Problems", Problems(a))}</div>
            """));
    }

    public static Page? Racer(View v, string id)
    {
        if (!Names.IsRacer(id) && !v.Book.Races.Any(r => r.Racer == id)) return null; var a = Make(v, "racer", id, Names.Racer(id)); var picture = Names.IsRacer(id) ? Draw.RacerPicture(id, "racer") : Markup.Empty;
        if (a.Runs.Count == 0) return new(a.Name, Head(a, picture, "Racer")); var lost = a.Runs.Where(r => r.Early).ToList();
        var beside = new Scope(v.Book, v.Span, [.. a.F], v.You).Count("races", "racer"); var all = beside.Items; int at = all.TakeWhile(i => i.Key != id).Count(), same = all.Count(i => i.F.N == a.Races), over = a.Runs.Count(r => r.Over); var tracks = a.Scope.Count("races", "track");
        return new(a.Name, Markup.Of($"""
            {Head(a, picture, "Racer")}<p class="lead"><b>{(at == 0 && same == 1 ? "The one driven most" : $"{(same > 1 ? "Shares " : "")}{Say.Ordinal(all.Count(i => i.F.N > a.Races) + 1)} place among {all.Count} racers")}</b>, in {Say.Num(a.Races)} of {Say.Races(beside.Total.N)}{Share(a.Races, beside.Total.N)}. {(lost.Count == 0 ? a.Runs.All(r => r.Finished) ? a.Runs.Count == 1 ? "It was finished." : "Every one was finished." : "None ended early." : lost.Count == a.Runs.Count ? lost.Count == 1 ? "It ended early." : "Every one ended early." : $"{Say.Num(lost.Count)} of {Say.Many(over, "start")} ended early.")}</p>{Figures(a)}
            <div class="secs">{RacePage.Sec("Who drives them", Who(a))}{RacePage.Sec("On which track", Charts.Rows(v.Book, tracks, new Press(x => a.To("all", ("track", x))), 13))}{RacePage.Sec("How it ends", Endings(a))}{RacePage.Sec("How hard", Hard(a))}{RacePage.Sec("Latest", Latest(a, "All their races"))}</div>
            """));
    }
    static string Share(int n, int of) => Say.Share(n, of) is { Length: > 0 } s ? $" ({s})" : "";

    static Markup Head(About a, Markup picture, string kind)
    {
        var narrowed = new View(a.D, a.V.List, a.V.Span, [.. a.F], "", a.V.You).Phrase(); var folk = a.Runs.Select(r => r.P).Distinct().Count();
        var under = a.Runs.Count == 0 ? Markup.Of($"Nobody {(a.Dim == "track" ? "raced here" : "drove them")}{narrowed}{(a.V.Span.IsAll ? " yet" : a.V.Span.Tail(a.V.Book.Begins))}.") : Markup.Of($"{Say.Races(a.Races)}{narrowed} by {Say.People(folk)}{(a.V.Span.IsAll ? "" : a.V.Span.Tail(a.V.Book.Begins))}");
        return Markup.Of($"<div class=\"hd {(picture.IsEmpty ? "bare" : a.Dim == "track" ? "pic" : "")}\">{picture}<div><p class=\"kind\">{kind}</p><h1>{a.Name}</h1><p class=\"un\">{under}</p></div></div>");
    }

    static Markup Lead(About a, List<RaceRun> lost)
    {
        int n = a.Runs.Count(r => r.End != "going"), going = a.Runs.Count - n; var rest = new Scope(a.V.Book, a.V.Span, [.. a.F, new("track", "!" + a.Id)], a.V.You).Total("early"); var now = going > 0 ? Markup.Of($" {(going == 1 ? "One is" : $"{Say.Cap(Say.Word(going))} are")} going on now.") : Markup.Empty;
        if (n == 0) return Markup.Of($"<b>{(going == 1 ? "The only race here is" : "All races here are")} going on now.</b>");
        if (lost.Count == 0) return Markup.Of($"<b>{(going > 0 || a.Runs.Any(r => r.End == "restarted") ? "No race ended early here." : n == 1 ? "The one race here was finished." : "Every race here was finished.")}</b>") + now;
        var laps = lost.GroupBy(r => r.Lap).OrderByDescending(g => g.Count()).ThenBy(g => g.Key).ToList(); int top = laps[0].Count(); bool tie = laps.Count > 1 && laps[1].Count() == top;
        var where = tie ? "" : top == lost.Count ? $" {(top == 1 ? "It was" : top == 2 ? "Both were" : "All of them were")} on lap {laps[0].Key}." : $" {Say.Num(top)} of those {(top == 1 ? "was" : "were")} on lap {laps[0].Key}.";
        return Markup.Of($"<b>{(lost.Count == n ? n == 1 ? "The one race here ended early." : n == 2 ? "Both starts here ended early." : $"All {Say.Num(n)} starts here ended early." : $"{Say.Num(lost.Count)} of {Say.Many(n, "start")} ended early{(Say.Share(lost.Count, n) is { Length: > 0 } s ? ", " + s : "")}.")}</b>{where}{(rest.N > 0 ? $" On all other tracks, {Say.Num(rest.Hit ?? 0)} of {Say.Num(rest.N)}{Share(rest.Hit ?? 0, rest.N)}." : "")}") + now;
    }

    /// <summary>The same figures as everywhere, of these races alone. A press shows them over time.</summary>
    static Markup Figures(About a) => Markup.Of($"<div class=\"fgs own\">{new[] { "won", "place", "time", "again", "fps" }.Select(k => (M: Measures.All[k], F: a.Scope.Total(k))).Where(x => x.F.N > 0).Select(x => Markup.Of($"<a class=\"fg\" href=\"{(x.M.Key is "won" or "again" ? a.To("all") with { M = x.M.Key } : a.D.Ask.Go(Place.Explore, "own", [new(a.Dim, a.Id), .. a.F]) with { M = x.M.Key, By = "day" })}\"><b class=\"n\">{Measures.Write(x.M, x.F)}</b><span>{x.M.Name}</span></a>"))}</div>");

    static Markup Stopped(About a, List<RaceRun> lost) => lost.Count == 0 ? Markup.Empty : Markup.Of($"<div class=\"fkl\">{lost.Take(8).Select(r => Markup.Of($"<a class=\"fk\" href=\"{a.D.To(r)}\">{Draw.Face(r.P, 26, flag: false)}<span><span class=\"nm\">{Draw.Name(r.P)}</span> <span class=\"m\">{Draw.Ended(r)}</span></span><span class=\"r m\">{Say.DayName(r.At)}</span></a>"))}</div>{(lost.Count > 8 ? a.More("left", $"All {Say.Num(lost.Count)}") : null)}");

    /// <summary>Finished, started over, gave up, crashed, or closed: a mark for each race, solid where they raced again that day, and columns once there are too many.</summary>
    static Markup Endings(About a)
    {
        string[] ends = ["finished", "restarted", "quit", "crashed", "closed"]; var by = a.Scope.Count("races", "end").Items.ToDictionary(i => i.Key, i => i.Rows.Cast<RaceRun>().ToList()); var of = ends.Select(e => (End: e, All: by.GetValueOrDefault(e) ?? [])).ToList(); int max = Math.Max(1, of.Max(e => e.All.Count)); double width = Math.Min(a.D.Room.Sheet, 712) - 136; int across = Math.Max(1, (int)((width / ends.Length - 10) / 9)); bool asDots = max <= across * 9, open = asDots && of[0].All.Any(r => r.Next == null), solid = asDots && of[0].All.Any(r => r.Next != null);
        return Markup.Of($"<div class=\"cols one\" role=\"group\">{of.Select(e =>
        {
            int n = e.All.Count, next = e.All.Count(r => r.Next != null); var color = e.End switch { "finished" => "var(--accent)", "restarted" => "var(--again)", "quit" => "var(--bad)", "crashed" => "var(--s5)", _ => "var(--edge)" };
            var stack = asDots ? Markup.Of($"<span class=\"stack\">{(e.End == "finished" ? Enumerable.Repeat(Draw.Mark(), next).Concat(Enumerable.Repeat(Draw.Mark("o"), n - next)) : Enumerable.Repeat(Draw.Ending(e.End), n))}</span>")
                : Markup.Of($"<span class=\"stack tall\">{(n > 0 ? Markup.Of($"<i class=\"{(e.End == "finished" ? "" : "hatch")}\" style=\"height:{Math.Max(2, n * 60 / max)}px;--c:{color};background:{color}\"></i>") : null)}</span>");
            return Charts.Link(n > 0 ? a.To("all", ("end", e.End)) : null, Markup.Of($"class=\"col\" {Draw.Tip(Dims.EndWord(e.End), Say.Many(n, "start"), n > 0 ? $"{Say.Num(next)} followed by another that day" : null)} aria-label=\"{Dims.EndWord(e.End)}: {Say.Many(n, "start")}\""), Markup.Of($"<span class=\"up\"><span class=\"q n {(n > 0 ? "" : "zero")}\">{Say.Num(n)}</span>{stack}</span><span class=\"lb\">{Dims.EndWord(e.End)}</span>"));
        })}</div>{(open || solid ? Markup.Of($"<div class=\"key\">{(solid ? Markup.Raw("<span><i class=\"d\"></i>raced again that day</span>") : null)}{(open ? Markup.Raw("<span><i class=\"d o\"></i>last race of the day</span>") : null)}</div>") : null)}");
    }

    /// <summary>Against each kind of AI racers, with the same figures as everywhere.</summary>
    static Markup Hard(About a)
    {
        var by = a.Scope.Count("races", "skill").Items.Where(i => i.Rows.Count > 0).ToList(); if (by.Count == 0) return Markup.Empty;
        return Markup.Of($"<table class=\"tb hard\"><tr><th>AI racers</th><th>Races</th><th>Won</th><th>Ended early</th><th>Average place</th></tr>{by.Select(i => { var place = Measures.All["place"].Of(i.Rows); return Markup.Of($"<tr><td><a class=\"lk\" href=\"{a.To("all", ("skill", i.Key))}\">{i.Label}</a></td><td>{Say.Num(i.F.N)}</td><td>{Part("won", i)}</td><td>{Part("early", i)}</td><td>{(place.V != null ? Measures.Write(Measures.All["place"], place) : "none finished")}</td></tr>"); })}</table>");
        static Markup Part(string m, Slot i) { var f = Measures.All[m].Of(i.Rows); return f.N == 0 ? Markup.Empty : Markup.Of($"{Say.Num(f.Hit ?? 0)} <span class=\"m s\">{(Say.Share(f.Hit ?? 0, f.N) is { Length: > 0 } s ? s : $"of {Say.Num(f.N)}")}</span>"); }
    }

    /// <summary>The three fastest people in each engine class, each with their best race.</summary>
    static Markup Best(About a)
    {
        var by = a.Runs.Where(r => r.Seconds != null && r.Cc != null && r.P != null).GroupBy(r => r.Cc!).OrderBy(g => g.Key.Length).ThenBy(g => g.Key, StringComparer.Ordinal).ToList(); if (by.Count == 0) return Markup.Empty;
        return Markup.Of($"<table class=\"tb best\">{by.Select(g => g.GroupBy(r => r.P!).Select(p => p.MinBy(r => r.Seconds)!).OrderBy(r => r.Seconds).Take(3).Select((r, i) => Markup.Of($"<tr class=\"{(i == 0 ? "top" : "")}\"><td>{(i == 0 ? Markup.Of($"<a class=\"lk\" href=\"{a.To("all", ("cc", g.Key))}\">{g.Key} cc</a>") : null)}</td><td>{Draw.PersonRow(a.D, r.P!, Markup.Of($"{(r.Racer != null ? $"as {Names.Racer(r.Racer)}" : "")}{(r.Mode == "timetrial" ? ", time trial" : "")}"))}</td><td class=\"n\"><a class=\"lk\" href=\"{a.D.To(r)}\">{Say.Lap(r.Seconds)}</a></td><td class=\"m day\">{Say.DayName(r.At)}</td></tr>"))).SelectMany(x => x)}</table>");
    }

    static Markup Who(About a)
    {
        // a person is found by the hour at which their visit began, and not by that of the race, so at an hour no list has the same people
        var by = a.Runs.Where(r => r.P != null).GroupBy(r => r.P!).Select(g => (P: g.Key, N: RaceRun.Races(g), Won: g.Count(r => r.Place == 1), Last: g.Max(r => r.At))).OrderByDescending(x => x.N).ThenByDescending(x => x.Last).ToList(); if (by.Count == 0) return Markup.Empty;
        return Markup.Of($"<div class=\"fkl\">{by.Take(6).Select(x => Draw.PersonRow(a.D, x.P, Markup.Of($"{(x.Won > 0 ? $"won {(x.Won == x.N && x.N > 1 ? "every one" : x.N == 1 ? "it" : Say.Word(x.Won))}" : "")}"), Markup.Of($"{Say.Races(x.N)}")))}</div>{(by.Count <= 6 ? null : a.F.Any(f => f.Key == "hour") ? Markup.Of($"<p class=\"m s more\">And {Say.Num(by.Count - 6)} more</p>") : Markup.Of($"<p class=\"s more\"><a class=\"lk\" href=\"{a.D.Ask.Go(Place.People, "all", [new(a.Dim, a.Id), .. a.F])}\">All {Say.Num(by.Count)} people</a></p>"))}");
    }

    static Markup Latest(About a, string more) => Markup.Of($"<div>{a.Runs.Take(5).Select(r => RacePage.Line(a.D, r))}</div>{(a.Runs.Count > 5 ? a.More("all", more) : null)}");

    /// <summary>What broke in races here, the most people first.</summary>
    static Markup Problems(About a)
    {
        var by = a.Scope.Rows(From.Reports).Cast<Report>().GroupBy(x => x.Problem).Select(g => (T: g.Key, Folk: g.Select(x => x.P).OfType<Person>().Distinct().Count(), N: g.Count(), Last: g.Max(x => x.At), On: g.GroupBy(x => x.Model).OrderByDescending(m => m.Count()).Take(3).Select(m => m.Key))).OrderByDescending(x => x.T.Open).ThenByDescending(x => x.Folk).ThenByDescending(x => x.Last).ToList(); if (by.Count == 0) return Markup.Empty;
        return Markup.Of($"<div>{by.Take(6).Select(x => Markup.Of($"<a class=\"rr plain\" href=\"{a.D.To(x.T)}\"><span><span class=\"nm\">{x.T.Title}</span><br><span class=\"m s\">{(x.Folk > 0 ? Say.People(x.Folk) : Say.Cap(ProblemsPlace.ByStrangers(x.N)))}{(x.N > x.Folk && x.Folk > 0 ? $", {Say.Times(x.N)}" : "")} · {Say.List(x.On)}{(x.T.Open ? "" : x.T.Status == BillionaireKart.Server.Problems.ProblemStatus.Fixed ? ", fixed" : ", put aside")}</span></span><span class=\"r m s\">{Say.DayName(x.Last)}</span></a>"))}</div>{(by.Count > 6 && a.D.Ask.Go(Place.Problems, "current", [new(a.Dim, a.Id), .. a.F.Where(f => Dims.Fits(Kind.Problems, f.Key))]) is var all && a.D.CountOf(all) is > 0 and var n ? Markup.Of($"<p class=\"s more\"><a class=\"lk\" href=\"{all}\">All {Say.Many(n, "open problem")}</a></p>") : null)}");
    }
}
