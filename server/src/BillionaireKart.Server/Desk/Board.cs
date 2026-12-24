namespace BillionaireKart.Server.Desk;

public sealed record Card(string Name, params string[] Dims);
/// <summary>The figures of one kind of list, what its picture over time is split by, and the cards below it.</summary>
public sealed record BoardKind(string Key, string[] Figures, string? Split, params Card[] Cards)
{
    /// <summary>What a figure is called here, where that is not its own name.</summary>
    public Dictionary<string, string> Called { get; init; } = [];
    internal string NameOf(Measure m) => Called.GetValueOrDefault(m.Key, m.Name);
    static readonly Card On = new("What they raced on", "on", "model", "system", "app"), Who = new("Who raced", "who", "where", "came", "back"), How = new("How it ended", "end", "spot", "place"), Racer = new("Racer", "racer"), When = new("When", "hour", "weekday");
    public static readonly BoardKind
        People = new("people", ["people", "fresh", "back", "visits", "minutes", "stay"], "back", new("Where they are", "where", "city", "language"), new("Where they came from", "came", "landed"), new("What they play on", "on", "model", "system", "app", "version"), new("How far they got", "far", "many", "days"), new("When they play", "hour", "weekday"), new("Which race", "track", "racer", "skill")),
        Races = new("races", ["races", "racers", "finished", "early", "won", "again"], "end", new("Track", "track"), How, Racer, new("How it was set up", "skill", "cc", "online", "mode", "controls", "steering", "tv"), Who, On),
        Online = new("online", ["meets", "racers", "finished", "early", "won", "again"], null, Who, new("Track", "track"), How, Racer, On, When),
        Problems = new("problems", ["reports", "hurt", "crashed", "load", "fps", "slow"], "kind", new("What breaks", "kind", "problem"), new("What it breaks on", "model", "on", "system", "app", "version"), new("Release", "release"), new("Track", "track"), new("Who it breaks for", "who", "where", "back"), When),
        // the devices a game runs slowly on, and playing on a TV
        Devices = new("devices", ["fps", "slow", "load", "crashed", "reports", "hurt"], "on", new("Track", "track"), new("What they run", "system", "app", "version"), new("Who plays on them", "who", "where"), When),
        Tv = new("tv", ["reports", "hurt"], "kind", new("What breaks", "problem", "kind"), new("What it breaks on", "model", "system", "app", "version"), new("Release", "release"), new("Track", "track"), new("Who it breaks for", "who", "where", "back"), When);
}

/// <summary>The right side while nothing is picked: the same people, races, or problems as the list beside it, counted every way there is. Press a figure and the
/// pictures show it. Press anything in a picture, and the list and all pictures narrow to it.</summary>
public static class Board
{
    static readonly string[] Upright = ["hour", "weekday", "spot"];

    /// <param name="top">Stands in place of the figures and the picture over time.</param>
    /// <param name="before">Stands between those and the cards.</param>
    public static Markup Of(View v, BoardKind kind, Markup? top = null, IReadOnlyList<Card>? cards = null, Markup? after = null, Markup? before = null)
    {
        // where everybody is new, because the list is of those or because it is of all of the time, "New people" would be the same number again
        if (v.List.Cohort || v.Span.IsAll && v.Bare) kind = kind with { Figures = [.. kind.Figures.Where(k => k != "fresh")] };
        // on a first day everybody is new, and nobody has come back
        if (v.List.Key == "new" || v["back"] == "new") kind = kind with { Figures = [.. kind.Figures.Where(k => k is not ("fresh" or "back"))] };
        // a list with people who only saw the website is counted with them
        if (kind.Figures[0] == "people" && PeoplePlace.Lookers(v)) kind = kind with { Figures = v["far"] == Dims.FoundIt ? ["found"] : ["found", .. kind.Figures] };
        var m = Chosen(v, kind);
        // a list with nothing in it says so itself, and only what the filters can be changed to is left to show. On a phone this is a page of its own
        if (top == null && v.Scope.Rows(Measures.All[kind.Figures[0]].From == From.Visits ? From.Everything : Measures.All[kind.Figures[0]].From).Count == 0) return Markup.Of($"<div class=\"board\"><h1 class=\"vh\">Figures</h1>{before}<p class=\"m only-phone\">Nothing here.</p>{Cards(v, kind, kind.Figures[0], cards)}</div>");
        return Markup.Of($"<div class=\"board\"><h1 class=\"vh\">Figures</h1>{(top != null ? null : Figures(v, kind))}{top ?? OverTime(v, kind, m)}{before}{Cards(v, kind, m, cards)}{after}</div>");
    }
    // The pieces, for a board that has something of its own between them (ProblemBoard.cs).
    /// <summary>The figure that the pictures show.</summary>
    internal static string Chosen(View v, BoardKind kind) => kind.Figures.Contains(v.Ask.M) ? v.Ask.M! : kind.Figures[0];
    /// <param name="note">What stands below a figure's name.</param>
    internal static Markup Figures(View v, BoardKind kind, Func<string, Figure, string?>? note = null)
    {
        var ask = v.Ask with { Id = null }; var m = Chosen(v, kind); var scope = v.Scope;
        return Markup.Of($"<div class=\"fgs\">{kind.Figures.Select(k => { var x = Measures.All[k]; var f = scope.Total(k); return Markup.Of($"<a class=\"fg\" href=\"{ask with { M = k == kind.Figures[0] ? null : k }}\" data-k=\"fg-{k}\"{(m == k ? Markup.Raw(" aria-current=\"true\"") : null)} data-stay><b class=\"n\">{Measures.Write(x, f)}</b><span>{kind.NameOf(x)}</span>{(note?.Invoke(k, f) is { Length: > 0 } t ? Markup.Of($"<span class=\"o n\">{t}</span>") : null)}</a>"); })}</div>");
    }
    /// <summary>What a figure is made of, which would only split it by itself.</summary>
    static readonly Dictionary<string, string[]> Itself = new() { ["won"] = ["end", "spot", "place"], ["finished"] = ["end", "spot", "place"], ["early"] = ["end", "spot", "place"], ["crashed"] = ["kind", "problem"] };
    internal static Markup Cards(View v, BoardKind kind, string m, IReadOnlyList<Card>? cards = null) => Markup.Of($"<div class=\"bd-g\">{(cards ?? kind.Cards).Select(c => c.Dims.Except(v.List.Says).Except(Itself.GetValueOrDefault(m, [])).ToArray() is var left && left.Length == c.Dims.Length ? c : new(left is [var one] ? Dims.All[one].Name : c.Name, left)).Where(c => c.Dims.Length > 0).Select(c => CardOf(v, kind.Key, m, c))}</div>");

    /// <summary>One figure each day, each week for a long time, or by the hour for one day.</summary>
    internal static Markup OverTime(View v, BoardKind kind, string m)
    {
        var d = v.Screen; var ask = d.Ask with { Id = null }; var from = v.Span.From is { } f && f > v.Book.Begins ? f : v.Book.Begins; var to = v.Span.To ?? DeskClock.Today; int days = to.DayNumber - from.DayNumber;
        var by = days <= 0 ? "hour" : days > 100 ? "week" : "day"; var and = ask.And != null && Dims.All.ContainsKey(ask.And) ? ask.And : kind.Split; var c = v.Scope.Count(m, by, and, alone: true);
        // where the period says who belongs in the list, or says nothing, a day is a filter, and so it is where one is a filter already; anywhere else it is the period
        var press = by == "hour" || v.List.Cohort || v.List.Timeless || ask[by] != null ? Press.Filter(d, by) : new Press(k => ask with { In = Days(v.Span, by, k) });
        return Markup.Of($"<section class=\"bd-ch\"><header><h2>{kind.NameOf(Measures.All[m])} {(by == "hour" ? "by the hour" : by == "week" ? "each week" : "each day")}</h2>{ToExplore(v, Measures.All[m], "own", "Explore", x => x with { M = m, By = by, And = and != null && Sense.Goes(m, and) && Sense.Splits(by, and) && x[and] == null ? and : null })}</header>{Charts.Columns(c, d.Room.Sheet, press)}</section>");
    }
    /// <summary>A day or a week as a period, as far as it is in the open one.</summary>
    internal static string Days(Span span, string by, string key) => Dims.DayOf(key) is { } day ? span.Cut(day, by == "week" ? day.AddDays(6) : day).Key : key;
    /// <summary>The same things in Explore, in the period they are counted in here. Null where no filter says what the open list holds.</summary>
    static Ask? Along(View v, Measure m, string list) => v.Q.Length == 0 && (v.List.Same != null ? v.List.Same(v, m) : v.List.Only == null ? v.F : null) is { } f ? v.Ask.Go(Place.Explore, list, f) with { In = v.Span.IsAll ? null : v.Span.Key } : null;
    static Markup ToExplore(View v, Measure m, string list, string text, Func<Ask, Ask>? more = null)
    {
        if (Along(v, m, list) is not { } a) return Markup.Empty; a = more?.Invoke(a) ?? a;
        return Markup.Of($"<a class=\"quiet\" href=\"{a}\">{(list == "own" ? Draw.Icon("explore") : null)}{text}</a>");
    }

    /// <summary>One card: a figure by one of a few things, which its tabs choose from. The chosen tab is kept in the browser (desk.js), so a card is asked for again by itself.</summary>
    static Markup CardOf(View v, string kind, string m, Card card)
    {
        var d = v.Screen; var name = kind + "-" + card.Dims[0]; var by = d.Tabs.GetValueOrDefault(name) is { } t && card.Dims.Contains(t) ? t : card.Dims[0]; bool Any(string k) => v.Scope.Count(m, k, alone: true).Items.Any(i => i.F.N > 0);
        // a card with nothing in it is not there, and where a filter leaves nothing, it opens at what that can be changed to
        if (!Any(by)) { if (card.Dims.FirstOrDefault(Any) is not { } some) return Markup.Empty; if (v.Scope.Total(m).N == 0) by = some; }
        var dim = Dims.All[by]; var c = v.Scope.Count(m, by, alone: true); if (dim.Order == null) c = c with { Items = [.. c.Items.Where(i => i.F.N > 0)] };
        var way = by switch { "far" => ToExplore(v, Measures.All["found"], "road", "The road"), "end" or "spot" => ToExplore(v, Measures.All["races"], "ends", "Lap by lap"), "hour" => ToExplore(v, Measures.All["people"], "hours", "By weekday"), _ => null };
        var tabs = card.Dims.Length > 1 ? Markup.Of($"<div class=\"by\" role=\"group\" aria-label=\"{card.Name}\">{card.Dims.Select(k => Markup.Of($"<button type=\"button\" data-tab=\"{name}:{k}\" data-k=\"tab-{name}-{k}\" aria-pressed=\"{(k == by ? "true" : "false")}\">{Dims.All[k].Tab}</button>"))}</div>") : null;
        var press = Press.Filter(d, by); var more = Along(v, c.M, "own") is { } all ? Markup.Of($"<a class=\"br-more\" href=\"{all with { M = m, By = by }}\" data-k=\"more-{name}\">All {Say.Num(c.Items.Count)}</a>") : Markup.Of($"<button type=\"button\" class=\"br-more\" data-menu=\"part:values:{by}\" data-k=\"more-{name}\" aria-haspopup=\"menu\">All {Say.Num(c.Items.Count)}</button>");
        var body = Upright.Contains(by) ? Charts.Columns(c, 320, press, height: 84, dots: false, key: false, label: i => by switch { "weekday" => i.Label[..3], "spot" => i.Key is "0" or "4" or "8" ? $"Lap {int.Parse(i.Key) / 4 + 1}" : "", _ => i.Key is "0" or "6" or "12" or "18" ? i.Label : "" })
            : Charts.Rows(v.Book, c, press, dim.Order != null ? 8 : 6, more, by == "who" ? i => Draw.Face(v.Book.Find(i.Key), 22, flag: false, dot: false) : null);
        return Markup.Of($"<section class=\"bd-c\"><header><h2>{card.Name}</h2>{way}</header>{tabs}{body}</section>");
    }
}
