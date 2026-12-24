namespace BillionaireKart.Server.Desk;

/// <summary>One value of what a figure is arranged by, with the figure, the things behind it, and its parts when it is split. Each part is counted by itself, as the list is
/// that a press on it opens. Somebody can be in two of them, so what draws the parts beside each other puts everybody into one (<see cref="Counted.Once"/>).</summary>
public sealed record Slot(string Key, string Label, Figure F, IReadOnlyList<Fact> Rows)
{
    public IReadOnlyList<Slot> Parts { get; init; } = [];
    public Slot Part(string key) => Parts.FirstOrDefault(p => p.Key == key) ?? new(key, "", new(0, 0), []);
    /// <summary>The days it is about.</summary>
    internal Span At { get; init; } = Span.All;
    /// <summary>Which of the parts one of its things belongs to.</summary>
    internal Func<Fact, IEnumerable<string>>? In { get; init; }
}
/// <summary>The parts of a slot, made when they are first asked for.</summary>
sealed class Later(Func<IReadOnlyList<Slot>> make) : IReadOnlyList<Slot>
{
    readonly Lazy<IReadOnlyList<Slot>> _all = new(make);
    public Slot this[int index] => _all.Value[index];
    public int Count => _all.Value.Count;
    public IEnumerator<Slot> GetEnumerator() => _all.Value.GetEnumerator();
    System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() => GetEnumerator();
}
public sealed record Counted(Measure M, Dim? By, Dim? And, Figure Total, IReadOnlyList<Fact> Rows, IReadOnlyList<Slot> Items, IReadOnlyList<Slot> Parts)
{
    /// <summary>What a part is called that holds the smaller ones, and the ones without a value.</summary>
    public const string Others = "+", Without = "?";
    internal Func<Fact, IEnumerable<string>>? In { get; init; }
    internal Span At { get; init; } = Span.All;
    /// <summary>For a bar or a column in parts: at most seven of them, the largest six in their own order or the latest six days, and the others as one. Whatever could be in several stands in the
    /// first that fits, and what is in none has a part of its own, so that the parts add up to the number.</summary>
    public Counted Once(int most = 6)
    {
        if (And == null || Parts.Count == 0 || M.Thing is not { } thing || In == null) return this;
        bool few = Parts.Count <= most + 1, late = And.Time, first = And.Key == "release";
        var large = (few ? Parts : late ? Parts.TakeLast(most) : first ? Parts.Take(most) : Parts.OrderByDescending(p => p.Rows.Count).Take(most)).Select(p => p.Key).ToHashSet(); var keep = Parts.Where(p => large.Contains(p.Key)).ToList();
        var names = keep.Select(p => (p.Key, p.Label)).ToList(); if (!few) names.Add((Others, late || first ? "Earlier" : $"{Say.Num(Parts.Count - most)} others")); int other = names.Count - 1, none = names.Count;
        var at = keep.Select((p, i) => (p.Key, i)).ToDictionary(x => x.Key, x => x.i); bool missing = false;
        int[] Share(IReadOnlyList<Fact> rows, Func<Fact, IEnumerable<string>> of)
        {
            var place = new Dictionary<object, int>();
            foreach (var r in rows) if (thing(r) is { } x) { int best = none; foreach (var v in of(r)) best = Math.Min(best, at.GetValueOrDefault(v, few ? none : other)); if (!place.TryGetValue(x, out int was) || best < was) place[x] = best; }
            var n = new int[none + 1]; foreach (int i in place.Values) n[i]++; missing |= n[none] > 0; return n;
        }
        var items = Items.Select(i => (I: i, N: Share(i.Rows, i.In ?? In))).ToList(); var all = Share(Rows, In); if (missing) names.Add((Without, Dims.Missing(And.Key)));
        IReadOnlyList<Slot> Made(int[] n) => [.. names.Select((x, i) => new Slot(x.Key, x.Label, Figure.Count(n[i]), []))];
        return this with { In = null, Parts = Made(all), Items = [.. items.Select(x => x.I with { Parts = Made(x.N) })] };
    }
}

/// <summary>How far somebody got in the visits that are counted, 0 to 4 as in <see cref="Dims.Steps"/>, and whether they came back in them.</summary>
public readonly record struct Reach(int Far, bool Back)
{
    /// <summary>Worked out while the visits and races of somebody go by, in any order.</summary>
    internal sealed class Sum
    {
        bool _opened, _back, _raced; DateTimeOffset _done = DateTimeOffset.MaxValue, _last = DateTimeOffset.MinValue;
        public void Add(Visit v) { if (v.Opened) { _opened = true; _back |= v.Back; } }
        public void Add(RaceRun r) { _raced = true; if (r.At > _last) _last = r.At; if (r.Finished && r.Until < _done) _done = r.Until; }
        // raced again is a race started after a finish
        public Reach Reach => new(!_raced ? _opened ? 1 : 0 : _done == DateTimeOffset.MaxValue ? 2 : _last > _done ? 4 : 3, _back);
    }
    public static Reach Of(IEnumerable<Visit> visits, IEnumerable<RaceRun> starts) { var s = new Sum(); foreach (var v in visits) s.Add(v); foreach (var r in starts) s.Add(r); return s.Reach; }
    public string Step => Dims.Steps[Far];
    /// <summary>Nothing for somebody who only saw the website.</summary>
    public string? Side => Far == 0 ? null : Back ? "back" : "once";
}

/// <summary>What the figures of a page are counted from: the book, the period, the filters, whether You are in, what the open list holds, and what was typed.</summary>
/// <param name="Only">What the list holds. A visit is asked as well as each of its races.</param>
public sealed record Scope(DeskBook Book, Span Span, IReadOnlyList<KeyValuePair<string, string>> F, bool You = false, Func<Fact, bool>? Only = null, Func<Fact, bool>? Typed = null)
{
    readonly Dictionary<string, Tests> _tests = []; readonly Dictionary<(From, string), Cut> _cuts = [];
    /// <summary>A copy with something else in it has counted nothing yet.</summary>
    Scope(Scope o) { (Book, Span, F, You, Only, Typed) = (o.Book, o.Span, o.F, o.You, o.Only, o.Typed); _tests = []; _cuts = []; }

    // ---- the filters ----
    sealed record Test(Dim D, bool Not, HashSet<string> Any)
    {
        readonly Span[] _spans = D.Key == "began" ? [.. Any.Where(a => a.Length != 10).Select(Span.Of)] : [];
        public bool Has(string v) => Any.Contains(v) || _spans.Length > 0 && Dims.DayOf(v) is { } d && Array.Exists(_spans, s => s.Has(d));
        public bool Fits(IEnumerable<string> values) { foreach (var v in values) if (Has(v)) return !Not; return Not; }
    }
    /// <summary>The filters by what they are about. Those about a race are about one race: a visit fits "gave up" and "Davos" when one of its races is both. How far somebody got
    /// comes last, as it is about what all the others leave.</summary>
    sealed record Tests(Test[] Own, Test[] Race, Test[] Report, Test[] Far, Span At) { public bool Hours { get; } = Own.Any(t => ByStart(t.D)); }
    static bool IsFar(Dim d) => d.Key is "far" or "ever";
    /// <summary>A visit has the hour at which it began, and a race its own.</summary>
    static bool ByStart(Dim d) => d.Key is "hour" or "weekday";
    bool Filtered(string? by) => by != null && F.Any(f => f.Key == by);
    Tests For(string? without)
    {
        if (!Filtered(without)) without = null;
        if (_tests.TryGetValue(without ?? "", out var t)) return t;
        var all = F.Where(f => f.Key != without && Dims.All.ContainsKey(f.Key)).Select(f => { var d = Dims.All[f.Key]; var (not, any) = Dims.Want(d, f.Value); return new Test(d, not, [.. any]); }).ToList(); var at = Span;
        // one day, or one week, is a shorter period
        foreach (var x in all) if (x is { Not: false, Any.Count: 1, D.Key: "day" or "week" }) at = Within(x.D, x.Any.First(), at);
        return _tests[without ?? ""] = new([.. all.Where(x => !IsFar(x.D) && x.D.At is not (Knows.Race or Knows.Report))], [.. all.Where(x => x.D.At == Knows.Race)], [.. all.Where(x => x.D.At == Knows.Report)], [.. all.Where(x => IsFar(x.D))], at);
    }
    static Span Within(Dim d, string key, Span span) => Dims.DayOf(key) is not { } day ? span : span.Cut(day, d.Key == "week" ? day.AddDays(6) : day);

    bool Listed(Fact f) => (Only == null || Only(f)) && (Typed == null || Typed(f));
    bool Counts(Fact f, Tests t)
    {
        if (!You && f.P is { You: true } || !(f is Visit x ? x.On(t.At) : t.At.Has(f.Day)) || !Listed(f)) return false;
        foreach (var o in t.Own) if (!o.Fits(Known(o.D, f, t.At))) return false;
        if (t.Race.Length > 0 && !(f is Visit v ? v.Races.Exists(r => Drove(r, t)) : Array.TrueForAll(t.Race, o => o.Fits(Dims.Values(o.D, f))))) return false;
        return t.Report.Length == 0 || (f is Report p ? Array.TrueForAll(t.Report, o => o.Fits(Dims.Values(o.D, p))) : Broke(f as Visit ?? f.V!, t));
    }
    /// <summary>One of the races of a visit that are counted with it.</summary>
    bool Drove(RaceRun r, Tests t) => t.At.Has(r.Day) && Listed(r) && Array.TrueForAll(t.Race, o => o.Fits(Dims.Values(o.D, r)));
    /// <summary>A visit fits what breaks when one of its reports is all of that, and none is what is left out.</summary>
    static bool Broke(Visit v, Tests t) => !v.Reports.Exists(r => Array.Exists(t.Report, o => o.Not && !o.Fits(Dims.Values(o.D, r)))) && (Array.TrueForAll(t.Report, o => o.Not) || v.Reports.Exists(r => Reported(r, t)));
    static bool Reported(Report r, Tests t) => Array.TrueForAll(t.Report, o => o.Fits(Dims.Values(o.D, r)));
    /// <summary>What a row says of itself in these days. A visit that went on after midnight is on both days, and on the later one it was there from midnight on.</summary>
    static IEnumerable<string> Known(Dim d, Fact f, Span at) => f is not Visit { Days.Length: > 1 } v ? Dims.Values(d, f) : d.Key switch
    {
        "day" => v.Days.Where(at.Has).Select(Dims.Day), "week" => v.Days.Where(at.Has).Select(Dims.Monday).Distinct().Select(Dims.Day),
        "hour" when !at.Has(v.Day) => ["0"], "weekday" when !at.Has(v.Day) => [Dims.WeekdayOf(v.Days.First(at.Has))], _ => Dims.Values(d, f),
    };

    // ---- the rows, and how far their people got ----
    /// <summary>Some rows, before it is asked how far their people got, and the visits and races that this is worked out from.</summary>
    sealed class Cut(IReadOnlyList<Fact> rows, Span at, Func<RaceRun, bool> drove, Func<IReadOnlyList<Visit>> visits, Func<Dictionary<Person, Reach>>? reach = null)
    {
        public IReadOnlyList<Fact> Rows => rows;
        public Span At => at;
        public Func<RaceRun, bool> Drove => drove;
        readonly Lazy<IReadOnlyList<Visit>> _visits = new(visits);
        public IReadOnlyList<Visit> Visits => _visits.Value;
        readonly Lazy<Dictionary<Person, Reach>> _reach = new(reach ?? (Func<Dictionary<Person, Reach>>)(() => { var by = new Dictionary<Person, Reach.Sum>(); foreach (var v in visits()) { if (!by.TryGetValue(v.P!, out var sum)) by[v.P!] = sum = new(); sum.Add(v); foreach (var r in v.Races) if (drove(r)) sum.Add(r); } return by.ToDictionary(x => x.Key, x => x.Value.Reach); }));
        public Dictionary<Person, Reach> Far => _reach.Value;
    }
    IEnumerable<Fact> Source(From from) => from switch { From.Races => Book.Races, From.Reports => Book.Reports, From.Visits => Book.Visits.Where(v => v.Opened), From.Everything => Book.Visits, _ => throw new ArgumentOutOfRangeException(nameof(from)) };
    Cut Root(From from, string? without = null)
    {
        if (!Filtered(without)) without = null; if (_cuts.TryGetValue((from, without ?? ""), out var c)) return c; var t = For(without); IReadOnlyList<Fact> rows = [.. Source(from).Where(r => Counts(r, t))];
        // races in some hours are of visits that began in others
        if (t.Hours && from is (From.Races or From.Reports)) c = OfRows(rows, t.At);
        else c = new(rows, t.At, r => Drove(r, t), () => from == From.Everything ? [.. rows.Cast<Visit>()] : Root(From.Everything, without).Visits);
        return _cuts[(from, without ?? "")] = c;
    }
    static Cut OfRows(IReadOnlyList<Fact> rows, Span at) { var own = rows.OfType<RaceRun>().ToHashSet(); return new(rows, at, own.Count > 0 ? own.Contains : r => at.Has(r.Day), () => [.. rows.Select(r => r.V).OfType<Visit>().Distinct()]); }
    static IReadOnlyList<Fact> Held(Cut c, Tests t) => t.Far.Length == 0 ? c.Rows : [.. c.Rows.Where(r => Array.TrueForAll(t.Far, o => o.Fits(FarOf(o.D, r, c))))];
    static IEnumerable<string> FarOf(Dim d, Fact f, Cut c) => f.P != null && c.Far.TryGetValue(f.P, out var x) && (d.Key == "far" ? x.Step : x.Side) is { } s ? [s] : [];

    /// <summary>The values that a row has among what is counted: a visit has the tracks of those of its races that fit.</summary>
    static IEnumerable<string> Values(Dim d, Fact f, Cut c, Tests t) => IsFar(d) ? FarOf(d, f, c)
        // with a filter on races it is there on the days on which one of those was
        : t.Race.Length > 0 && d.Key is ("day" or "week") && f is Visit { Days.Length: > 1 } x ? x.Races.Where(c.Drove).SelectMany(r => Dims.Values(d, r)).Distinct()
        : f is Visit v && d.At == Knows.Race ? v.Races.Where(c.Drove).SelectMany(r => Dims.Values(d, r)).Distinct()
        : f is not Report && d.At == Knows.Report ? (f as Visit ?? f.V)!.Reports.Where(r => Reported(r, t)).SelectMany(r => Dims.Values(d, r)).Distinct() : Known(d, f, c.At);
    static Dictionary<string, List<T>> Group<T>(IEnumerable<T> rows, Func<T, IEnumerable<string>> of) where T : Fact
    {
        var g = new Dictionary<string, List<T>>(); foreach (var r in rows) foreach (var v in of(r)) { if (!g.TryGetValue(v, out var l)) g[v] = l = []; l.Add(r); } return g;
    }
    /// <summary>The same rows by one thing. Each part is what a scope would hold that is narrowed to its value.</summary>
    static Dictionary<string, Cut> Split(Cut c, Dim d, Tests t)
    {
        var rows = Group(c.Rows, r => Values(d, r, c, t)); if (IsFar(d)) return rows.ToDictionary(g => g.Key, g => new Cut(g.Value, c.At, c.Drove, () => c.Visits, () => c.Far));
        var visits = new Lazy<Dictionary<string, List<Visit>>>(() => Group(c.Visits, r => Values(d, r, c, t)));
        return rows.ToDictionary(g => g.Key, g =>
        {
            var at = d.Key is "day" or "week" ? Within(d, g.Key, c.At) : c.At; if (ByStart(d) && g.Value[0] is not Visit) return OfRows(g.Value, at);
            Func<RaceRun, bool> drove = d.At == Knows.Race ? r => c.Drove(r) && Dims.Values(d, r).Contains(g.Key) : at != c.At ? r => c.Drove(r) && at.Has(r.Day) : c.Drove;
            return new Cut(g.Value, at, drove, () => visits.Value.TryGetValue(g.Key, out var l) ? l : []);
        });
    }

    /// <summary>Everything behind a figure. In no figure are You, unless asked.</summary>
    public IReadOnlyList<Fact> Rows(From from, string? without = null) => Held(Root(from, without), For(without));
    public Figure Total(string measure) { var m = Measures.All[measure]; return m.In(Rows(m.From), For(null).At); }
    /// <summary>The races of a visit that fit, which are the ones that somebody in a narrowed list raced.</summary>
    public IEnumerable<RaceRun> RacesOf(Visit v) => v.Races.Where(r => Drove(r, For(null)));
    /// <summary>The days on which a visit counts as it is narrowed: with a filter on races, those on which one of them was.</summary>
    public IEnumerable<DateOnly> DaysOf(Visit v) => For(null) is { Race.Length: > 0 } ? RacesOf(v).Select(r => r.Day).Distinct() : v.Days;
    /// <summary>Whether a row has any value of this, as somebody can have been brought by nobody.</summary>
    public bool Has(Dim d, Fact f) => Values(d, f, Root(f is RaceRun ? From.Races : f is Report ? From.Reports : From.Everything), For(null)).Any();

    /// <summary>One figure by one thing, and by another inside it. <paramref name="alone"/> leaves out the filter on what it is arranged by, so that a
    /// list of countries narrowed to one still shows the others.</summary>
    public Counted Count(string measure, string? by = null, string? and = null, bool alone = false)
    {
        var m = Measures.All[measure]; var t = For(alone ? by : null); var root = Root(m.From, alone ? by : null); var rows = Held(root, t); var total = m.In(rows, t.At);
        if (by == null) return new(m, null, null, total, rows, [], []) { At = t.At };
        Dim d = Dims.All[by]; var e = and != null && and != by ? Dims.All.GetValueOrDefault(and) : null; var cuts = Split(root, d, t);
        var items = Keys(d, cuts.Keys, t.At).Select(k => Make(d, k, cuts)).ToList();
        if (d.Order == null && !d.Time) items = [.. items.OrderByDescending(i => m.Unit is Unit.Count or Unit.Minutes ? i.F.V ?? 0 : i.F.N).ThenBy(i => i.Label, StringComparer.OrdinalIgnoreCase)];
        if (e == null) return new(m, d, null, total, rows, items, []) { At = t.At };

        // the parts are worked out only where they are looked at, as thousands of people by a hundred cities take a while
        var inner = new Dictionary<string, Dictionary<string, Cut>>(); Dictionary<string, Cut> Inner(string k) => inner.TryGetValue(k, out var x) ? x : inner[k] = cuts.TryGetValue(k, out var c) ? Split(c, e, t) : [];
        var all = Split(root, e, t); IEnumerable<string> known = IsFar(e) ? cuts.Keys.SelectMany(k => Inner(k).Keys).Distinct() : all.Keys;
        var parts = Keys(e, [.. known], t.At).Select(k => Make(e, k, all)).ToList(); if (e.Order == null && !e.Time) parts = [.. parts.OrderByDescending(p => p.Rows.Count).ThenBy(p => p.Label, StringComparer.OrdinalIgnoreCase)];
        // How far somebody got on a day, and the hour at which they were there on it, are asked of that day. So the day is taken first, whichever of the two it is.
        bool turned = IsFar(d) || e.Key is "day" or "week"; var across = new Lazy<Dictionary<string, Dictionary<string, Cut>>>(() => all.ToDictionary(x => x.Key, x => Split(x.Value, d, t)));
        Slot Cell(string k, Slot p) { var c = turned ? across.Value.GetValueOrDefault(p.Key)?.GetValueOrDefault(k) : Inner(k).GetValueOrDefault(p.Key); IReadOnlyList<Fact> l = c == null ? [] : Held(c, t); return new(p.Key, p.Label, m.In(l, c?.At ?? t.At), l); }
        items = [.. items.Select(i => i with { Parts = new Later(() => [.. parts.Select(p => Cell(i.Key, p))]), In = cuts.TryGetValue(i.Key, out var c) ? f => Values(e, f, c, t) : null })];
        return new(m, d, e, total, rows, items, parts) { At = t.At, In = f => Values(e, f, root, t) };

        Slot Make(Dim dim, string key, Dictionary<string, Cut> g) { var c = g.GetValueOrDefault(key); IReadOnlyList<Fact> list = c != null ? Held(c, t) : []; var at = c?.At ?? t.At; return new(key, dim.Label(Book, key), m.In(list, at), list) { At = at }; }
    }
    IEnumerable<string> Keys(Dim d, IReadOnlyCollection<string> there, Span span)
    {
        if (d.Key is "day" or "week")
        {
            var from = span.From is { } f && f > Book.Begins ? f : Book.Begins; var to = span.To is { } t && t < DeskClock.Today ? t : DeskClock.Today; if (from > to) from = to;
            for (var k = d.Key == "week" ? Dims.Monday(from) : from; k <= to; k = k.AddDays(d.Key == "week" ? 7 : 1)) yield return Dims.Day(k);
        }
        else if (d.Order != null) foreach (var k in d.Order(Book)) { if (d.Whole || there.Contains(k)) yield return k; }
        else foreach (var k in d.Time ? there.Order(StringComparer.Ordinal) : there.AsEnumerable()) yield return k;
    }
}
