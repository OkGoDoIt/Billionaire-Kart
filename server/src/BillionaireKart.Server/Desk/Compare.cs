namespace BillionaireKart.Server.Desk;

/// <summary>Two lists, or two values, side by side: the same rows of figures, the differences plain to see, and who is in each. The first is the open list, and the
/// second stands in the address too ("all~on:phone"), so that a pair can be kept and sent like any screen.</summary>
public static class Compare
{
    sealed record One(View V, DeskList L, IReadOnlyList<KeyValuePair<string, string>> F);
    /// <summary>One figure of one side. With <paramref name="Of"/> it is a part of so many.</summary>
    sealed record Row(string Name, string? Said, double Value, int? Of = null);
    static readonly (Place Place, string Name, (string List, string? Dim, string? Value) A, (string List, string? Dim, string? Value) B)[] Ready =
    [
        (Place.People, "Phones and computers", ("all", "on", "phone"), ("all", "on", "computer")), (Place.People, "Our app and browsers", ("all", "app", "our app"), ("all", "app", "!our app")),
        (Place.People, "Came back and came on one day", ("all", "ever", "back"), ("all", "ever", "once")), (Place.People, "New this week and came back", ("new", null, null), ("back", null, null)),
        (Place.Racing, "Phones and computers", ("all", "on", "phone"), ("all", "on", "computer")), (Place.Racing, "Relaxed and Competitive", ("all", "skill", "easy"), ("all", "skill", "normal")), (Place.Racing, "Competitive and Ruthless", ("all", "skill", "normal"), ("all", "skill", "hard")), (Place.Racing, "Online and not online", ("all", "online", "online"), ("all", "online", "alone")), (Place.Racing, "Classic and Smooth steering", ("all", "steering", "classic"), ("all", "steering", "smooth")),
    ];
    static Kind? KindOf(Place p) => p switch { Place.People => Kind.People, Place.Racing => Kind.Races, _ => null };
    static IEnumerable<DeskList> ListsOf(Place p) => Lists.In(p).Where(l => l.Kind == KindOf(p) && !l.Groups);
    static IReadOnlyList<KeyValuePair<string, string>> Put(IEnumerable<KeyValuePair<string, string>> f, string? dim, string? value) => dim == null ? [.. f] : [.. f.Where(x => x.Key != dim), new(dim, value!)];

    // ---- which two ----
    /// <summary>The menu of pairs worth comparing for the open list, or nothing where there are none. What the list is narrowed to stays on both sides.</summary>
    public static Markup Pairs(Screen d)
    {
        var place = d.Ask.Place; if (KindOf(place) != d.List.Kind || d.List.Groups) return Markup.Empty; var bare = d.Ask with { Id = null, Q = "", M = null, By = null, And = null };
        Markup Link(Ask to, string text) => Markup.Of($"<a role=\"menuitem\" href=\"{to}\">{text}</a>");
        var own = d.Ask.F.Where(f => Dims.All.ContainsKey(f.Key)).Select(f => Link(bare with { Beside = Ask.Side(d.List.Key, d.Ask.F.Select(x => x.Key == f.Key ? KeyValuePair.Create(x.Key, Not(x.Value)) : x)) }, $"{Dims.WantWord(d.Book, Dims.All[f.Key], f.Value)} and the others")).ToList();
        var ready = Ready.Where(p => p.Place == place && ListsOf(place).Any(l => l.Key == p.A.List) && ListsOf(place).Any(l => l.Key == p.B.List)).Select(p => Link(bare with { ListKey = p.A.List, F = Put(d.Ask.F, p.A.Dim, p.A.Value), Beside = Ask.Side(p.B.List, Put(d.Ask.F, p.B.Dim, p.B.Value)) }, p.Name));
        return Markup.Of($"{own}{(own.Count > 0 ? Markup.Raw("<hr>") : null)}{ready}");
    }
    static string Not(string value) => value[0] == '!' ? value[1..] : "!" + value;
    /// <summary>Those with one value beside all the others, from an address that is narrowed to it. Null where the place cannot be narrowed by it.</summary>
    public static Ask? With(Screen d, Place place, Ask narrowed, string dim)
    {
        if (KindOf(place) is not { } kind || narrowed.F.Any(f => !Dims.Fits(kind, f.Key)) || narrowed[dim] is not { } value) return null;
        return narrowed.Go(place, "all", narrowed.F) with { Beside = Ask.Side("all", Put(narrowed.F, dim, Not(value))) };
    }

    static One Side(Screen d, string list, IReadOnlyList<KeyValuePair<string, string>> f)
    {
        var place = d.Ask.Place; var all = ListsOf(place).ToList(); var l = all.FirstOrDefault(x => x.Key == list) ?? all.FirstOrDefault(x => x.Key == "all") ?? all[0]; var own = f.Where(x => Dims.Fits(l.Kind, x.Key)).ToList();
        return new(d.Side(l, own), l, own);
    }
    static string ListName(One s) => s.L.Title?.Invoke(s.V.Span) ?? s.L.Name;
    /// <summary>What a side is called: its list, and what only it is narrowed to.</summary>
    static string Name(One s, IReadOnlyCollection<string> both)
    {
        var own = s.F.Where(f => !both.Contains(f.Key)).Select(f => Dims.WantWord(s.V.Book, Dims.All[f.Key], f.Value)).ToList();
        return own.Count == 0 ? ListName(s) : (s.L.Key == "all" ? "" : ListName(s) + ", ") + string.Join(", ", own);
    }

    // ---- the figures ----
    static List<Row> Figures(One s, IReadOnlyList<Seen>? people)
    {
        var scope = s.V.Scope; var rows = new List<Row>();
        Row Of(string name, string measure) { var m = Measures.All[measure]; var f = scope.Total(measure); return m.Unit == Unit.Share ? new(name, Say.Num(f.Hit ?? 0), f.Hit ?? 0, f.N) : new(name, m.Counts || f.N > 0 && f.V != null ? Measures.Write(m, f) : null, f.V ?? 0); }
        if (people != null)
        {
            var w = Way.Of(people); int n = w.Played, races = (int)(scope.Total("races").V ?? 0); Row Part(string name, int k) => new(name, Say.Num(k), k, n);
            rows.AddRange([new("People who played", Say.Num(n), n), new("Only saw the website", Say.Num(w.OnlyLooked), w.OnlyLooked), Part("Started a race", w.Raced), Part("Finished a race", w.At[3]), Part("Finished, and raced again", w.At[4]), Part("Came back another day", w.Returned),
                new("Races", Say.Num(races), races), new("Races for each who raced", w.Raced > 0 ? ((double)people.Sum(p => p.Races) / w.Raced).ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) : null, 0), Of("Time in a visit", "stay"), Of("Visits that crashed", "crashed"), Of("Loading time", "load"), Of("Frames a second", "fps")]);
            return rows;
        }
        var all = scope.Rows(From.Races).Cast<RaceRun>().ToList(); int over = all.Count(r => r.Over); Row End(string name, string end) { int k = all.Count(r => r.End == end); return new(name, Say.Num(k), k, over); }
        rows.AddRange([Of("Races", "races"), new("Starts", Say.Num(all.Count), all.Count), Of("People", "racers"), End("Finished", "finished"), End("Started over", "restarted"), End("Gave up", "quit"), End("Crashed", "crashed"), End("Closed the game", "closed"), Of("Won", "won"), Of("Raced again that day", "again"), Of("Average place", "place"), Of("Race time", "time"), Of("Wall hits in a race", "walls"), Of("Falls in a race", "falls"), Of("Slow races", "slow"), Of("Frames a second", "fps")]);
        return rows;
    }
    /// <summary>Far enough apart that chance alone would rarely do it.</summary>
    static bool Wide(Row x, Row y) => x.Of is >= 8 and int n && y.Of is >= 8 and int k && Math.Abs(x.Value / n - y.Value / k) >= Math.Max(.08, 1.64 * Math.Sqrt(.25 / n + .25 / k));

    // ---- the screen ----
    public static Markup Middle(View v)
    {
        var d = v.Screen; var (list, f) = Ask.Unside(d.Ask.Beside!); var a = Side(d, d.List.Key, d.Ask.F); var b = Side(d, list, f); bool folk = d.Ask.Place == Place.People;
        // what both are narrowed to is said once, above
        var both = a.F.Where(x => b.F.Any(y => y.Key == x.Key && y.Value == x.Value)).Select(x => x.Key).ToHashSet(); string nameA = Name(a, both), nameB = Name(b, both);
        var seenA = folk ? PeoplePlace.Seen(a.V) : null; var seenB = folk ? PeoplePlace.Seen(b.V) : null; var rowsA = Figures(a, seenA); var rowsB = Figures(b, seenB); var ask = d.Ask with { Id = null, Q = "" };
        // nobody needs to be told that of those who came back all came back
        bool Told(string dim) => a.F.Concat(b.F).Any(x => x.Key == dim && !both.Contains(dim)); bool Plain(string row) => row switch { "Came back another day" => Told("back") || Told("ever") || Told("days") || a.L.Key is "back" or "new" || b.L.Key is "back" or "new", "Started a race" or "Finished a race" or "Finished, and raced again" => Told("far") || Told("many"), "Finished" or "Gave up" or "Started over" or "Crashed" or "Closed the game" => Told("end") || Told("spot") || Told("place"), "Won" => Told("place"), _ => false };
        var lines = rowsA.Zip(rowsB).Where(x => x.First.Said != null || x.Second.Said != null).Select(x => { bool wide = Wide(x.First, x.Second) && !Plain(x.First.Name); double gap = wide ? x.First.Value / x.First.Of!.Value - x.Second.Value / x.Second.Of!.Value : 0; return (x.First, x.Second, Gap: gap); }).ToList();
        var shared = a.F.Where(x => both.Contains(x.Key)).Select(x => { var word = Dims.WantWord(d.Book, Dims.All[x.Key], x.Value); return Markup.Of($"<span class=\"tok\"><span>{(Dims.Want(Dims.All[x.Key], x.Value) is (false, var any) ? Markup.Join(any.Take(3).Select(k => Glyphs.Of(d.Book, x.Key, k))) : null)}{word}</span><a href=\"{ask with { F = [.. d.Ask.F.Where(y => y.Key != x.Key)], Beside = Ask.Side(b.L.Key, b.F.Where(y => y.Key != x.Key)) }}\" aria-label=\"Remove {word}\">{Draw.Icon("close")}</a></span>"); }).ToList();
        var swap = ask with { ListKey = b.L.Key, F = b.F, Beside = Ask.Side(a.L.Key, a.F) }; bool dated = a.L.Fixed == null && !a.L.Timeless, apart = !dated || a.V.Span != b.V.Span || b.L.Timeless;
        return Markup.Of($"""
            <div class="bs" id="list"><div class="bs-top"><a class="quiet" style="margin-left:-10px" href="{ask with { Beside = null }}" data-close>{Draw.Icon("back")}Back to one list</a><span class="bs-do">{(dated ? Shell.SpanButton(d, counts: false) : null)}<a class="quiet" href="{swap}" data-stay data-k="swap">Swap</a></span></div>
            <h1 class="bs-t">Side by side</h1>{(lines.Any(l => l.Gap != 0) ? Markup.Raw("<p class=\"m s\">Green marks a difference too large to be chance.</p>") : null)}
            {(shared.Count > 0 ? Markup.Of($"<div class=\"chips bs-both\"><span class=\"m s\">Both:</span>{shared}</div>") : null)}
            <div class="bs-grid"><div class="bs-h l">{Picker(d, a, b, both, true)}{(apart ? When(a) : null)}</div><div class="bs-h c"></div><div class="bs-h">{Picker(d, b, a, both, false)}{(apart ? When(b) : null)}</div>
            {lines.Select(l => Markup.Of($"<div class=\"bs-r {(l.Gap != 0 ? "gap" : "")}\">{Cell(l.First, "l", l.Gap > 0)}<div class=\"mid\">{l.First.Name}</div>{Cell(l.Second, "r", l.Gap < 0)}</div>"))}</div>
            {Together(a, b, seenA, seenB)}<div class="bs-who">{Who(d, a, nameA, seenA)}{Who(d, b, nameB, seenB)}</div></div>
            """);
    }
    static Markup When(One s) => s.L.Timeless ? Markup.Empty : Markup.Of($"<p class=\"m s\">{s.V.Span.Name(s.V.Book.Begins)}</p>");
    static Markup Cell(Row r, string side, bool more)
    {
        if (r.Said == null) return Markup.Of($"<div class=\"{side}\"><span class=\"m s\">not on record</span></div>"); double part = r.Of is > 0 and int n ? r.Value / n : 0;
        return Markup.Of($"<div class=\"{side} {(more ? "more-of" : "")}\"><span class=\"v\">{r.Said}</span>{(r.Of is int of ? Markup.Of($"<span class=\"of n nw\">{(Say.Share((int)r.Value, of) is { Length: > 0 } s ? s : of > 0 ? $"of {Say.Num(of)}" : "")}</span><span class=\"b\">{(part > 0 ? Markup.Of($"<i style=\"width:{part * 100}%\"></i>") : null)}</span>") : null)}</div>");
    }

    /// <summary>One side can be any list, or anybody with one value. What both sides share stays.</summary>
    static Markup Picker(Screen d, One me, One other, IReadOnlyCollection<string> both, bool first)
    {
        var place = d.Ask.Place; var shared = me.F.Where(x => both.Contains(x.Key)).ToList(); var ask = d.Ask with { Id = null, Q = "" }; string Key(string list, IEnumerable<KeyValuePair<string, string>> f) => Ask.Side(list, f.OrderBy(x => x.Key, StringComparer.Ordinal)); var now = Key(me.L.Key, me.F); bool found = false;
        Markup Opt(string list, IReadOnlyList<KeyValuePair<string, string>> f, string text)
        {
            bool on = !found && Key(list, f) == now; found |= on; var to = first ? ask with { ListKey = list, F = f } : ask with { Beside = Ask.Side(list, f) }; return Markup.Of($"<option value=\"{to}\"{(on ? Markup.Raw(" selected") : null)}>{text}</option>");
        }
        var kind = KindOf(place)!.Value; var measure = place == Place.People ? "people" : "races"; var all = d.Side(ListsOf(place).FirstOrDefault(l => l.Key == "all") ?? me.L, shared).Scope;
        var lists = ListsOf(place).Select(l => Opt(l.Key, shared, l.Title?.Invoke(l.SpanOf(d.Ask.In)) ?? l.Name)).ToList();
        var groups = Dims.List.Where(x => x.Group is "Who" or "Device" or "Race" && x.Key is not ("who" or "by" or "first" or "spot") && Dims.Fits(kind, x.Key) && !both.Contains(x.Key)).Select(x =>
        {
            var items = d.Book.Keep($"side:{measure}:{x.Key}:{all.Span.Key}:{all.You}:{Ask.Side("", shared)}", () => all.Count(measure, x.Key).Items.Where(i => i.F.N > 0).Take(14).Select(i => i with { Rows = [] }).ToList()); return items.Count == 0 ? Markup.Empty : Markup.Of($"<optgroup label=\"{x.Name}\">{items.Select(i => Opt("all", Put(shared, x.Key, i.Key), i.Label))}</optgroup>");
        }).ToList();
        var own = found ? null : Opt(me.L.Key, me.F, Name(me, both));
        return Markup.Of($"<label class=\"bs-n\"><span aria-hidden=\"true\">{Name(me, both)}{Draw.Icon("down")}</span><select data-go data-k=\"side-{(first ? "a" : "b")}\" aria-label=\"{(first ? "First" : "Second")} group\">{own}<optgroup label=\"Lists\">{lists}</optgroup>{groups}</select></label>");
    }

    /// <summary>Who is on both sides, as one person can have a phone and a computer.</summary>
    static Markup Together(One a, One b, IReadOnlyList<Seen>? x, IReadOnlyList<Seen>? y)
    {
        var there = Folk(b, y).Select(p => p.P).ToHashSet(); int n = Folk(a, x).Count(p => there.Contains(p.P)); return n == 0 ? Markup.Empty : Markup.Of($"<p class=\"bs-same\">{Say.Cap(Say.Word(n))} {(n == 1 ? "person is" : "people are")} on both sides.</p>");
    }
    static List<(Person P, string Amount)> Folk(One s, IReadOnlyList<Seen>? seen) => seen != null
        ? [.. seen.Where(x => x.Played).OrderByDescending(x => x.Races).ThenByDescending(x => x.Last).Select(x => (x.P, PeoplePlace.Amount(x, s.V.Span.IsAll)))]
        : [.. s.V.Scope.Rows(From.Races).Where(r => r.P != null).GroupBy(r => r.P!).Select(g => (g.Key, N: RaceRun.Races(g.Cast<RaceRun>()), Last: g.Max(r => r.At))).OrderByDescending(x => x.N).ThenByDescending(x => x.Last).Select(x => (x.Key, Say.Races(x.N)))];
    static Markup Who(Screen d, One s, string name, IReadOnlyList<Seen>? seen)
    {
        var all = Folk(s, seen); var list = d.Ask.Go(d.Ask.Place, s.L.Key, s.F);
        return Markup.Of($"<div><div class=\"far-h\"><span><b>{name}</b></span>{(all.Count > 0 ? Markup.Of($"<a class=\"lk\" href=\"{list}\">Open the list</a>") : null)}</div>{(all.Count > 0 ? Markup.Of($"<div class=\"fkl\">{all.Take(10).Select(p => Draw.PersonRow(d, p.P, right: Markup.Of($"{p.Amount}")))}</div>{(all.Count > 10 ? Markup.Of($"<p class=\"m s\" style=\"padding-top:6px\">And {Say.Num(all.Count - 10)} more</p>") : null)}") : Markup.Raw("<p class=\"m\" style=\"padding:8px 0\">Nobody</p>"))}</div>");
    }
}
