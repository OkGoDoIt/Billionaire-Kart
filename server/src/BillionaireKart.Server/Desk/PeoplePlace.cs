using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>Somebody in a list, with what they did in the visits that are counted: which races, how far they got, and whether they came back.</summary>
public sealed record Seen(Person P, IReadOnlyList<Visit> Visits, IReadOnlyList<RaceRun> Starts)
{
    public bool Played { get; } = Visits.Any(v => v.Opened);
    readonly Reach _reach = Reach.Of(Visits, Starts);
    /// <summary>0 only the website, 1 opened the game, 2 started a race, 3 finished one, 4 raced again.</summary>
    public int Far => _reach.Far;
    public bool Back => _reach.Back;
    public int Races { get; } = RaceRun.Races(Starts);
    public DateTimeOffset Last { get; } = Visits.Max(v => v.Last);
    /// <summary>Everybody with a visit in this scope, the ones seen last first.</summary>
    public static IReadOnlyList<Seen> In(Scope s) => Of(s, s.Rows(From.Everything).Cast<Visit>());
    public static IReadOnlyList<Seen> Of(Scope s, IEnumerable<Visit> visits) => [.. visits.GroupBy(x => x.P!).Select(g => new Seen(g.Key, [.. g], [.. g.SelectMany(s.RacesOf)])).OrderByDescending(x => x.P.Here).ThenByDescending(x => x.Last)];
}
/// <summary>The same people counted: how many got at least to each step (<see cref="Dims.Steps"/>), and how many of those came back on another day.</summary>
public sealed record Way(int[] At, int[] Back)
{
    public static Way Of(IEnumerable<Seen> people)
    {
        int[] at = new int[5], back = new int[5]; foreach (var s in people) for (int i = 0; i <= s.Far; i++) { at[i]++; if (s.Back) back[i]++; }
        return new(at, back);
    }
    public int Found => At[0]; public int Played => At[1]; public int Raced => At[2]; public int Returned => Back[1];
    public int OnlyLooked => At[0] - At[1];
}

/// <summary>Everybody who found the game, and the lists of them. This is also how people are gathered, said, and drawn elsewhere.</summary>
public static class PeoplePlace
{
    /// <summary>The people behind the open list: everyone with a visit in it, the ones seen last first.</summary>
    public static IReadOnlyList<Seen> Seen(View v) => Desk.Seen.In(v.Scope);
    /// <summary>What is typed finds the same people as the search does.</summary>
    static Func<Fact, bool> Named(View v) { var words = Plain.Words(v.Q); var fits = FinderBook.People(v.Book).Where(x => Plain.Fit(words, x.Name, x.More) > 0).Select(x => x.P).ToHashSet(); return f => f.P != null && fits.Contains(f.P); }

    // ---- one row ----
    static string WayIn(Person p) => p.Came.How switch { "unknown" => p.Devices[0].App, "app" => "our app", _ => "from " + (p.Came.Label.StartsWith("A f", StringComparison.Ordinal) ? "a" + p.Came.Label[1..] : p.Came.Label) };
    public static string Amount(Seen s, bool all) => s.Races > 0 ? Say.Races(s.Races) : s.Played ? all ? "never raced" : "did not race" : "only the website";
    static Markup Row(Seen s, View v, bool byFirst)
    {
        var p = s.P; string?[] bits = v.List.Key == "friends" ? [Known(v.Book, p)] : p.NameIs == NameKind.Label ? [Draw.Spot(p), Say.Cap(WayIn(p)), Amount(s, v.Span.IsAll)] : [p.Now?.City ?? p.Now?.CountryName, p.Devices[0].Label, Amount(s, v.Span.IsAll)];
        return Markup.Of($"{Draw.Face(p, 32)}<span><span class=\"nm\">{Draw.Name(p)}</span>{Draw.Star(p)}{Draw.Tags(p)}<br><span class=\"sb\">{string.Join(" · ", bits.Where(b => !string.IsNullOrEmpty(b)))}</span></span><span class=\"tm\">{(p.Here && !byFirst ? "now" : Say.Listed(byFirst ? p.First : s.Last))}</span>");
    }
    /// <summary>In an order by some amount: that amount at the right, with when they were last here below it, and a line as long as it is.</summary>
    static Markup Row(Seen s, View v, string amount, double part)
    {
        var p = s.P; string?[] bits = [p.NameIs == NameKind.Label ? Draw.Spot(p) : p.Now?.City ?? p.Now?.CountryName, p.NameIs == NameKind.Label ? Say.Cap(WayIn(p)) : p.Devices[0].Label];
        return Markup.Of($"{Draw.Face(p, 32)}<span><span class=\"nm\">{Draw.Name(p)}</span>{Draw.Star(p)}{Draw.Tags(p)}<br><span class=\"sb\">{string.Join(" · ", bits.Where(b => !string.IsNullOrEmpty(b)))}</span>{(part > 0 ? Markup.Of($"<i class=\"amt\" style=\"width:{(part * 100).ToString("0.#", System.Globalization.CultureInfo.InvariantCulture)}%\"></i>") : null)}</span><span class=\"tm\">{(amount.Length > 0 ? Markup.Of($"<b>{amount}</b><br>") : null)}{(p.Here ? "now" : Say.Brief(s.Last))}</span>");
    }
    /// <summary>The list in the order that the owner chose. Those who have none of what it is about stand below the others, the ones seen last first.</summary>
    static IReadOnlyList<Item> Sorted(View v, List<Seen> shown)
    {
        var by = (PeopleSort)Orders.Chosen(v.List, v.Screen.Ask.Sort);
        if (by.Key is PeopleSort.Last) return [.. shown.Select(s => Item(s, v))];
        if (by.Key is PeopleSort.First) return [.. shown.OrderByDescending(s => s.P.First).Select(s => Item(s, v, byFirst: true))];
        if (by.Key == "name") return [.. shown.OrderBy(s => Draw.Name(s.P), StringComparer.OrdinalIgnoreCase).Select(s => new Item(s.P.Key, null, () => Row(s, v, "", 0)))];
        var all = shown.Select(s => (S: s, N: by.Amount(s, v))).ToList(); double most = Math.Max(1e-9, all.Max(x => x.N) ?? 0);
        return [.. all.Where(x => x.N != null).OrderByDescending(x => x.N).ThenByDescending(x => x.S.Last).Select(x => new Item(x.S.P.Key, null, () => Row(x.S, v, by.Says(x.N!.Value, x.S), by.Line ? x.N.Value / most : 0))),
            .. all.Where(x => x.N == null).Select(x => new Item(x.S.P.Key, by.None, () => Row(x.S, v, "", 0)))];
    }
    /// <summary>Why somebody is one of the owner's friends (BookLoader has the rule).</summary>
    static string Known(DeskBook b, Person p)
    {
        string? with = b.You is { } you ? PairPage.Shared(you, p, " together") : null, why = p.By != null && p.By == b.You ? "You brought them" : p.Star ? "You named them" : null;
        return why == null ? Say.Cap(with ?? "") : with == null ? why : $"{why}, {with.Replace(' ', '\u00a0')}";
    }
    static Item Item(Seen s, View v, bool byFirst = false) => new(s.P.Key, v.List.Key == "here" ? null : s.P.Here && !byFirst ? "Here now" : Say.ListHead(DeskClock.Day(byFirst ? s.P.First : s.Last)), () => Row(s, v, byFirst));

    // ---- the sentences ----
    /// <summary>"none", "8", or of so many that it is of "both" or "all".</summary>
    internal static string Part(int n, int of) => n == 0 ? "none" : n < of ? Say.Mid(n) : of == 2 ? "both" : "all";
    /// <summary>The same at the beginning of a sentence.</summary>
    internal static string First(int n, int of) => Say.Cap(n > 0 && n < of ? Say.Word(n) : Part(n, of));
    static readonly Dictionary<string, string> Did = new()
    {
        [Dims.FoundIt] = "only saw the website", [Dims.Opened] = "opened the game and did not race", [Dims.Started] = "raced and did not finish", [Dims.FinishedOne] = "finished one race and stopped", [Dims.Again] = "finished a race and raced again",
        [Dims.Least(Dims.FoundIt)] = "found the game", [Dims.Least(Dims.Opened)] = "played", [Dims.Least(Dims.Started)] = "raced", [Dims.Least(Dims.FinishedOne)] = "finished a race",
    };
    static string[]? Steps(View v) => v["far"] is { } f ? Dims.Want(Dims.All["far"], f).Any : null;
    /// <summary>What the people did that the list is narrowed to: "raced", or "opened the game and did not race or finished one race and stopped".</summary>
    internal static string? DidOf(View v) => Steps(v) is not { Length: > 0 } any ? null : Did.GetValueOrDefault(string.Join('|', any)) ?? (any.All(Did.ContainsKey) ? Dims.Or(any.Select(s => Did[s])) : null);
    /// <summary>The list is also of people who only saw the website.</summary>
    internal static bool Lookers(View v) => Steps(v)?.Contains(Dims.FoundIt) == true;
    /// <summary>"28 people in the United States played since Dec 15."</summary>
    /// <param name="way">How they came, in a list of those who came so: "came through a friend". It is what they did, or where a day is chosen, who they are.</param>
    public static Markup Crowd(View v, int n, string adjective = "", string did = "played", string? way = null)
    {
        var who = v.Who(n, way); if (way != null && who.Length == 0) did = way; var step = DidOf(v); var verb = step == null ? did : did is "" or "played" ? step : $"{did} and {step}";
        // everybody who was new in this very period is new, and nobody needs to hear the period twice
        bool began = Began(v), fresh = began && v.Besides.Length == 0; var when = v.When; if (began && !fresh) (who, when) = (" who " + v.Newly(n), v.Besides); if (fresh && adjective.Length == 0) adjective = "new "; string[] told = [.. step == null ? Array.Empty<string>() : ["far"], .. began || v.NewTwice ? new[] { "began" } : [], .. v.List.Key == "back" ? ["back", "ever"] : v.List.Key == "new" ? new[] { "back" } : []]; var phrase = v.Phrase(told);
        return Markup.Of($"<b>{Say.Num(n)} {adjective}{(n == 1 ? "person" : "people")}{phrase}{who}{(verb.Length > 0 ? " " + verb : "")}{when}.</b>");
    }
    /// <summary>Narrowed to those who were new in the very period.</summary>
    internal static bool Began(View v) => v["began"] != null && v["began"] == v.Span.Key && !v.List.Cohort;
    /// <summary>" 9 raced, and 2 came back." What the list was narrowed to is not said again.</summary>
    public static string Both(View v, Way w, int n)
    {
        int raced = w.Raced, back = w.Returned; if (n == 0 || Lookers(v)) return "";
        // of a first day nobody has come back yet
        if (v.List.Key == "new") return v["far"] != null ? "" : n == 1 ? raced > 0 ? " They raced that day." : " They did not race that day." : $" {First(raced, n)} raced on their first day.";
        bool sides = v["back"] != null || v["ever"] != null;
        if (v["far"] != null || sides) return n < 2 || sides ? "" : $" {First(back, n)} came back.";
        if (n == 1) return raced > 0 && back > 0 ? " They raced, and came back." : raced > 0 ? " They raced." : back > 0 ? " They came back, and did not race." : " They did not race.";
        return raced + back == 0 ? " None raced or came back." : $" {First(raced, n)} raced, and {Part(back, n)} came back.";
    }
    /// <summary>" Seven more only saw the website.", with a link to them.</summary>
    public static Markup OnlyLooked(View v, Way w) => v["far"] != null || w.OnlyLooked == 0 || v.List.Timeless ? Markup.Empty : Markup.Of($" <a class=\"lk m\" href=\"{v.Ask.With("far", Dims.FoundIt)}\">{Say.Cap(Say.Word(w.OnlyLooked))} more only saw the website.</a>");

    static Gathered People(View v, Func<IReadOnlyList<Seen>, Way, int, Markup> say)
    {
        var all = Seen(v).ToList(); var w = Way.Of(all); var shown = Lookers(v) ? all : [.. all.Where(s => s.Played)];
        var text = shown.Count > 0 ? say(shown, w, shown.Count) + OnlyLooked(v, w) : w.OnlyLooked > 0 ? Markup.Of($"<b>Nobody{v.Phrase()} played{v.When}.</b>") + OnlyLooked(v, w) : Markup.Empty;
        return new(text, Sorted(v, [.. shown]), shown.Count);
    }
    static Func<View, Markup> Nobody(string did) => v => Markup.Of($"Nobody{v.Phrase("far")} {DidOf(v) ?? did}{v.Within}.");
    static Markup More(string text) => Markup.Of($"{text}");
    static Func<Fact, bool> Who(Func<Person, bool> test) => f => f.P != null && test(f.P);
    const string Looks = "Name, city, country, or device";

    public static readonly IReadOnlyList<DeskList> Lists =
    [
        new(Place.People, "here", "Here now", Kind.People)
        {
            Timeless = true, Hint = Looks, Typed = Named, Empty = "Nobody is here now.", Only = _ => Who(p => p.Here), Sheet = PersonPage.Of,
            Gather = v => People(v, (all, w, n) =>
            {
                string[] then = ["hour", "weekday", "day", "week"]; var when = then.Where(k => v[k] != null).Select(k => (Not: Dims.Want(v[k]!).Not, Said: Dims.WantPhrase(v.Book, Dims.All[k], v[k]!))).OrderBy(x => x.Not).ToList();
                var b = Markup.Of($"<b>{Say.People(n)}{v.Phrase(then)} {(n == 1 ? "is" : "are")} here now{(when.Count == 0 ? "" : $", and {(n == 1 ? "was" : "were")} here{string.Concat(when.Select(x => (x.Not ? ", " : " ") + x.Said))}")}.</b>");
                if (n < 2 || when.Count > 0 || v.F.Any(f => f.Key is "far" or "back" or "ever" or "days" or "many" || Dims.All[f.Key].At == Knows.Race)) return b;
                int raced = all.Count(s => s.P.Raced > 0), before = all.Count(s => s.P.Visits.Exists(x => x.Opened && x.Back));
                return b + More($" {(raced == n ? "All of them have raced" : raced > 0 ? $"{Say.Cap(Say.Word(raced))} {(raced == 1 ? "has" : "have")} raced" : "Nobody has raced yet")}, and {(before == n ? "all have been here before" : before > 0 ? $"{Say.Mid(before)} {(before == 1 ? "has" : "have")} been here before" : "all are new")}.");
            }),
        },
        new(Place.People, "today", "Played today", Kind.People)
        {
            Fixed = "today", Same = (v, _) => v.F, Hint = Looks, Typed = Named, Empty = "Nobody has played yet today.", None = Nobody("played"), Sheet = PersonPage.Of,
            Gather = v => People(v, (all, w, n) =>
            {
                if (v["far"] != null || v["back"] != null || v["ever"] != null) return Crowd(v, n) + More(Both(v, w, n)); int fresh = all.Count(s => s.Visits.Any(x => x.Opened && !x.Back));
                if (n == 1) return Crowd(v, n) + More(fresh == 0 ? Both(v, w, n) : $" They are new, and {(w.Raced > 0 ? "raced" : "did not race")}.");
                return Crowd(v, n) + More($" {First(fresh, n)} {(fresh == 1 ? "is" : "are")} new, and {Part(w.Returned, n)} came back. {First(w.Raced, n)} raced.");
            }),
        },
        new(Place.People, "new", "New this week", Kind.People)
        {
            Title = s => s.Key switch { "today" => "New today", "yesterday" => "New yesterday", "7" => "New this week", "30" => "New in 30 days", "90" => "New in 90 days", _ => "New" }, Default = "7", Hint = Looks, Typed = Named, Empty = "Nobody new.", None = v => Markup.Of($"Nobody new{v.Phrase("back")}{v.Within}."), Sheet = PersonPage.Of,
            Only = _ => f => (f as Visit ?? f.V) is { Back: false }, Same = (v, _) => v.With("back", "new"), Gather = v => People(v, (_, w, n) => Crowd(v, n, "new ", "") + More(Both(v, w, n))),
        },
        new(Place.People, "back", "Came back", Kind.People)
        {
            Hint = Looks, Typed = Named, Empty = "Nobody has come back yet.", None = v => Markup.Of($"Nobody{v.Phrase("back", "ever")} came back{v.Within}."), Only = _ => f => (f as Visit ?? f.V) is { Back: true, Opened: true }, Same = (v, _) => v.With("back", "back"), Sheet = PersonPage.Of,
            Gather = v => People(v, (_, w, n) => Crowd(v, n, did: "came back") + More(v["far"] != null || Lookers(v) ? "" : n == 1 ? w.Raced > 0 ? " They raced." : " They did not race." : w.Raced == 0 || w.Raced == n ? $" {First(w.Raced, n)} raced." : $" {Say.Num(w.Raced)} of them raced{(Say.Share(w.Raced, n) is { Length: > 0 } s ? $" ({s})" : "")}, and {Say.Num(n - w.Raced)} did not.")),
        },
        new(Place.People, "friends", "Your friends", Kind.People)
        {
            Hint = Looks, Typed = Named, Empty = "No friend of yours was here.", None = v => Markup.Of($"No friend of yours{v.Phrase()} was here{v.Within}."), Only = _ => Who(p => p.Friend), Sheet = PersonPage.Of,
            Gather = v => People(v, (_, w, n) => Markup.Of($"<b>{Say.Num(n)} of your friends{v.Phrase("far")} {DidOf(v) ?? "played"}{v.When}.</b>") + More(Both(v, w, n))),
        },
        new(Place.People, "all", "Everyone", Kind.People) { Same = (v, _) => v.F, Hint = Looks, Typed = Named, Empty = "Nobody has played yet.", None = Nobody("played"), Sheet = PersonPage.Of, Gather = v => People(v, (_, w, n) => Crowd(v, n) + More(Both(v, w, n))) },
        NotPlayers.List,
    ];
}
