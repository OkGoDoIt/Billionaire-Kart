using BillionaireKart.Server.Data;

namespace BillionaireKart.Server.Desk;

/// <summary>A picture that is ready in the library: a figure by something, split by something, or one that is drawn in its own way.</summary>
public sealed record Ready(string Key, string Name, string M = "people", string By = "day", string? And = null, string? As = null, Picture? Own = null);

/// <summary>What the address asks Explore for: the figure, by what, split by what, and as what kind of picture. All of them exist, and whether they go together
/// is asked of <see cref="Sense"/>.</summary>
/// <param name="Ready">The one of the library that it is, also when it was put together by hand.</param>
public sealed record Shown(string M, string By, string? And, string? As, Ready? Ready)
{
    public Measure Measure => Measures.All[M];
    public Dim D => Dims.All[By];
    public Dim? E => And == null ? null : Dims.All[And];
    public Picture? Own => Ready?.Own;
    /// <summary>"People each day", "Races by track and how it ended".</summary>
    public string Title
    {
        get
        {
            if (Ready != null) return Ready.Name; var and = And == null ? "" : ExplorePlace.Low(Dims.All[And]);
            return By is "day" or "week" ? $"{Measure.Name} each {By}{(And == null ? "" : ", by " + and)}" : $"{Measure.Name} by {ExplorePlace.Low(D)}{(And == null ? "" : " and " + and)}";
        }
    }
}

/// <summary>Which figures can be arranged by what.</summary>
public static class Sense
{
    /// <summary>A report knows its track and whether it was on a TV, and nothing else of the race it was in. Of a race nobody knows which report it had, only its visit does.</summary>
    public static bool Known(string m, string dim) => Measures.All[m].From switch { From.Reports => Dims.All[dim].At != Knows.Race || dim is "track" or "tv", From.Races => Dims.All[dim].At != Knows.Report, _ => true };
    /// <summary>The figure is the thing itself: of the races that were finished, all are finished.</summary>
    static bool Same(string m, string dim) => (m, dim) switch
    {
        ("finished" or "early" or "debut", "end" or "spot" or "place") or ("debut", "debut") or ("stayed", "days" or "back" or "who") or ("each", "many" or "who") or ("won", "end" or "spot" or "place") or ("place", "end" or "spot" or "place") or ("time", "end" or "spot") or ("fresh" or "back", "back") or ("load", "load") or ("meets", "online") or ("people" or "fresh" or "back" or "found" or "racers" or "hurt", "who") or ("problems", "problem") => true, _ => false,
    };
    public static bool Goes(string m, string dim) => Known(m, dim) && !Same(m, dim);
    /// <summary>A day is in one week and is one weekday, so there is nothing to split. The same goes for whatever has only one value of the other: a city is in one country, and a person first came from one place.</summary>
    public static bool Splits(string by, string and) => by != and && !(and == "day" && by is "week" or "weekday") && !Within(by, and);
    static bool Within(string by, string and) => by switch
    {
        "day" => and is "week" or "weekday", "city" => and is "region" or "where", "region" => and == "where", "model" => and == "on", "version" => and is "app" or "ours", "ours" => and == "app", "got" => and is "app" or "beta", "began" => and == "first", "problem" => and is "kind" or "state",
        "place" => and == "end", "who" => Dims.All[and].At == Knows.Person, _ => false,
    };
    /// <summary>What is wrong with it, in words, or null.</summary>
    public static string? Wrong(Shown a)
    {
        var name = a.Measure.Name;
        if (!Known(a.M, a.By)) return $"{name} cannot be counted by {ExplorePlace.Low(a.D)}."; if (a.And != null && !Known(a.M, a.And)) return $"{name} cannot be split by {ExplorePlace.Low(a.E!)}.";
        if (Same(a.M, a.By)) return $"{name} by {ExplorePlace.Low(a.D)} says the same thing twice."; if (a.And != null && Same(a.M, a.And)) return $"{name}, split by {ExplorePlace.Low(a.E!)}, says the same thing twice.";
        return a.And == null || Splits(a.By, a.And) ? null : a.By == "day" || a.And == "day" ? $"A day {(a.By == "week" || a.And == "week" ? "is in one week" : "is one weekday")}, so there is nothing to split." : $"{a.D.Name}, split by {ExplorePlace.Low(a.E!)}, has only one part each.";
    }
    /// <summary>What a figure is by when what it was by does not go with it.</summary>
    public static string First(string m) => Measures.All[m].From == From.Reports ? "kind" : "day";
}

/// <summary>Explore: any figure, by anything, split by anything else, narrowed by the rest. In the middle the pictures worth having ready, on the right the one that
/// is open. Everything is in the address, so a picture can be kept, sent, or gone back to.</summary>
public static class ExplorePlace
{
    public static readonly (string Group, Ready[] All)[] Library =
    [
        ("People", [new("people", "People each day", And: "back"), new("most", "Who plays the most", "minutes", "who"), new("countries", "Countries", By: "where"), new("cities", "Cities", By: "city"), new("devices", "Devices", By: "model"), new("apps", "App or browser", By: "app"),
            new("hours", "Hours of the week", By: "weekday", And: "hour", As: "grid"), new("stay", "Time in a visit", "stay"), new("map", "Who knows whom", Own: Pictures.Map)]),
        ("Growth", [new("sources", "Where new people come from", "fresh", "came"), new("far", "How far they got", By: "far", And: "back"), new("return", "Coming back", Own: Pictures.Returning), new("days", "Days played", By: "days"), new("road", "The road", "found", Own: Pictures.Road),
            new("steps", "Steps you choose", Own: Pictures.Steps), new("next", "What they did next", Own: Pictures.Next)]),
        ("Racing", [new("races", "Races each day", "races", And: "end"), new("tracks", "Tracks", "races", "track"), new("ends", "Where races end", "races", Own: Pictures.Ends), new("hard", "Wins by track and difficulty", "won", "track", "skill", "grid"), new("racers", "Racers", "races", "racer"), new("controls", "Finished, by controls", "finished", "controls"), new("steering", "Finished, by touch steering", "finished", "steering"), new("places", "Places", "races", "place"),
            new("given", "Played another day, by steering given", "stayed", "given"), new("given-first", "Finished first race, by steering given", "debut", "given")]),
        ("Problems", [new("broke", "Reports each day", "reports", And: "kind"), new("crashes", "Visits that crashed, by release", "crashed", "release"), new("frames", "Frames a second, by device", "fps", "model"), new("loading", "Loading time, by device", "load", "model"), new("where-broke", "What breaks on which device", "reports", "model", "kind", "grid"), new("patience", "Loading time and racing", By: "load", And: "far")]),
    ];
    static readonly Dictionary<string, Ready> ByKey = Library.SelectMany(g => g.All).ToDictionary(r => r.Key);
    static DeskList Make(string key, string name, string measure) => new(Place.Explore, key, name, Kind.Free) { Measure = measure, Middle = Middle, Window = v => KeptAs(v.Screen)?.Name ?? Asked(v.Ask).Title, Board = v => ExploreSheet.Of(v.Screen) };
    public static readonly IReadOnlyList<DeskList> Lists = [.. ByKey.Values.Select(r => Make(r.Key, r.Name, r.M)), Make("own", "Your own", "people")];

    /// <summary>The name of a thing inside a title.</summary>
    public static string Low(Dim d) => d.Key switch { "beta" => "TestFlight or not", "tv" => "TV or not", _ => Say.Low(d.Name) };

    // ---- from the address, and back to one ----
    public static Shown Asked(Ask a)
    {
        var ready = ByKey.GetValueOrDefault(a.List); if (ready?.Own != null) return new(ready.M, ready.By, null, null, ready);
        bool own = ready == null || a.M != null || a.By != null || a.And != null; string? Is(string? dim) => dim != null && Dims.All.ContainsKey(dim) ? dim : null;
        var m = a.M != null && Measures.All.ContainsKey(a.M) ? a.M : ready?.M ?? "people"; var by = Is(a.By) ?? (ready != null ? ready.By : Sense.Goes(m, "day") ? "day" : Sense.First(m)); var and = a.And == "none" ? null : Is(a.And) ?? (own ? null : ready!.And); if (and == by) and = null;
        var same = Same(m, by, and); return new(m, by, and, a.As is "columns" or "rows" or "grid" ? a.As : same?.As, same);
    }
    static Ready? Same(string m, string by, string? and) => ByKey.Values.FirstOrDefault(r => r.Own == null && r.M == m && r.By == by && r.And == and);
    /// <summary>The same place, filters, and period with another picture. One that the library has gets the library's own address.</summary>
    public static Ask To(Ask from, string m, string by, string? and = null, string? how = null)
    {
        var a = from.Go(Place.Explore, "own", from.F);
        return Same(m, by, and) is { } r ? a with { ListKey = r.Key, As = how == r.As ? null : how } : a with { M = m, By = by, And = and, As = how };
    }

    // ---- what was kept ----
    /// <summary>A kept picture's address, read again.</summary>
    public static Ask? Read(string address)
    {
        if (!address.StartsWith("/admin/explore", StringComparison.Ordinal)) return null; int q = address.IndexOf('?'); var path = (q < 0 ? address : address[..q]).Split('/');
        var http = new DefaultHttpContext(); if (q >= 0) http.Request.QueryString = new(address[q..]); return Ask.Read(http.Request, "explore", path.Length > 3 ? Uri.UnescapeDataString(path[3]) : null, null);
    }
    /// <summary>What is kept of a picture: not whether You are in it, and not what was pressed in it.</summary>
    public static string Address(Ask a) => (a with { ListKey = a.List, Id = null, You = false }).ToString();
    public static string? Checked(string? address) => address != null && Read(address) is { } a ? Address(a) : null;
    public static KeptPicture? KeptAs(Screen d) => d.Ready<Kept>()?.All.FirstOrDefault(k => k.Address == Address(d.Ask));

    // ---- the middle ----
    /// <summary>The ready pictures. Each says what is in it now, in the period and with the filters of the screen, beside a very small one of itself.</summary>
    static Markup Middle(View v)
    {
        var d = v.Screen; var kept = d.Ready<Kept>()?.All ?? []; var open = KeptAs(d); var now = open == null ? Asked(d.Ask).Ready : null;
        var mine = kept.Select(k => (k, a: Read(k.Address))).Where(x => x.a != null).Select(x =>
        {
            var ask = x.a! with { You = d.Ask.You }; var drop = Acts.Form(d, "drop-picture", new() { ["id"] = x.k.Id.ToString(System.Globalization.CultureInfo.InvariantCulture) }, Markup.Of($"<button class=\"ib\" data-k=\"drop-{x.k.Id}\" aria-label=\"Remove {x.k.Name}\" title=\"Remove\">{Draw.Icon("close")}</button>"));
            return Row(d, "kept-" + x.k.Id, x.k.Name, ask, x.k == open, drop);
        }).ToList();
        return Markup.Of($"""
            {Shell.PhoneTop("Explore")}{Narrowed(d)}<div id="list">{(mine.Count > 0 ? Markup.Of($"<h2 class=\"gh\">Kept</h2>{mine}") : null)}
            {Library.Select(g => Markup.Of($"<h2 class=\"gh\">{g.Group}</h2>{g.All.Select(r => Row(d, r.Key, r.Name, r == now ? d.Ask with { ListKey = d.Ask.List, Id = null } : d.Ask.Go(Place.Explore, r.Key, d.Ask.F), r == now))}"))}<div style="height:32px"></div></div>
            """);
    }
    static Markup Row(Screen d, string id, string name, Ask ask, bool current, Markup? drop = null)
    {
        var (say, small) = Thumbs.Peek(d, ask);
        return Markup.Of($"<div class=\"lib-r {(current ? "now" : "")}\"><a class=\"row\" id=\"r-{id}\" data-id=\"{id}\" data-k=\"r-{id}\" href=\"{ask}\"{(current ? Markup.Raw(" aria-current=\"true\"") : null)}><span><span class=\"nm\">{name}</span>{(say.IsEmpty ? null : Markup.Of($"<span class=\"sb\">{say}</span>"))}</span>{small}</a>{drop}</div>");
    }
    /// <summary>On a phone the filters are on the other part, so this one says that there are some.</summary>
    static Markup Narrowed(Screen d)
    {
        if (d.Ask.F.Count == 0 && d.View.Span.IsAll) return Markup.Empty; var words = d.Ask.F.Select(f => Dims.WantWord(d.Book, Dims.All[f.Key], f.Value)); if (!d.View.Span.IsAll) words = words.Append(d.View.Span.Name(d.Book.Begins));
        return Markup.Of($"<p class=\"lib-n only-phone\">{string.Join(" · ", words)} <a class=\"lk\" href=\"{d.Ask with { F = [], In = null, Id = null, ListKey = null }}\">Show everything</a></p>");
    }
}
/// <summary>The pictures that the owner kept, the first one kept first.</summary>
public sealed record Kept(IReadOnlyList<KeptPicture> All);
