using System.Globalization;

namespace BillionaireKart.Server.Desk;

/// <summary>One way to put a list in order. The first one of a list is how it stands by itself.</summary>
/// <param name="Of">What is compared, the largest first. Null for what has none of it, which stands below the others.</param>
/// <param name="Text">How that reads at the right of a row.</param>
/// <param name="None">What is said above those that have none of it.</param>
public record Order(string Key, string Name, string Group, Func<object, View, double?>? Of = null, Func<double, object, string>? Text = null, string None = "")
{
    /// <summary>More of it is a longer line. A date, a place, or a time that is best when it is short is no amount.</summary>
    public bool Bar { get; init; }
    /// <summary>By its name instead, A to Z.</summary>
    public Func<object, string>? Named { get; init; }
}

/// <summary>The orders that each list can be put in, and the button that chooses one.</summary>
public static class Orders
{
    // ---- races: what a row is of, the starts of one race ----
    static List<RaceRun> Runs(object x) => (List<RaceRun>)x;
    static double? Best(IEnumerable<double?> all) => all.Min(); static double? Most(IEnumerable<double?> all) => all.Max();
    static double? Middle(IEnumerable<double?> all) { var x = all.OfType<double>().Order().ToList(); return x.Count == 0 ? null : x.Count % 2 == 1 ? x[x.Count / 2] : (x[x.Count / 2 - 1] + x[x.Count / 2]) / 2; }
    static double? Some(double? n) => n > 0 ? n : null;
    static string One(double n) => n.ToString("0.0", CultureInfo.InvariantCulture);
    static string Way(double part) => $"{Math.Round(part * 100).ToString("0", CultureInfo.InvariantCulture)}% of the way";
    static string Frames(double n) => $"{Say.Num(Math.Round(n))} frames a second";
    /// <summary>Between the first two people of this list who finished.</summary>
    static double? Apart(List<RaceRun> runs) { var x = runs.Where(r => r.Finished && r.Seconds != null).Select(r => r.Seconds!.Value).Order().ToList(); return x.Count < 2 ? null : x[1] - x[0]; }

    static Order Race(string key, string name, string group, Func<List<RaceRun>, double?> of, Func<double, string> text, string none, bool bar = false) => new(key, name, group, (x, _) => of(Runs(x)), (n, _) => text(n), none) { Bar = bar };
    static readonly Order Latest = new("last", "Latest", "When"), Oldest = new("oldest", "Oldest", "When", (x, _) => Runs(x) is [var r, ..] ? -r.At.ToUnixTimeSeconds() : null, (_, _) => "", "Known only from the result"),
        BestPlace = Race("place", "Best place", "How it went", r => -Best(r.Select(x => (double?)x.Place)), n => Say.Ordinal((int)-n), "Not finished"), WorstPlace = Race("worst", "Last place first", "How it went", r => Most(r.Select(x => (double?)x.Place)), n => Say.Ordinal((int)n), "Not finished"),
        Fastest = Race("fastest", "Shortest time", "How it went", r => -Best(r.Where(x => x.Finished).Select(x => x.Seconds)), n => Say.Lap(-n), "Not finished"), Slowest = Race("slowest", "Longest time", "How it went", r => Most(r.Where(x => x.Finished).Select(x => x.Seconds)), n => Say.Lap(n), "Not finished"),
        Soonest = Race("soon", "Ended soonest", "How it went", r => -Best(r.Where(x => x.Early).Select(x => (double?)x.Progress)), n => Way(-n), "Did not end early"), Almost = Race("almost", "Ended closest to the finish", "How it went", r => Most(r.Where(x => x.Early).Select(x => (double?)x.Progress)), Way, "Did not end early"),
        Closest = Race("close", "Closest finish", "How it went", r => -Apart(r), n => $"{One(-n)} s apart", "Fewer than two finished"), Crowd = Race("people", "Most people", "How it went", r => Some(r.Select(x => x.P).Distinct().Count()), n => Say.People((int)n), "Known only from the result", bar: true),
        Walls = Race("walls", "Most wall hits", "Trouble", r => Some(r.Sum(x => x.Walls)), n => Say.Many((int)n, "wall hit"), "No wall hits", bar: true), Falls = Race("falls", "Most falls", "Trouble", r => Some(r.Sum(x => x.Falls)), n => Say.Many((int)n, "fall"), "No falls", bar: true),
        Slow = Race("slow", "Fewest frames a second", "Trouble", r => -Best(r.Select(x => x.Fps)), n => Frames(-n), "Not known how fast"),
        ByTrack = new("track", "Track, A to Z", "Name") { Named = x => Runs(x) is [var r, ..] ? Draw.Track(r.Track) : "" }, ByPerson = new("name", "Person, A to Z", "Name") { Named = x => Runs(x) is [var r, ..] ? Draw.Name(r.P) : "" };
    static readonly Order[] Races = [Latest, Oldest, BestPlace, WorstPlace, Fastest, Slowest, Soonest, Almost, Walls, Falls, Slow, ByTrack, ByPerson], Left = [Latest, Oldest, Soonest, Almost, Walls, Falls, Slow, ByTrack, ByPerson], Online = [Latest, Oldest, Crowd, Closest, Fastest, Slowest, Walls, Falls, Slow, ByTrack];

    // ---- tracks: all the starts on one ----
    const int Few = 3;
    static double? Part(List<RaceRun> r, Func<RaceRun, bool> of) { var over = r.Where(x => x.End != "going").ToList(); return over.Count < Few ? null : Some((double)over.Count(of) / over.Count); }
    static double? Mean(List<RaceRun> r, Func<RaceRun, double?> of) { var x = r.Where(y => y.Finished).Select(of).OfType<double>().ToList(); return x.Count == 0 ? null : x.Average(); }
    static string Percent(double n) => Math.Round(n * 100).ToString("0", CultureInfo.InvariantCulture) + "%";
    static readonly Order[] Tracks =
    [
        new("races", "Most races", "How much"), Race("people", "Most people", "How much", r => Some(r.Select(x => x.P).Distinct().Count()), n => Say.People((int)n), "Not raced yet"),
        Race("last", "Raced last", "How much", r => r.Count == 0 ? null : r.Max(x => x.At).ToUnixTimeSeconds(), n => Say.Brief(DateTimeOffset.FromUnixTimeSeconds((long)n)), "Not raced yet"),
        Race("early", "Ended early the most", "How hard", r => Part(r, x => x.Early), n => $"{Percent(n)} ended early", $"None, or fewer than {Few} starts"), Race("place", "Lowest places", "How hard", r => Mean(r, x => x.Place), n => $"place {One(n)} on average", "Nobody has finished"),
        Race("walls", "Most wall hits in a race", "How hard", r => Some(Mean(r, x => x.Walls)), n => $"{One(n)} wall hits", "No wall hits"), Race("falls", "Most falls in a race", "How hard", r => Some(Mean(r, x => x.Falls)), n => $"{One(n)} falls", "No falls"),
        Race("long", "Longest race", "How long", r => Middle(r.Where(x => x.Finished).Select(x => x.Seconds)), n => $"{Say.Lap(n)} usually", "Nobody has finished"), Race("best", "Shortest best time", "How long", r => -Best(r.Where(x => x.Finished).Select(x => x.Seconds)), n => Say.Lap(-n), "Nobody has finished"),
        Race("slow", "Fewest frames a second", "Trouble", r => -Middle(r.Select(x => x.Fps)), n => Frames(-n), "Not known how fast"), new("name", "Name, A to Z", "Name") { Named = x => Runs(x) is [var r, ..] ? Draw.Track(r.Track) : "" },
    ];

    // ---- where people came from, and through whom ----
    static Order From1(string key, string name, string group, Func<Group, double?> of, Func<double, string> text, string none, bool bar = true) => new(key, name, group, (x, _) => of((Group)x), (n, _) => text(n), none) { Bar = bar };
    static readonly Order[] Ways =
    [
        From1("raced", "Most who raced", "How many", g => Some(g.Way.Raced), n => $"{Say.Num(n)} raced", "Nobody raced"), From1("back", "Most who came back", "How many", g => Some(g.Way.Returned), n => $"{Say.Num(n)} came back", "Nobody came back"),
        From1("web", "Most who only saw the website", "How many", g => Some(g.Way.OnlyLooked), n => $"{Say.Num(n)} only looked", "Everybody played"), From1("races", "Most races", "How many", g => Some(g.People.Sum(p => p.Races)), n => Say.Races((int)n), "No races"),
        From1("time", "Most time played", "How well they stay", g => Some(g.People.Sum(p => p.Visits.Where(v => v.Opened).Sum(v => v.Minutes))), n => Say.Minutes(n), "Did not play"),
        From1("each", "Most time for each person", "How well they stay", g => Some(Middle(g.People.Where(p => p.Played).Select(p => (double?)p.Visits.Where(v => v.Opened).Sum(v => v.Minutes)))), n => $"{Say.Minutes(n)} usually", "Did not play"),
        From1("stay", "Largest part that came back", "How well they stay", g => g.Way.Played < 5 ? null : Some((double)g.Way.Returned / g.Way.Played), n => $"{Percent(n)} came back", "Fewer than 5 people, or nobody came back"),
        From1("new", "Latest arrival", "When", g => g.People.Count == 0 ? null : g.People.Max(p => p.P.First).ToUnixTimeSeconds(), n => Say.Brief(DateTimeOffset.FromUnixTimeSeconds((long)n)), "Nobody has come yet", bar: false), new("name", "Name, A to Z", "Name") { Named = x => ((Group)x).Name },
    ];
    static readonly Order[] Sources = [new("people", "Most people", "How many"), .. Ways], Links = [new("made", "Newest link", "When"), From1("people", "Most people", "How many", g => Some(g.N), n => Say.People((int)n), "Nobody"), .. Ways];
    static readonly Order[] Shares =
    [
        new("last", "Latest", "When"), new("opened", "Opened the most", "How many", (x, v) => Some(((SharedPicture)x).Opened.Count(p => v.You || !p.You)), (n, _) => $"{Say.Num(n)} opened it", "Not opened") { Bar = true }, new("brought", "Brought the most people", "How many", (x, v) => Some(((SharedPicture)x).Brought.Count(p => v.You || !p.You)), (n, _) => $"brought {Say.Num(n)}", "Brought nobody") { Bar = true },
        new("place", "Best place", "What it shows", (x, _) => -((SharedPicture)x).Rank, (n, _) => Say.Ordinal((int)-n), "No place"), new("name", "Person, A to Z", "Name") { Named = x => Draw.Name(((SharedPicture)x).By) },
    ];

    // ---- what breaks ----
    static Order Trouble1(string key, string name, string group, Func<Hit, double?> of, Func<double, Hit, string> text, string none = "", bool bar = true) => new(key, name, group, (x, _) => of((Hit)x), (n, x) => text(n, (Hit)x), none) { Bar = bar };
    /// <summary>How much it takes from somebody who wants to play.</summary>
    static readonly string[] Worst = ["file", "app", "tv", "error", "online", "gone", "picture", "freeze", "start", "crash"];
    static readonly Order[] Kinds =
    [
        Trouble1("people", "Most people", "How bad", h => Some(h.People), (n, _) => Say.People((int)n), "Not known who"), Trouble1("times", "Most reports", "How bad", h => h.Times, (n, _) => Say.Many((int)n, "report")),
        Trouble1("worst", "Worst kind first", "How bad", h => Array.IndexOf(Worst, h.P.Group), (_, h) => Dims.KindOne(h.P.Group), bar: false), Trouble1("lately", "Most in the last day", "How bad", h => Some(h.Reports.Count(r => r.At > DeskClock.Now.AddDays(-1))), (n, _) => $"{Say.Num(n)} in a day", "None in the last day"),
        Trouble1("fresh", "Newest", "When", h => h.P.First.ToUnixTimeSeconds(), (_, h) => "first " + Say.Date(h.P.First), bar: false), Trouble1("oldest", "Oldest", "When", h => -h.P.First.ToUnixTimeSeconds(), (_, h) => "first " + Say.Date(h.P.First), bar: false),
        Trouble1("devices", "On the most kinds of devices", "How far it spreads", h => Some(h.Reports.Where(r => r.Model.Length > 0).Select(r => r.Model).Distinct().Count()), (n, _) => Say.Many((int)n, "device"), "Device not known"), Trouble1("releases", "In the most releases", "How far it spreads", h => Some(h.Reports.Select(r => r.OnRelease).OfType<Release>().Distinct().Count()), (n, _) => Say.Many((int)n, "release"), "Release not known"),
    ];
    static readonly Order[] Problems = [new("last", "Last seen", "When"), .. Kinds], Fixed = [new("last", "Latest fixed", "When"), .. Kinds];
    static ProblemsPlace.Pace Pace(object x) => (ProblemsPlace.Pace)x; static ReleaseRow Row(object x) => (ReleaseRow)x;
    static readonly Order[] Devices =
    [
        new("slow", "Slow ones first", "How it runs"), new("fast", "Most frames a second", "How it runs", (x, _) => Pace(x).Fps, (n, _) => Frames(n), "Not known how fast"), new("fps", "Fewest frames a second", "How it runs", (x, _) => -Pace(x).Fps, (n, _) => Frames(-n), "Not known how fast"),
        new("people", "Most people", "How many", (x, _) => Some(Pace(x).People), (n, _) => Say.People((int)n), "Nobody") { Bar = true }, new("races", "Most races", "How many", (x, _) => Some(Pace(x).Races), (n, _) => Say.Races((int)n), "Not raced on") { Bar = true }, new("name", "Name, A to Z", "Name") { Named = x => Pace(x).Model },
    ];
    static readonly Order[] Releases =
    [
        new("last", "Newest", "When"), new("visits", "Most visits", "How much", (x, _) => Some(Row(x).Visits.N), (n, _) => Say.Many((int)n, "visit"), "No visits") { Bar = true },
        new("fresh", "Most new problems", "What went wrong", (x, _) => Some(Row(x).Fresh), (n, _) => Say.Many((int)n, "new problem"), "No new problems") { Bar = true }, new("crashed", "Most visits that crashed", "What went wrong", (x, _) => Some(Row(x).Crashed.Hit), (n, _) => $"{Say.Num(n)} crashed", "None crashed") { Bar = true },
        new("load", "Longest loading", "What went wrong", (x, _) => Row(x).Load.V, (n, _) => One(n) + " s", "Not known how long") { Bar = true }, new("fps", "Fewest frames a second", "What went wrong", (x, _) => -Row(x).Fps.V, (n, _) => Frames(-n), "Not known how fast"),
    ];

    /// <summary>The orders of a list. Without any, it has only its own.</summary>
    public static IReadOnlyList<Order> For(DeskList l) => (l.Place, l.Key) switch
    {
        (Place.People, "not") => [], (Place.People, _) when l.Kind == Kind.People => PeopleSort.All, (Place.Racing, "all") => Races, (Place.Racing, "left") => Left, (Place.Racing, "online" or "rated") => Online, (Place.Racing, "tracks") => Tracks,
        (Place.Growth, "links") => Links, (Place.Growth, "shared") => Shares, (Place.Growth, _) => Sources, (Place.Problems, "current" or "new" or "tv") => Problems, (Place.Problems, "fixed") => Fixed, (Place.Problems, "devices") => Devices, (Place.Problems, "releases") => Releases, _ => [],
    };
    /// <summary>The one that is chosen, or the list's own.</summary>
    public static Order Chosen(DeskList l, string? sort) { var all = For(l); return all.FirstOrDefault(o => o.Key == sort) ?? (l.Place == Place.People ? all.First(o => o.Key == PeopleSort.Own(l)) : all[0]); }
    static string Own(DeskList l) => Chosen(l, null).Key;

    public static Markup Button(Screen d)
    {
        var all = For(d.List); if (all.Count == 0) return Markup.Empty; var now = Chosen(d.List, d.Ask.Sort); var own = Own(d.List); Ask To(Order o) => d.Ask with { Sort = o.Key == own ? null : o.Key };
        return Markup.Of($"<button type=\"button\" class=\"quiet sort {(now.Key == own ? "" : "set")}\" data-menu=\"#m-sort\" data-k=\"sort\" aria-haspopup=\"menu\" aria-label=\"Order: {now.Name}\">{Draw.Icon("sort")}{now.Name}</button><template id=\"m-sort\">{all.GroupBy(o => o.Group).Select(g => Markup.Of($"<h3>{g.Key}</h3>{g.Select(o => Markup.Of($"<a href=\"{To(o)}\" role=\"menuitemradio\" aria-checked=\"{(o == now ? "true" : "false")}\">{(o == now ? Markup.Of($"<b>{o.Name}</b>") : Markup.Of($"{o.Name}"))}</a>"))}"))}</template>");
    }

    /// <summary>What was gathered, in the order that is chosen. People put themselves in order (PeoplePlace.cs).</summary>
    public static Gathered Put(View v, Gathered g)
    {
        if (v.List.Place == Place.People || v.Screen.Ask.Sort is not { } sort || For(v.List).Count == 0) return g; var by = Chosen(v.List, sort); if (by.Of == null && by.Named == null) return g;
        if (by.Named is { } name) return g with { Items = [.. g.Items.Select(i => (I: i, Name: i.Of == null ? "" : name(i.Of))).OrderBy(x => x.Name.Length == 0).ThenBy(x => x.Name, StringComparer.OrdinalIgnoreCase).Select(x => x.I with { Head = null })] };
        var all = g.Items.Select(i => (I: i, N: i.Of == null ? null : by.Of!(i.Of, v))).ToList(); double most = Math.Max(1e-9, all.Max(x => x.N) ?? 0);
        return g with { Items = [.. all.Where(x => x.N != null).OrderByDescending(x => x.N).Select(x => x.I with { Head = null, Inner = () => With(x.I.Inner(), by.Text!(x.N!.Value, x.I.Of!), by.Bar ? x.N.Value / most : 0) }), .. all.Where(x => x.N == null).Select(x => x.I with { Head = by.None })] };
    }
    const string Right = "<span class=\"tm";
    /// <summary>A row with the amount at its right, above the time, or in place of the number that stood there.</summary>
    static Markup With(Markup row, string amount, double part)
    {
        var s = row.ToString(); int at = s.LastIndexOf(Right, StringComparison.Ordinal); if (at < 0 || amount.Length == 0) return row; int from = s.IndexOf('>', at) + 1; var was = s[from..s.LastIndexOf("</span>", StringComparison.Ordinal)]; if (was.Contains("<b", StringComparison.Ordinal)) was = "";
        var bar = part > 0 ? $"<i class=\"amt\" style=\"width:{(part * 100).ToString("0.#", CultureInfo.InvariantCulture)}%\"></i>" : ""; int body = s.LastIndexOf("</span>", at, StringComparison.Ordinal);
        return Markup.Raw($"{(body < 0 ? s[..at] : s[..body] + bar + s[body..at])}{s[at..from]}{Markup.Of($"<b>{amount}</b>")}{(was.Length > 0 ? "<br>" + was : "")}</span>");
    }
}
