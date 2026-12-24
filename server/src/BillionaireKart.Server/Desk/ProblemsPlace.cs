using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Problems;

namespace BillionaireKart.Server.Desk;

/// <summary>A problem in a list, with the reports of it that count there. One that nobody but the owner had is real as well: it stays, and says so, though the owner is in no count of people.</summary>
public sealed record Hit(Trouble P, IReadOnlyList<Report> Reports, bool OnlyYou)
{
    public int Times => Reports.Count;
    public int People { get; } = OnlyYou ? 0 : Reports.Select(r => r.P).OfType<Person>().Distinct().Count();
    public DateTimeOffset Last { get; } = Reports.Max(r => r.At);
}

/// <summary>What breaks, on what, since when, and whether it is dealt with; how the game runs on each device; and what each release did to all of that.</summary>
public static class ProblemsPlace
{
    const int SlowFps = Measures.SlowFps;

    /// <summary>The problems with a report in this scope, the latest first.</summary>
    public static IReadOnlyList<Hit> Hits(Scope s) =>
        [.. (s with { You = true }).Rows(From.Reports).Cast<Report>().GroupBy(r => r.Problem).Select(g => Of(g.Key, [.. g], s.You)).OfType<Hit>().OrderByDescending(h => h.Last)];
    static Hit? Of(Trouble p, List<Report> all, bool you)
    {
        if (OnlyYours(p)) return new(p, all, true);
        if (!you) all.RemoveAll(r => r.P is { You: true }); return all.Count > 0 ? new(p, all, false) : null;
    }
    public static bool OnlyYours(Trouble p) => p.Reports.Count > 0 && p.Reports.All(r => r.P is { You: true });
    /// <summary>The reports of the problems that a list shows: those that only the owner had are in it.</summary>
    static Scope Listed(View v) { var s = v.Scope; return s.You ? s : s with { You = true, Only = f => (s.Only == null || s.Only(f)) && (f is not Report { P.You: true } r || OnlyYours(r.Problem)) }; }
    /// <summary>What is typed finds problems by all that is known of them, and with them the visits that had them.</summary>
    static Func<Fact, bool> Typed(View v) { var fits = Hits(new Scope(v.Book, Span.All, [], v.You)).Where(h => Named(v, h)).Select(h => h.P).ToHashSet(); return f => f is Report r ? fits.Contains(r.Problem) : (f as Visit ?? f.V)?.Reports.Exists(r => fits.Contains(r.Problem)) == true; }
    static bool Named(View v, Hit h) => v.Says([h.P.Title, OnText(h.P), h.OnlyYou ? "only you" : "", Dims.KindWord(h.P.Group), h.P.Where, .. h.Reports.SelectMany(r => new[] { r.Model, r.System, r.On, r.P is { } p ? Draw.Name(p) : null, r.Track is { } t ? Names.Track(t) : null }).Distinct()]);

    // ---- what a problem is called and where it is ----
    /// <summary>"iPhone app", or "computers, in a browser": where it happens, when that is a part of what the problem is.</summary>
    public static string? OnText(Trouble p) => p.Where switch { null => null, "computer browsers" => "computers, in a browser", var w when w.EndsWith(" app", StringComparison.Ordinal) || w.EndsWith(" browsers", StringComparison.Ordinal) => w, _ => null };
    /// <summary>The place in the code, or the file, where that is what is known.</summary>
    public static string? CodePlace(Trouble p) => OnText(p) == null ? p.Where : null;
    /// <summary>"Error in results.js, standings": many errors have the same title, and the place in the code sets them apart.</summary>
    public static string What(Trouble p) => Dims.KindOne(p.Group) + (Spot(p) is { } spot ? " in " + spot : "");
    public static string? Spot(Trouble p) => p.Group == "error" && CodePlace(p) is { } at && at.Contains(".js", StringComparison.Ordinal) ? at[(at.Split(" · ")[0].LastIndexOf('/') + 1)..].Replace(" · ", ", ", StringComparison.Ordinal) : null;
    static string OnWhat(Trouble p, IEnumerable<Report> reports) => OnText(p) ?? Models(reports);
    static string Models(IEnumerable<Report> reports)
    {
        var all = reports.GroupBy(r => r.Model).OrderByDescending(g => g.Count()).Select(g => g.Key).Where(m => m.Length > 0).ToList(); if (all.Count == 0) return "";
        return Say.List(all.Count <= 3 ? all : [.. all.Take(2), $"{Say.Num(all.Count - 2)} other devices"]);
    }
    public static Markup Dot(Trouble p) => Draw.Mark("gd", Colors.Of("kind", p.Group, 0));
    static readonly Markup New = Markup.Raw("<span class=\"tag now\">New</span>"), Back = Markup.Raw("<span class=\"tag now\">Back again</span>");
    /// <summary>What sets a problem apart in a list. What the list itself says already is left out.</summary>
    public static Markup Tags(Trouble p, bool onlyYou, bool fresh = true, bool status = false) => Markup.Of($"{(!fresh || !p.Open ? null : p.IsBack ? Back : p.IsNew ? New : null)}{(onlyYou ? Markup.Raw("<span class=\"tag\">Only you</span>") : null)}{(status && !p.Open ? Markup.Of($"<span class=\"tag\">{(p.Status == ProblemStatus.Fixed ? "Fixed" : "Put aside")}</span>") : null)}");
    public const string Lost = "not known";
    /// <summary>"2 people, 5 times, and 1 not known": who had it, how often, and the reports of which nobody knows whose they are.</summary>
    public static string Amount(Hit h)
    {
        if (h.OnlyYou) return Say.Times(h.Times); int theirs = h.People == 0 ? h.Times : h.Reports.Count(r => r.P != null), lost = h.Times - theirs;
        return (h.People > 0 ? Say.People(h.People) : "not known who") + (theirs > Math.Max(1, h.People) ? $", {Say.Many(theirs, "time")}" : "") + (lost > 0 ? $", and {Say.Num(lost)} {Lost}" : "");
    }

    static Markup Row(Hit h, Func<Hit, string> when, bool fresh = true, bool status = false) => Markup.Of($"{Dot(h.P)}<span><span class=\"nm\">{h.P.Title}</span>{Tags(h.P, h.OnlyYou, fresh, status)}<br><span class=\"sb\">{Say.Cap(string.Join(" · ", new[] { What(h.P), Amount(h), OnWhat(h.P, h.Reports) }.Where(x => x.Length > 0)))}</span></span><span class=\"tm\">{when(h)}</span>");
    static Item Item(Hit h, string? head, Func<Hit, string>? when = null, bool fresh = true, bool status = false) => new("p" + h.P.Id, head, () => Row(h, when ?? (x => Say.Listed(x.Last)), fresh, status), "small-face dotted") { Of = h };
    static string Head(Hit h) => Say.ListHead(DeskClock.Day(h.Last));

    // ---- the sentences ----
    /// <summary>" 45 people ran into them." Those that only the owner had are said apart, as the owner is not one of the people.</summary>
    static string Ran(IReadOnlyList<Hit> all)
    {
        int n = all.Count, yours = all.Count(h => h.OnlyYou), people = all.Where(h => !h.OnlyYou).SelectMany(h => h.Reports).Select(r => r.P).OfType<Person>().Distinct().Count(); var them = n == 1 ? "it" : "them"; if (n == 0) return "";
        if (yours == n) return $" Only you ran into {them}.";
        return (people > 0 ? $" {Say.Cap(Say.Word(people))} {(people == 1 ? "person" : "people")} ran into {them}." : $" It is not known who ran into {them}.") + (yours > 0 ? $" {Say.Cap(Say.Word(yours))} happened only to you." : "");
    }
    static Gathered Current(View v)
    {
        var all = Hits(v.Scope); int n = all.Count, fresh = all.Count(h => h.P.IsNew), back = all.Count(h => h.P.IsBack); if (n == 0) return new(Markup.Empty, [], 0);
        var news = fresh + back == 0 ? "" : n == 1 ? ", and it is " + (back > 0 ? "back again" : "new") : ", " + string.Join(", and ", new[] { fresh == 0 ? null : fresh == n ? "all of them new" : $"{Say.Num(fresh)} of them new", back == 0 ? null : back == n ? "all of them back again" : $"{Say.Num(back)} back again" }.OfType<string>()) + (fresh > 0 ? " since the release" : "");
        return new(Markup.Of($"<b>{Say.Many(n, "problem")}{v.Phrase()}{v.Within}{news}.</b>{Ran(all)}"), [.. all.Select(h => Item(h, Head(h)))], n);
    }

    // ---- since the release ----
    public static Release? LiveAt(DeskBook b, DateTimeOffset at) => b.Releases.Find(r => r.At <= at);
    static Gathered Fresh(View v)
    {
        if (v.Book.Live is not { } live) return new(Markup.Of($"<b>No release is on record yet.</b>"), [], 0);
        var all = Hits(v.Scope); var back = all.Where(h => h.P.IsBack).ToList(); var born = all.Except(back).ToList(); int dealt = born.Count(h => !h.P.Open);
        var when = DeskClock.Day(live.At) == DeskClock.Today ? $"at {Say.Time(live.At)}" : $"{Say.OnDay(DeskClock.Day(live.At))} at {Say.Time(live.At)}";
        var link = Markup.Of($"<a class=\"lk\" href=\"{v.Screen.To(live)}\">the release {when}</a>");
        var say = Markup.Of($"<b>{(born.Count == 0 ? "Nothing new" : Say.Many(born.Count, "new problem"))}{v.Phrase()} since {link}.</b>{(back.Count > 0 ? $" {Say.Cap(Say.Word(back.Count))} came back after {(back.Count == 1 ? "it was" : "they were")} fixed." : "")}{(dealt > 0 ? $" {(dealt == born.Count && dealt > 1 ? "All are" : dealt == 1 ? "One is" : Say.Cap(Say.Word(dealt)) + " are")} already dealt with." : "")}");
        return new(say, [.. born.Select(h => Item(h, back.Count > 0 ? "New" : Head(h), fresh: false, status: true)), .. back.Select(h => Item(h, "Back after it was fixed", fresh: false))], all.Count);
    }

    // ---- on a TV ----
    public static bool AlwaysTv(Trouble p) => p.Kind == ProblemKind.Tv || p.Reports.All(r => r.OnTv);
    static bool OnTv(Report r) => r.Problem.Open && (r.Problem.Kind == ProblemKind.Tv || r.OnTv);
    /// <summary>Everybody's tries to get the game onto a TV, in the period and as the list is narrowed.</summary>
    public static IReadOnlyList<(Visit V, TvTry T)> Tries(View v) => [.. (v.Wide with { Only = null }).Rows(From.Everything).Cast<Visit>().Where(x => v.Q.Length == 0 || v.Says(x.P!.Name, x.Model, x.System, x.App)).SelectMany(x => x.TvTries.Select(t => (x, t))).OrderBy(x => x.t.At)];
    /// <summary>Each try is one of three: it worked, it cut out within a minute, or it never got there.</summary>
    static Gathered Tv(View v)
    {
        var all = Hits(v.Scope); var tries = Tries(v); int n = tries.Count, stayed = tries.Count(t => t.T.Stayed), cut = tries.Count(t => t.T.CutOut), not = n - stayed - cut; var share = Say.Share(stayed, n);
        string Times(int k) => n == 1 ? "" : k == n ? " every time" : " " + Say.Times(k);
        var how = $"It {Say.List(new[] { stayed > 0 ? $"worked{Times(stayed)}{(share.Length > 0 ? $" ({share})" : "")}" : null, cut > 0 ? $"cut out within a minute{Times(cut)}" : null, not == 0 ? null : not == n ? "never got there" : $"did not get there{Times(not)}" }.OfType<string>())}.";
        var say = n == 0 ? Markup.Of($"<b>Nobody{v.Phrase()} {(v.Span.To < DeskClock.Today ? "tried" : "has tried")} a TV{v.When}.</b>") : Markup.Of($"<b>{Say.People(tries.Select(t => t.V.P).Distinct().Count())}{v.Phrase()} tried a TV {Say.Times(n)}{v.When}.</b> {how}");
        return new(say, [.. all.Select(h => Item(h, Head(h)))], all.Count);
    }

    // ---- devices ----
    public sealed record Pace(string Model, int People, int Races, double? Fps);
    /// <summary>Every device in this scope, with how smoothly the game ran on it.</summary>
    static IReadOnlyList<Pace> Speeds(View v) => v.Book.Keep("speeds:" + KeyOf(v), () => Speeds(new Scope(v.Book, v.Span, v.F, v.You)));
    static IReadOnlyList<Pace> Speeds(Scope all)
    { var fps = all.Count("fps", "model").Items.ToDictionary(i => i.Key); var races = all.Count("races", "model").Items.ToDictionary(i => i.Key, i => i.F.N);
        return [.. all.Count("people", "model").Items.Select(i => { var f = fps.GetValueOrDefault(i.Key); return new Pace(i.Key, i.F.N, races.GetValueOrDefault(i.Key), f?.F.V); })];
    }
    static string KeyOf(View v) => $"{v.Span.Key}:{v.You}:{string.Join('&', v.F.Select(f => f.Key + "=" + f.Value))}";
    public static bool IsSlow(double? fps) => fps < SlowFps;
    static string? ModelOf(Fact f) => f switch { Visit x => x.Model, Report x => x.Model, _ => f.V?.Model };
    static Gathered Devices(View v)
    {
        var all = Speeds(v).Where(d => v.Says(d.Model)).ToList(); var slow = all.Where(d => IsSlow(d.Fps)).OrderBy(d => d.Fps).ToList(); var others = all.Except(slow).OrderByDescending(d => d.Races).ThenByDescending(d => d.People).ToList();
        if (all.Count == 0) return new(Markup.Empty, [], 0);
        int fine = others.Count(d => d.Fps != null), still = others.Count(d => d.Races == 0);
        var rest = (slow.Count == 0 || fine == 0 ? "" : fine == 1 ? " One other is not." : $" {Say.Cap(Say.Word(fine))} others are not.") + (still == 0 ? "" : still == 1 ? " One has not been raced on." : $" {Say.Cap(Say.Word(still))} have not been raced on.");
        var say = Markup.Of($"<b>{(slow.Count == 0 ? "No device" : Say.Many(slow.Count, "device"))}{v.Phrase()} {(slow.Count > 1 ? "are" : "is")} under {SlowFps} frames a second{v.Within}.</b>{rest}");
        Item It(Pace d, string? head) => new(d.Model, head, () => Markup.Of($"{Glyphs.Of(v.Book, "model", d.Model)}<span><span class=\"nm\">{d.Model}</span><br><span class=\"sb\">{Say.People(d.People)}, {(d.Races > 0 ? Say.Races(d.Races) : "no races")}</span></span><span class=\"tm\">{(d.Fps is double f ? Markup.Of($"<b>{Say.Num(Math.Round(f))}</b><br>frames a second") : null)}</span>"), "small-face") { Of = d };
        return new(say, [.. slow.Select(d => It(d, others.Count > 0 ? "Slow" : null)), .. others.Select(d => It(d, d.Races == 0 && fine > 0 ? "Not raced on" : slow.Count > 0 ? "The others" : null))], slow.Count);
    }

    // ---- releases ----
    static Gathered Releases(View v)
    {
        var all = ReleaseRow.All(v).Where(r => (r.Visits.N > 0 || r.Fresh > 0 || v.Bare && v.Span.Has(DeskClock.Day(r.R.At))) && v.Says(r.R.Name, r.R.Sha, Say.DayName(r.R.At))).ToList(); if (all.Count == 0) return new(Markup.Empty, [], 0);
        var say = Markup.Of($"<b>{Say.Many(all.Count, "release")}{v.Phrase("release")}{v.Within}.</b>{(v.Book.Live is { } live && v.Bare && v.Span.IsAll ? $" The latest went live {Say.Said(live.At)}." : "")}");
        return new(say, [.. all.Select(r => new Item(r.R.Key, Say.ListHead(DeskClock.Day(r.R.At)), () => Markup.Of($"<span><span class=\"nm\">{r.R.Name}</span>{(r.R.Live ? Markup.Raw("<span class=\"tag now\">Live</span>") : null)}<br><span class=\"sb\">{Sub(r)}</span></span><span class=\"tm\">{ReleasePage.LiveFor(v.Book, r.R)}</span>"), "none-face") { Of = r })], all.Count);
        static string Sub(ReleaseRow r) => string.Join(" · ", new[] { r.Visits.N == 0 ? "No visits" : Say.Many(r.Visits.N, "visit"), r.Visits.N == 0 ? "" : r.Crashed.Hit is > 0 and int k ? $"{Say.Num(k)} crashed" : "none crashed", r.Fresh > 0 ? Say.Many(r.Fresh, "new problem") : "" }.Where(x => x.Length > 0));
    }

    // ---- dealt with ----
    static Gathered Done(View v)
    {
        var all = Hits(v.Scope); var done = all.Where(h => h.P.Status == ProblemStatus.Fixed).ToList(); var aside = all.Where(h => h.P.Status == ProblemStatus.Ignored).ToList(); if (all.Count == 0) return new(Markup.Empty, [], 0); var seen = v.Within.Length == 0 ? "" : ", seen" + v.When;
        var say = Markup.Of($"<b>{Say.Many(done.Count > 0 ? done.Count : aside.Count, done.Count > 0 ? "fixed problem" : "problem that was put aside", done.Count > 0 ? null : "problems that were put aside")}{v.Phrase()}{seen}.</b>{(done.Count > 0 && aside.Count > 0 ? $" {Say.Cap(Say.Word(aside.Count))} put aside." : "")}");
        static string When(Hit h) => Say.DayName(h.P.FixedAt ?? h.Last); static IEnumerable<Hit> Latest(IEnumerable<Hit> all) => all.OrderByDescending(h => h.P.FixedAt ?? h.Last);
        return new(say, [.. Latest(done).Select(h => Item(h, aside.Count > 0 ? "Fixed" : null, When)), .. Latest(aside).Select(h => Item(h, done.Count > 0 ? "Put aside" : null, When))], all.Count);
    }

    // ---- only on test devices ----
    static Gathered Tests(View v)
    {
        var all = TestProblems.Of(v.Book).Where(p => v.Says([p.Title, OnText(p), Dims.KindWord(p.Group), .. p.Reports.Select(r => r.Model).Distinct()])).ToList(); int n = all.Count; if (n == 0) return new(Markup.Empty, [], 0);
        return new(Markup.Of($"<b>{Say.Many(n, "problem")} seen only on our test devices.</b>"), [.. all.Select(p => new Item("p" + p.Id, Say.ListHead(DeskClock.Day(p.Last)), () => Markup.Of($"{Dot(p)}<span><span class=\"nm\">{p.Title}</span>{Tags(p, false, status: true)}<br><span class=\"sb\">{Say.Cap(string.Join(" · ", new[] { What(p), Say.Times(p.Reports.Count), OnWhat(p, p.Reports) }.Where(x => x.Length > 0)))}</span></span><span class=\"tm\">{Say.Listed(p.Last)}</span>"), "small-face dotted"))], n);
    }

    /// <summary>Which reports a list is about. A visit or a race belongs to no problem, so all of those count.</summary>
    static Func<View, Func<Fact, bool>?> Reports(Func<Trouble, bool> test) => _ => f => f is not Report r || test(r.Problem);
    /// <summary>The same as a filter. A figure of visits is of all of them, as they belong to no problem.</summary>
    static Func<View, Measure, IReadOnlyList<KeyValuePair<string, string>>?> State(string which) => (v, m) => m.From == From.Reports ? v.With("state", which) : v.F;
    static bool Says(View v, string? name) => name != null && v.Says(name);
    const string Looks = "Problem, person, or device";

    public static readonly IReadOnlyList<DeskList> Lists =
    [
        new(Place.Problems, "current", "Current", Kind.Problems) { Hint = Looks, Empty = "Nothing is broken.", None = DeskList.No("No problems"), Calm = true, Typed = Typed, Measure = "problems", Counted = Listed, Only = Reports(p => p.Open), Same = State("open"), Sheet = ProblemPage.Of, Board = ProblemBoard.Of, Gather = Current },
        new(Place.Problems, "new", "New since the release", Kind.Problems)
        {
            Timeless = true, Hint = Looks, Empty = "Nothing new.", None = DeskList.No("No new problems"), Calm = true, Typed = Typed, Measure = "problems", Counted = Listed, Sheet = ProblemPage.Of, Board = ProblemBoard.Of, Gather = Fresh,
            Only = v => f => f is Report r ? r.Problem.IsNew || r.Problem.IsBack : v.Book.Live is { } live && (f as Visit ?? f.V)?.Release == live,
        },
        new(Place.Problems, "tv", "On a TV", Kind.Problems) { Counts = Noun.People, Hint = Looks, Empty = "No problem on a TV.", Calm = true, Typed = Typed, Measure = "problems", Counted = Listed, Only = _ => f => f is not Report r || OnTv(r), Sheet = ProblemPage.Of, Board = ProblemBoard.OfTv, Gather = Tv },
        new(Place.Problems, "devices", "Slow devices", Kind.Devices)
        {
            Hint = "Device", Empty = "No devices.", None = DeskList.No("No devices"), Groups = true, Measure = "people", Typed = v => f => Says(v, ModelOf(f)), Sheet = DevicePage.Of, Board = ProblemBoard.OfDevices, Gather = Devices,
        },
        new(Place.Problems, "releases", "Releases", Kind.Problems) { Deaf = ["release"], Counts = Noun.Releases, Hint = "Date or version", Empty = "No releases.", None = DeskList.No("No releases"), Groups = true, Measure = "visits", Typed = v => f => (f as Report)?.Release is var r && (r ?? (f as Visit ?? f.V)?.Release) is { } on && v.Says(on.Name, on.Sha, Say.DayName(on.At)), Sheet = ReleasePage.Of, Board = ProblemBoard.OfReleases, Gather = Releases },
        new(Place.Problems, "fixed", "Fixed", Kind.Problems) { Hint = Looks, Empty = "Nothing fixed.", None = DeskList.No("No fixed problems"), Typed = Typed, Measure = "problems", Counted = Listed, Only = Reports(p => !p.Open), Same = State(Dims.DealtWith), Sheet = ProblemPage.Of, Board = ProblemBoard.OfFixed, Gather = Done },
        // no figures and no filters: tests are in no count
        new(Place.Problems, "tests", "On our test devices", Kind.Todo) { Timeless = true, Hint = "Problem or device", Empty = "No problems seen only on our test devices.", Sheet = ProblemPage.Of, Gather = Tests },
    ];
}
