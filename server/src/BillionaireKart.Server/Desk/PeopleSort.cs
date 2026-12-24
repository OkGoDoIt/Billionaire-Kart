namespace BillionaireKart.Server.Desk;

/// <summary>One way to put people in order: what of them is compared, and how it reads at the right of their row.</summary>
/// <param name="Of">What is compared, the largest first, in the visits that the list counts. Null for somebody who has none of it: they stand below the others.</param>
/// <param name="Text">How that reads.</param>
/// <param name="None">What is said above those who have none of it.</param>
public sealed record PeopleSort(string Key, string Name, string Group, Func<Seen, View, double?> Of, Func<double, Seen, string> Text, string None = "")
{
    /// <summary>More of it is a longer bar. A date, or a game that runs slowly, is no amount.</summary>
    public bool Bar { get; init; } = true;

    static double? Some(double n) => n > 0 ? n : null;
    static double? Middle(IEnumerable<double?> all) { var x = all.OfType<double>().Order().ToList(); return x.Count == 0 ? null : x.Count % 2 == 1 ? x[x.Count / 2] : (x[x.Count / 2 - 1] + x[x.Count / 2]) / 2; }
    static List<DateOnly> Days(Seen s) => [.. s.Visits.Where(v => v.Opened).Select(v => v.Day).Distinct().Order()];
    static int InARow(List<DateOnly> days) { int best = 0, run = 0; for (int i = 0; i < days.Count; i++) best = Math.Max(best, run = i > 0 && days[i].DayNumber == days[i - 1].DayNumber + 1 ? run + 1 : 1); return best; }
    /// <summary>Days without a visit before a regular counts as gone quiet.</summary>
    const int Quiet = 3;

    public const string Last = "last", First = "first";
    public static readonly IReadOnlyList<PeopleSort> All =
    [
        new(Last, "Last here", "When", (_, _) => null, (_, _) => ""), new(First, "Newest", "When", (_, _) => null, (_, _) => ""),
        new("oldest", "Here the longest", "When", (s, _) => -s.P.First.ToUnixTimeSeconds(), (_, s) => "since " + Say.Date(s.P.First)) { Bar = false },

        new("time", "Most time played", "How much", (s, _) => Some(s.Visits.Where(v => v.Opened).Sum(v => v.Minutes)), (n, _) => Say.Minutes(n), "Did not play"),
        new("races", "Most races", "How much", (s, _) => Some(s.Races), (n, _) => Say.Races((int)n), "Did not race"),
        new("days", "Most days played", "How much", (s, _) => Some(Days(s).Count), (n, _) => Say.Many((int)n, "day"), "Did not play"),
        new("row", "Most days in a row", "How much", (s, _) => InARow(Days(s)) is > 1 and var n ? n : null, (n, _) => $"{Say.Num(n)} in a row", "Never two days in a row"),
        new("stay", "Longest visit", "How much", (s, _) => Some(s.Visits.Where(v => v.Opened).Select(v => v.Minutes).DefaultIfEmpty(0).Max()), (n, _) => Say.Minutes(n), "Did not play"),

        new("wins", "Most wins", "Racing", (s, _) => Some(s.Starts.Count(r => r.Finished && r.Place == 1)), (n, _) => Say.Many((int)n, "win"), "Did not win"),
        new("value", "Highest valuation", "Racing", (s, v) => s.P.Online.Where(o => o.Rated > 0).Select(o => (double?)v.Screen.Settings.Valuation(o.Mu, o.Sigma)).Max(), (n, _) => Say.Money(n), "No rated race yet"),
        new("early", "Most races ended early", "Racing", (s, _) => Some(s.Starts.Count(r => r.Early)), (n, _) => $"{Say.Num(n)} ended early", "None ended early"),

        new("brought", "Brought the most friends", "With others", (s, _) => Some(s.P.Brought.Count), (n, _) => "brought " + Say.Num(n), "Brought nobody"),
        new("with", "Raced with the most people", "With others", (s, _) => Some(s.Starts.Where(r => r.Meet != null).SelectMany(r => r.Meet!.Runs).Select(r => r.P).OfType<Person>().Where(p => p != s.P).Distinct().Count()), (n, _) => "with " + Say.Num(n), "Did not race with anybody"),

        new("quiet", "Regulars who went quiet", "Worth a look", (s, _) => s.P.Days.Count > 1 && !s.P.Here && DeskClock.Today.DayNumber - DeskClock.Day(s.P.Last).DayNumber >= Quiet ? s.P.Days.Count : null, (n, _) => Say.Many((int)n, "day"), "Here lately, or on one day only"),
        new("problems", "Ran into the most problems", "Worth a look", (s, _) => Some(s.Visits.SelectMany(v => v.Reports).Select(r => r.Problem).Distinct().Count()), (n, _) => Say.Many((int)n, "problem"), "No problems"),
        new("slow", "Slowest game", "Worth a look", (s, _) => -Middle(s.Starts.Select(r => r.Fps)), (n, _) => $"{Say.Num(Math.Round(-n))} frames a second", "Not known how fast") { Bar = false },
        new("load", "Longest loading", "Worth a look", (s, _) => Middle(s.Visits.Select(v => v.Load)), (n, _) => n.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " s", "Not known how long"),
        new("places", "Most cities", "Worth a look", (s, _) => s.P.Places.Where(p => p.City != null).Select(p => (p.City, p.Country)).Distinct().Count() is > 1 and var n ? n : null, (n, _) => Say.Many((int)n, "city", "cities"), "One city, or none known"),
        new("name", "Name, A to Z", "Name", (_, _) => null, (_, _) => ""),
    ];
    /// <summary>What the list itself is ordered by, unless the owner chooses.</summary>
    public static string Own(DeskList l) => l.Key == "new" ? First : Last;
    /// <summary>A list of single people can be put in another order.</summary>
    public static bool Fits(DeskList l) => l is { Place: Place.People, Kind: Kind.People, Groups: false };
    public static PeopleSort Chosen(Screen d) => All.FirstOrDefault(s => s.Key == d.Ask.Sort) ?? All.First(s => s.Key == Own(d.List));

    public static Markup Button(Screen d)
    {
        var now = Chosen(d); bool own = now.Key == Own(d.List); Ask To(PeopleSort s) => d.Ask with { Sort = s.Key == Own(d.List) ? null : s.Key };
        return Markup.Of($"<button type=\"button\" class=\"quiet sort {(own ? "" : "set")}\" data-menu=\"#m-sort\" data-k=\"sort\" aria-haspopup=\"menu\" aria-label=\"Order: {now.Name}\">{Draw.Icon("sort")}{now.Name}</button><template id=\"m-sort\">{All.GroupBy(s => s.Group).Select(g => Markup.Of($"<h3>{g.Key}</h3>{g.Select(s => Markup.Of($"<a href=\"{To(s)}\" role=\"menuitemradio\" aria-checked=\"{(s == now ? "true" : "false")}\">{(s == now ? Markup.Of($"<b>{s.Name}</b>") : Markup.Of($"{s.Name}"))}</a>"))}"))}</template>");
    }
}
