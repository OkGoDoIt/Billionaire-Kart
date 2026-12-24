using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>Somebody in a list, with what they did in the period: which visits count, how far they got, and whether they came back.</summary>
public sealed record Seen(Person P, IReadOnlyList<Visit> Visits)
{
    public bool Played { get; } = Visits.Any(v => v.Opened);
    /// <summary>0 only the website, 1 opened the game, 2 started a race, 3 finished one, 4 raced again.</summary>
    public int Far { get; } = Dims.Far(Visits);
    public int Races { get; } = Visits.Sum(v => v.Races.Count);
    public bool Back { get; } = Visits.Any(v => v.Opened && v.Day > P.FirstPlayed);
    public DateTimeOffset Last { get; } = Visits.Max(v => v.Last);
}
/// <summary>The same people counted: how many got at least to each step (<see cref="Dims.Steps"/>), and how many of those came back another day.</summary>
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
    public static IReadOnlyList<Seen> Seen(View v) => [.. v.Scope.Rows(From.Everything).Cast<Visit>().GroupBy(x => x.P!).Select(g => new Seen(g.Key, [.. g])).OrderByDescending(s => s.P.Here).ThenByDescending(s => s.Last)];
    static bool Named(View v, Person p) => v.Says([p.Name, p.You ? "you" : "", .. p.Typed, .. p.Online.Select(o => o.Name), p.Now?.City, p.Now?.CountryName, p.Home?.City, .. p.Devices.SelectMany(d => new[] { d.Label, d.App, d.System }), p.Came.Label]);

    // ---- one row ----
    static string WayIn(Person p) => p.Came.How switch { "unknown" => p.Devices[0].App, "app" => "our app", _ => "from " + (p.Came.Label.StartsWith("A f", StringComparison.Ordinal) ? "a" + p.Came.Label[1..] : p.Came.Label) };
    public static string Amount(Seen s, bool all) => s.Races > 0 ? Say.Races(s.Races) : s.Played ? all ? "never raced" : "did not race" : "only the website";
    static Markup Row(Seen s, View v, bool byFirst)
    {
        var p = s.P; string?[] bits = p.NameIs == NameKind.Label ? [Draw.Spot(p), Say.Cap(WayIn(p)), Amount(s, v.Span.IsAll)] : [p.Now?.City ?? p.Now?.CountryName, p.Devices[0].Label, Amount(s, v.Span.IsAll)];
        return Markup.Of($"{Draw.Face(p, 32)}<span><span class=\"nm\">{Draw.Name(p)}</span>{Draw.Star(p)}{Draw.Tags(p)}<br><span class=\"sb\">{string.Join(" · ", bits.Where(b => !string.IsNullOrEmpty(b)))}</span></span><span class=\"tm\">{(p.Here && !byFirst ? "now" : Say.Brief(byFirst ? p.First : s.Last))}</span>");
    }
    static Item Item(Seen s, View v, bool byFirst = false) => new(s.P.Key, v.List.Key == "here" ? null : s.P.Here && !byFirst ? "Here now" : Say.ListHead(DeskClock.Day(byFirst ? s.P.First : s.Last)), () => Row(s, v, byFirst));

    // ---- the sentences ----
    static string None(int n, string does) => n == 0 ? "none " + does : $"{Say.Num(n)} {does}";
    static readonly string[] Did = ["only saw the website", "opened the game and did not race", "raced and did not finish", "finished one race and stopped", "raced again"];
    internal static string? DidOf(View v) => v["far"] switch
    {
        null => null, var f when Dims.WantPhrase(v.Book, Dims.All["far"], f) is var s && s.StartsWith("who raced", StringComparison.Ordinal) && f.Contains('|') => "raced", $"{Dims.FinishedOne}|{Dims.Again}" => "finished a race",
        var f when !f.StartsWith('!') && !f.Contains('|') && Array.IndexOf(Dims.Steps, f) is >= 0 and var i => Did[i], _ => null,
    };
    /// <summary>"28 people in the United States played since Dec 15."</summary>
    public static Markup Crowd(View v, int n, string adjective = "", string did = "played")
    {
        var step = DidOf(v); var verb = step == null ? did : did is "" or "played" ? step : $"{did} and {step}"; var phrase = step == null ? v.Phrase() : v.Phrase("far");
        return Markup.Of($"<b>{Say.Num(n)} {adjective}{(n == 1 ? "person" : "people")}{phrase}{(verb.Length > 0 ? " " + verb : "")}{v.When}.</b>");
    }
    /// <summary>" 9 raced, and 2 came back." What the list was narrowed to is not said again.</summary>
    public static string Both(View v, Way w, int n)
    {
        int raced = w.Raced, back = w.Returned; if (n == 0 || v["far"] == Dims.FoundIt) return "";
        if (v["far"] != null || v["back"] != null) return n < 2 || v["back"] != null ? "" : $" {(back == n ? n == 2 ? "Both" : "All" : back > 0 ? Say.Num(back) : "None")} came back.";
        if (n == 1) return raced > 0 && back > 0 ? " They raced, and came back." : raced > 0 ? " They raced." : back > 0 ? " They came back, and did not race." : " They did not race.";
        if (raced == n) return $" {(n == 2 ? "Both" : "All")} raced, and {(back == n ? n == 2 ? "both" : "all" : back > 0 ? Say.Num(back) : "none")} came back.";
        return raced > 0 ? $" {Say.Num(raced)} raced, and {(back > 0 ? Say.Num(back) : "none")} came back." : back > 0 ? $" None raced, and {Say.Num(back)} came back." : " None raced or came back.";
    }
    /// <summary>" Seven more only saw the website.", with a link to them.</summary>
    public static Markup OnlyLooked(View v, Way w) => v["far"] != null || w.OnlyLooked == 0 || v.List.Timeless ? Markup.Empty : Markup.Of($" <a class=\"lk m\" href=\"{v.Ask.With("far", Dims.FoundIt)}\">{Say.Cap(Say.Word(w.OnlyLooked))} more only saw the website.</a>");

    static Gathered People(View v, Func<IReadOnlyList<Seen>, Way, int, Markup> say, bool byFirst = false)
    {
        var all = Seen(v).Where(s => Named(v, s.P)).ToList(); var w = Way.Of(all); var shown = v["far"] == Dims.FoundIt ? all : [.. all.Where(s => s.Played)];
        if (byFirst) shown = [.. shown.OrderByDescending(s => s.P.First)];
        var text = shown.Count > 0 ? say(shown, w, shown.Count) + OnlyLooked(v, w) : w.OnlyLooked > 0 ? Markup.Of($"<b>Nobody{v.Phrase()} played{v.When}.</b>") + OnlyLooked(v, w) : Markup.Empty;
        return new(text, [.. shown.Select(s => Item(s, v, byFirst))], shown.Count);
    }
    static Markup More(string text) => Markup.Of($"{text}");
    static Func<Fact, bool> Who(Func<Person, bool> test) => f => f.P != null && test(f.P);
    const string Looks = "Name, city, country, or device";

    public static readonly IReadOnlyList<DeskList> Lists =
    [
        new(Place.People, "here", "Here now", Kind.People)
        {
            Timeless = true, Hint = Looks, Empty = "Nobody is here now.", Only = _ => Who(p => p.Here), Sheet = PersonPage.Of,
            Gather = v => People(v, (all, w, n) =>
            {
                var b = Markup.Of($"<b>{Say.People(n)} {(n == 1 ? "is" : "are")} here now{v.Phrase()}.</b>"); if (n < 2 || v["far"] != null) return b;
                return b + More($" {(w.Raced == n ? "All of them have raced" : w.Raced > 0 ? $"{Say.Cap(Say.Word(w.Raced))} {(w.Raced == 1 ? "has" : "have")} raced" : "Nobody has raced yet")}, and {(w.Returned == n ? "all have been here before" : w.Returned > 0 ? $"{Say.Word(w.Returned)} {(w.Returned == 1 ? "has" : "have")} been here before" : "all are new")}.");
            }),
        },
        new(Place.People, "today", "Played today", Kind.People)
        {
            Fixed = "today", Hint = Looks, Empty = "Nobody has played yet today.", Sheet = PersonPage.Of,
            Gather = v => People(v, (all, w, n) =>
            {
                if (v["far"] != null) return Crowd(v, n) + More(Both(v, w, n)); int fresh = all.Count(s => s.P.FirstPlayed == DeskClock.Today);
                return Crowd(v, n) + More($" {Say.Cap(None(fresh, fresh == 1 ? "is new" : "are new"))}, and {None(w.Returned, "came back")}. {Say.Cap(None(w.Raced, "raced"))}.");
            }),
        },
        new(Place.People, "new", "New this week", Kind.People)
        {
            Title = s => s.Key switch { "today" => "New today", "7" => "New this week", "30" => "New in 30 days", "90" => "New in 90 days", _ => "New" }, Default = "7", Hint = Looks, Empty = "Nobody new.", Sheet = PersonPage.Of,
            Only = v => Who(p => v.Span.Has(p.FirstDay)), Gather = v => People(v, (_, w, n) => Crowd(v, n, "new ", "") + More(Both(v, w, n)), byFirst: true),
        },
        new(Place.People, "back", "Came back", Kind.People)
        {
            // on a day in the period, and not for the first time
            Hint = Looks, Empty = "Nobody has come back yet.", Only = v => Who(p => p.Days.Any(d => d > p.FirstPlayed && v.Span.Has(d))), Sheet = PersonPage.Of,
            Gather = v => People(v, (_, w, n) => Crowd(v, n, did: "came back") + More(n > 1 && v["far"] == null ? $" {Say.Num(w.Raced)} of them raced{(Say.Share(w.Raced, n) is { Length: > 0 } s ? $" ({s})" : "")}, and {Say.Num(n - w.Raced)} did not." : "")),
        },
        new(Place.People, "friends", "Friends", Kind.People)
        {
            Hint = Looks, Empty = "No friend was here.", Only = _ => Who(p => p.Friend), Sheet = PersonPage.Of,
            Gather = v => People(v, (_, w, n) => Markup.Of($"<b>{Say.Many(n, "friend")}{v.Phrase("far")} {DidOf(v) ?? "played"}{v.When}.</b>") + More(Both(v, w, n))),
        },
        new(Place.People, "all", "Everyone", Kind.People) { Hint = Looks, Empty = "Nobody like that.", Sheet = PersonPage.Of, Gather = v => People(v, (_, w, n) => Crowd(v, n) + More(Both(v, w, n))) },
        NotPlayers.List,
    ];
}
