using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>Every race, the ones that ended early, the ones online, and the tracks. A race online is one row here, with everybody in it.</summary>
public static class RacingPlace
{
    // ---- one row ----
    /// <summary>What it stands under: what is going on now comes first.</summary>
    static string Head(bool going, DateOnly day) => going ? "Racing now" : Say.ListHead(day);
    static Markup When(bool going, DateTimeOffset at) => Markup.Of($"<span class=\"tm\">{(going ? "now" : Say.Listed(at))}</span>");
    /// <summary>The cross or the ring before the words, for a race that was not finished.</summary>
    static Markup Sign(RaceRun r) => r.End == "going" ? Markup.Raw("<span class=\"em\"><i class=\"on\"></i></span>") : r.Finished ? Markup.Empty : Markup.Of($"<span class=\"em\">{Draw.Ending(r.End)}</span>");
    /// <summary>What the list is narrowed to is not said again in every row: on one track the rows are people, and of one person they are tracks.</summary>
    static Item Item(RaceRun r, View v)
    {
        bool going = r.End == "going", track = One(v, "track"), who = One(v, "who"); var name = Draw.Name(r.P); var more = (r.Online ? ", online" : "") + (r.Mode == "timetrial" && v["mode"] != "timetrial" ? ", time trial" : ""); var end = Draw.Ended(r) + more; var alone = (going ? $"On lap {r.Lap}" : Draw.EndedAlone(r)) + more;
        return new("r" + r.Id, Head(going, r.Day), () => track && !who ? Markup.Of($"{Draw.Face(r.P, 32)}<span><span class=\"nm\">{name}</span><br><span class=\"sb\">{Sign(r)}{alone}</span></span>{When(going, r.At)}")
            : Markup.Of($"{Draw.TrackPicture(r.Track)}<span><span class=\"nm\">{Say.Cap(Draw.Track(r.Track))}</span><br><span class=\"sb\">{Sign(r)}{(who ? alone : $"{name} {end}")}</span></span>{When(going, r.At)}"), track && !who ? "" : "wide-face") { Of = new List<RaceRun> { r } };
    }
    static bool One(View v, string dim) => v[dim] is { } f && !f.StartsWith('!') && !f.Contains('|');
    static Item Item(Meet m, View v)
    {
        bool going = m.Runs.Any(r => r.End == "going");
        return new(m.Key, m.Runs.Count == 0 ? "Known only from the result" : Head(going, m.Day), () => Markup.Of($"{Draw.TrackPicture(m.Track)}<span><span class=\"nm\">{OnlinePage.Names(v.Book, m)}</span><br><span class=\"sb\">{(going ? Markup.Raw("<span class=\"em\"><i class=\"on\"></i></span>") : null)}{Say.Cap(Draw.Track(m.Track))}{(v.List.Key == "rated" ? "" : $" · {(m.Public ? "public room" : "friends’ room")}{(m.Rated != null ? " · rated" : "")}")}{(m.Rated is { Voided: true } ? v.List.Key == "rated" ? " · voided" : ", voided" : "")}</span></span>{(m.Runs.Count == 0 ? Markup.Of($"<span class=\"tm\">{Say.DayName(m.At)}</span>") : When(going, m.At))}"), "wide-face") { Of = m.Runs };
    }

    // ---- what is in the lists ----
    static IEnumerable<string> Also(Person? p) => p == null ? [] : p.Typed.Concat(p.Online.Select(o => o.Name));
    /// <summary>The starts behind the open list, those going on now first, then the latest first.</summary>
    static List<RaceRun> Runs(View v) => [.. v.Scope.Rows(From.Races).Cast<RaceRun>().OrderByDescending(r => r.End == "going").ThenByDescending(r => r.At)];
    /// <summary>What is typed finds races, and with them the visits they were in.</summary>
    static Func<View, Func<Fact, bool>> Typed(Func<View, RaceRun, bool> says) => v =>
    {
        var said = new Dictionary<RaceRun, bool>(); bool Is(RaceRun r) => said.TryGetValue(r, out bool yes) ? yes : said[r] = says(v, r); return f => f is RaceRun r ? Is(r) : (f as Visit ?? f.V)?.Races.Exists(Is) == true;
    };
    static bool Named(View v, RaceRun r) => v.Says([Draw.Name(r.P), .. Also(r.P), Draw.Track(r.Track), r.Racer is { } x ? Names.Racer(x) : null, r.V?.Model, r.V?.App, r.Skill is { } s ? Dims.Skill(s) : null, Draw.EndedAlone(r), r.Online ? "online" : null, r.OnTv ? "TV" : null]);
    static bool Named(View v, Meet m) => v.Q.Length == 0 || v.Says([.. OnlinePage.Parts(v.Book, m).SelectMany(p => Also(p.P).Prepend(p.Name)), Draw.Track(m.Track), m.Room]);

    /// <summary>"26 people who came back". One is named.</summary>
    static string Whom(View v, IReadOnlyCollection<Person> folk) => Phrases.People(v.Book, v.F, v.Span.IsAll ? null : v.Span.Key) is var how && folk.Count == 1 ? Draw.Name(folk.First(), false) + (how.Length > 0 ? ", " + how : "") : $"{Say.People(folk.Count)}{(how.Length > 0 ? " " : "")}{how}";
    /// <summary>", by 26 people", and nobody where the list is one person's.</summary>
    static string By(View v, IReadOnlyCollection<Person> folk) => v["who"] != null || folk.Count == 0 ? "" : ", by " + Whom(v, folk);
    /// <summary>"12 races on phones were given up since Dec 15". What the filters say of the people is said with them.</summary>
    static Markup Lead(View v, int n, string one = "race", string did = "") => Markup.Of($"<b>{Say.Many(n, one)}{v.Phrase([.. Phrases.Ends, .. v["who"] == null ? Phrases.Folk : []])}{(Phrases.Ended(v, n) is { Length: > 0 } how ? how : did)}{(v["end"] == "going" ? "" : v.When)}</b>");
    /// <summary>"No race on Davos Circuit was given up today.", or "No races today."</summary>
    static Func<View, Markup> None(string one, string did = "") => v => None(v, one, did);
    static Markup None(View v, string one, string did)
    {
        var how = Phrases.Ended(v, 1) is { Length: > 0 } ended ? ended : did;
        return Markup.Of($"No {one}{(how.Length > 0 ? "" : "s")}{v.Phrase(Phrases.Ends)}{(v.List.Groups && v.Q.Length > 0 ? $" matching “{v.Q}”" : "")}{how}{(v.Span.IsAll || v["end"] == "going" ? "" : v.When)}.");
    }
    /// <summary>Below the name of a track or a racer: "12 races in Japan were given up by 3 people today".</summary>
    internal static Markup Under(View v, IReadOnlyCollection<RaceRun> runs, string where)
    {
        var when = v.Within; if (runs.Count == 0) return Markup.Of($"No race {where}{v.Phrase(Phrases.Ends)}{Phrases.Ended(v, 1)}{when}{(v.Bare && v.Span.IsAll ? " yet" : "")}.");
        int n = RaceRun.Races(runs); return Markup.Of($"{Say.Races(n)}{v.Phrase([.. Phrases.Ends, .. v["who"] == null ? Phrases.Folk : []])}{Phrases.Ended(v, n)}{(v["who"] == null && Folk(runs) is { Count: > 0 } folk ? " by " + Whom(v, folk) : "")}{when}");
    }
    /// <summary>", with 93 starts", where people raced each other, so that the shares beside it can be read.</summary>
    static string Starts(int starts, int races) => starts > races ? $", with {Say.Num(starts)} starts" : "";
    static HashSet<Person> Folk(IEnumerable<RaceRun> runs) => [.. runs.Select(r => r.P).OfType<Person>()];

    /// <summary>One row for each race: for one online the people of this list who were in it together.</summary>
    static Gathered Races(View v, Func<List<List<RaceRun>>, List<RaceRun>, Markup> say)
    {
        var all = Runs(v); var races = all.GroupBy(r => r.Race).Select(g => g.ToList()).ToList(); return new(races.Count > 0 ? say(races, all) : Markup.Empty, [.. races.Select(g => g.Count > 1 ? Item(g, v) : Item(g[0], v))], races.Count);
    }
    static Item Item(List<RaceRun> together, View v)
    {
        var m = together[0].Meet!; bool going = together.Exists(r => r.End == "going"); var best = together.Where(r => r.Place != null).MinBy(r => r.Place); var folk = Folk(together).OrderByDescending(p => p.You).ToList(); var names = Say.List(folk.Select((p, i) => Draw.Name(p, i == 0)));
        var how = going ? $"on lap {together.Max(r => r.Lap)}" : best != null ? $"{Draw.Name(best.P)} {Draw.Ended(best)}" : together.TrueForAll(r => r.Early) ? together.Count == 2 ? "both ended early" : "all ended early" : "nobody finished";
        return new(m.Key, Head(going, together[0].Day), () => Markup.Of($"{Draw.TrackPicture(m.Track)}<span><span class=\"nm\">{Say.Cap(Draw.Track(m.Track))}</span><br><span class=\"sb\">{(going ? Markup.Raw("<span class=\"em\"><i class=\"on\"></i></span>") : null)}{names} online, {how}</span></span>{When(going, together[0].At)}"), "wide-face") { Of = together };
    }
    static Markup Early(View v, List<List<RaceRun>> races, List<RaceRun> all)
    {
        int n = races.Count; var lead = Lead(v, n, did: " ended early") + Markup.Of($"{Starts(all.Count, n)}."); if (v["end"] != null) return lead;
        // a race that one gave up and that was closed by another stands in the first that fits
        int quit = races.Count(g => g.Exists(r => r.End == "quit")), crashed = races.Count(g => !g.Exists(r => r.End == "quit") && g.Exists(r => r.End == "crashed")), closed = n - quit - crashed;
        var ways = new[] { (N: quit, Text: "they gave up"), (N: crashed, Text: "the game crashed"), (N: closed, Text: "the game was closed") }.Where(x => x.N > 0).ToList();
        return lead + Markup.Of($" {(ways is [var (_, only)] ? $"{Say.Cap(only)}{(n == 1 ? "" : " every time")}." : Say.Cap(Say.List(ways.Select(x => $"in {Say.Mid(x.N)} {x.Text}"))) + ".")}");
    }

    static Gathered Meets(View v, bool rated)
    {
        var runs = v.Scope.Rows(From.Races).Cast<RaceRun>().Where(r => r.Meet != null).ToList(); var all = runs.Select(r => r.Meet!).Distinct().OrderByDescending(m => m.Runs.Any(r => r.End == "going")).ThenByDescending(m => m.At).ToList(); var folk = Folk(runs);
        // nothing is known of who drove these on what, so only the track and the period can narrow them
        var more = v.F.Any(f => f.Key != "track") || !rated ? [] : v.Book.Unseen.Where(m => v.Span.Has(m.Day) && (v["track"] is not { } t || Dims.Want(t) is var (not, any) && any.Contains(m.Track) != not) && (v.You || OnlinePage.Parts(v.Book, m).Any(p => p.P is not { You: true })) && Named(v, m)).ToList();
        int n = all.Count, sizes = all.Count > 0 ? all.Max(m => OnlinePage.Size(v.Book, m)) : 0, alone = all.Count(m => OnlinePage.Size(v.Book, m) < 2), voided = all.Count(m => m.Rated is { Voided: true });
        var say = n == 0 ? more.Count > 0 ? Markup.Of($"<b>Nobody on record drove a rated race{v.Phrase()}{v.When}.</b>") : Markup.Empty
            : Lead(v, n, rated ? "rated race" : "online race") + Markup.Of($"{By(v, folk)}{Starts(runs.Count, n)}.{(rated ? voided > 0 ? $" {(voided == n ? n == 1 ? "It is" : "All are" : Say.Cap(Say.Word(voided)) + (voided == 1 ? " is" : " are"))} voided." : "" : sizes > 1 ? $" {(n == 1 ? $"{Say.Cap(Say.Word(sizes))} raced together" : $"Up to {Say.Mid(sizes)} raced together{(alone > 0 ? $", and {Say.Mid(alone)} had only one person" : "")}")}." : n == 1 ? "" : " Nobody met anyone.")}");
        if (more.Count > 0) say += Markup.Of($" {Say.Cap(Say.Word(more.Count))} {(n > 0 ? "more " : "")}{(more.Count == 1 ? "is" : "are")} known only from the result.");
        return new(say, [.. all.Concat(more).Select(m => Item(m, v))], n);
    }

    // ---- by track ----
    /// <summary>How many of some starts ended in each way.</summary>
    sealed record Ends(Dictionary<string, int> By)
    {
        public int this[string end] => By.GetValueOrDefault(end);
        public int All { get; } = By.Values.Sum(); public int Early => this["quit"] + this["crashed"] + this["closed"];
    }
    static readonly string[] Ways = ["finished", "restarted", "quit", "crashed", "closed", "going"];
    /// <summary>Each race as a mark, and as one bar once there are too many of them.</summary>
    static Markup Bits(Ends e) => e.All <= 44 ? Markup.Of($"<span class=\"bits\" aria-hidden=\"true\">{Ways.SelectMany(w => Enumerable.Repeat(w == "going" ? Draw.Mark("o") : Draw.Ending(w), e[w]))}</span>")
        : Markup.Of($"<span class=\"bits whole\" aria-hidden=\"true\">{Ways.Where(w => w != "going").Select(w => Piece(e[w], Colors.Of("end", w, 0), w is "finished" or "restarted" ? "" : "hatch"))}</span>");
    static Markup Piece(int n, string color, string cls = "") => n == 0 ? Markup.Empty : Markup.Of($"<i class=\"{cls}\" style=\"flex:{n};--c:{color}\"></i>");
    static Item Track(string id, IReadOnlyList<RaceRun> runs) => new(id, runs.Count > 0 ? null : "Not raced yet", () =>
    {
        if (runs.Count == 0) return Markup.Of($"{Draw.TrackPicture(id)}<span><span class=\"nm\">{Names.Track(id)}</span></span>");
        var e = new Ends(runs.CountBy(r => r.End).ToDictionary()); int races = RaceRun.Races(runs); var part = Say.Share(e.Early, e.All - e["going"]);
        return Markup.Of($"{Draw.TrackPicture(id)}<span><span class=\"nm\">{Names.Track(id)}</span><br><span class=\"sb\">{Say.Races(races)}{(e.All > races ? Starts(e.All, races) + "," : "")} by {Say.People(Folk(runs).Count)}</span>{Bits(e)}</span><span class=\"tm\">{(e.Early > 0 ? Markup.Of($"<b>{Say.Num(e.Early)}</b> ended early{(part.Length > 0 ? Markup.Of($"<br>{part}") : null)}") : Markup.Of($"{(e["finished"] == e.All ? "all finished" : "none ended early")}"))}</span>");
    }, "wide-face");
    static Gathered Tracks(View v)
    {
        var all = v.Scope.Count("races", "track").Items.Where(i => i.F.N > 0 && v.Says(i.Label)).Select(i => (i.Key, Runs: i.Rows.Cast<RaceRun>().ToList())).ToList(); int races = all.Sum(t => RaceRun.Races(t.Runs));
        // the ones that nobody has raced belong to everything, and not to a part of it
        var none = v.F.Count > 0 || !v.Span.IsAll ? [] : Names.AllTracks.Where(t => all.All(a => a.Key != t) && v.Says(Names.Track(t))).OrderBy(Names.Track, StringComparer.OrdinalIgnoreCase).ToList();
        var whose = Phrases.Of(v.Book, Noun.Races, v.F.Where(f => f.Key == "who" || Phrases.Folk.Contains(f.Key)), v.Span.IsAll ? null : v.Span.Key);
        var say = races > 0 ? Markup.Of($"<b>{Say.Races(races)}{v.Phrase([.. Phrases.Ends, .. Phrases.Folk, "who"])}{(v["track"] != null ? "" : " on " + Say.Many(all.Count, "track"))}{(whose.Length > 0 ? " " + whose : "")}{Phrases.Ended(v, races)}{v.When}.</b>") : none.Count > 0 && v.Q.Length == 0 ? Markup.Of($"<b>No races yet.</b>") : Markup.Empty;
        return new(say, [.. all.Select(t => Track(t.Key, t.Runs) with { Of = t.Runs }), .. none.Select(t => Track(t, []) with { Of = new List<RaceRun>() })], all.Count);
    }

    // ---- the pages ----
    static (RaceRun? Run, Meet? Meet) Named(DeskBook b, string id)
    {
        if (id.Length < 2 || !long.TryParse(id.AsSpan(1), System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out long n)) return default;
        return id[0] switch { 'r' => (b.RaceById.GetValueOrDefault(n), null), 'o' => (null, b.RaceById.GetValueOrDefault(n)?.Meet), 'x' => (null, b.Unseen.FirstOrDefault(m => m.Rated!.Id == n) ?? b.Meets.FirstOrDefault(m => m.Rated?.Id == n)), _ => default };
    }
    /// <summary>A race online is one row by its own name, or by the one start in it that the list holds.</summary>
    static IEnumerable<string> RowOf(View v, string id) { var (run, meet) = Named(v.Book, id); return run?.Meet is { } m ? [m.Key] : meet != null ? meet.Runs.Select(r => "r" + r.Id).Prepend(meet.Key) : []; }
    /// <summary>The page of anything here: a race ("r12"), a race online ("o12", or "x3" by its rated record), a racer ("racer:trump"), or a track.</summary>
    public static Page? Open(View v, string id)
    {
        var (run, meet) = Named(v.Book, id); if (run != null) return RacePage.Of(v, run); if (meet != null) return OnlinePage.Of(v, meet);
        return id.StartsWith("racer:", StringComparison.Ordinal) ? TrackPage.Racer(v, id[6..]) : TrackPage.Of(v, id);
    }

    // each race in it is rated, and its figures are of the starts, which the sentence counts
    static readonly BoardKind Rated = BoardKind.Online with { Key = "rated", Called = new() { ["meets"] = "Rated races" } };
    static readonly BoardKind Left = BoardKind.Races with
    {
        Key = "left", Figures = ["races", "racers", "again", "fps", "slow"], Split = "end",
        Cards = [new("Where it ended", "spot", "end"), new("Track", "track"), new("How it was set up", "skill", "cc", "online", "mode", "controls", "steering", "tv"), new("Racer", "racer"), new("Who raced", "who", "where", "came", "back"), new("What they raced on", "on", "model", "system", "app")],
    };
    static Func<Fact, bool> Race(Func<RaceRun, bool> test) => f => f is RaceRun r ? test(r) : f is Visit v && v.Races.Any(test);

    public static readonly IReadOnlyList<DeskList> Lists =
    [
        new(Place.Racing, "all", "All races", Kind.Races) { Hint = "Person, track, or device", Empty = "No races.", None = None("race"), Typed = Typed(Named), Sheet = Open, RowOf = RowOf, Gather = v => Races(v, (races, all) => Lead(v, races.Count) + Markup.Of($"{By(v, Folk(all))}{Starts(all.Count, races.Count)}.")) },
        new(Place.Racing, "left", "Ended early", Kind.Races) { Hint = "Person, track, or device", Empty = "No race ended early.", None = None("race", " ended early"), Sheet = Open, RowOf = RowOf, Typed = Typed(Named), Only = _ => Race(r => r.Early), Same = (v, _) => v.With("end", Dims.EndedEarly), Gather = v => Races(v, (races, all) => Early(v, races, all)), Board = v => Board.Of(v, Left) },
        new(Place.Racing, "online", "Online", Kind.Online) { Hint = "Person or track", Empty = "No online races.", None = None("online race"), Sheet = Open, RowOf = RowOf, Typed = Typed((v, r) => r.Meet != null && Named(v, r.Meet)), Only = _ => Race(r => r.Meet != null), Same = (v, _) => v.With("online", "online"), Gather = v => OnlineTries.Told(v, Meets(v, false)), Above = RoomsNow.Draw },
        new(Place.Racing, "rated", "Rated", Kind.Online) { Hint = "Person or track", Empty = "No rated races.", None = None("rated race"), Sheet = Open, RowOf = RowOf, Typed = Typed((v, r) => r.Meet != null && Named(v, r.Meet)), Only = _ => Race(r => r.Meet?.Rated != null), Gather = v => Meets(v, true), Board = v => Board.Of(v, Rated, before: Standings.Of(v)) },
        new(Place.Racing, "tracks", "By track", Kind.Races) { Deaf = ["far", "ever"], Hint = "Track", Empty = "No races.", None = None("race"), Groups = true, Says = ["track"], Typed = Typed((v, r) => r.Track != null && v.Says(Dims.All["track"].Label(v.Book, r.Track))), Sheet = Open, RowOf = RowOf, Gather = Tracks },
    ];
}
