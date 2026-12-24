using System.Globalization;
using System.Text;
using Microsoft.AspNetCore.WebUtilities;

namespace BillionaireKart.Server.Desk;

public enum Place { Today, Explore, People, Racing, Growth, Problems, Todo, Settings }

/// <summary>
/// What an address of the admin asks for. The whole screen is in it: the place, the list, what the list is narrowed to, the picked
/// thing, and what stands beside it. So any screen can be kept, sent, or gone back to, and every link is made from the one that is
/// open: <c>ask with { Id = x }</c>. Written out, it is the address: <c>/admin/people/all?on=phone&amp;in=7</c>.
/// </summary>
public sealed record Ask
{
    public Place Place { get; init; } = Place.Today;
    /// <summary>Null when the address names none, which is the place's first list.</summary>
    public string? ListKey { get; init; }
    public string List => ListKey ?? First(Place);
    public string? Id { get; init; }
    /// <summary>What was typed to narrow the list.</summary>
    public string Q { get; init; } = "";
    /// <summary>The period: null for the list's own, "today", "yesterday", "7", "30", "all", one day (2026-12-19), or some (2026-12-16..2026-12-19).</summary>
    public string? In { get; init; }
    /// <summary>For Explore: arranged by, split by, the figure, the table's order ("-races" the other way up), and the kind of picture. A board uses the figure too.</summary>
    public string? By { get; init; }
    public string? And { get; init; }
    public string? M { get; init; }
    public string? Sort { get; init; }
    public string? As { get; init; }
    /// <summary>The second side of two: "all~on:phone".</summary>
    public string? Beside { get; init; }
    /// <summary>What of the picked thing is shown, in the words of its own page: of a problem, one report. It goes when another thing is picked.</summary>
    public string? At { get; init; }
    /// <summary>The owner and the agents that test for them are in the figures.</summary>
    public bool You { get; init; }
    /// <summary>The filters, in the order they were chosen. "phone", "phone|tablet" for either, "!phone" for all others.</summary>
    public IReadOnlyList<KeyValuePair<string, string>> F { get; init; } = [];

    public static string First(Place p) => p switch { Place.Explore => "people", Place.Growth => "links", Place.Problems => "current", _ => "all" };
    /// <summary>"by" says what Explore arranges by, so the filter on who brought somebody stands in the address as "through".</summary>
    const string Through = "through";
    static string Named(string key) => key == Through ? "by" : key;
    static readonly HashSet<string> Own = ["q", "in", "by", "and", "m", "sort", "as", "beside", "at", "you", "part", "dim", "rows", "find"];

    public static Ask Read(HttpRequest req, string? place, string? list, string? id)
    {
        string? Of(string key) => req.Query[key].ToString() is { Length: > 0 and <= 300 } v ? v : null;
        var at = Enum.TryParse<Place>(place ?? "today", true, out var p) && !int.TryParse(place, out _) ? p : Place.Today;
        return OldAddresses.Problems(req, new()
        {
            Place = at,
            ListKey = string.IsNullOrEmpty(list) ? null : list, Id = string.IsNullOrEmpty(id) ? null : id.Replace("%2F", "/", StringComparison.OrdinalIgnoreCase),   // the one character that a route leaves as it was written
            Q = Of("q")?.Trim() ?? "", In = Of("in") is { } i && (Span.IsOne(i) || Span.Days(i) != null) ? i : null, By = Of("by"), And = Of("and"), M = Of("m"), Sort = Of("sort"), As = Of("as"), Beside = place?.ToLowerInvariant() is "people" or "racing" ? Of("beside") : null, At = Of("at"), You = Of("you") != null,
            F = [.. req.Query.Where(q => !Own.Contains(q.Key) && Dims.All.ContainsKey(Named(q.Key)) && (at != Place.Today || Dims.Fits(Kind.Days, Named(q.Key))) && q.Value.ToString().Length is > 0 and <= 600).Select(q => KeyValuePair.Create(Named(q.Key), q.Value.ToString())).Take(12)],
        });
    }

    public string? this[string dim] => F.FirstOrDefault(f => f.Key == dim).Value;
    /// <summary>Narrowed by this as well, or in its place; null takes the filter away. Whatever was picked is let go, as it may not be in the list any more.</summary>
    public Ask With(string dim, string? value)
    {
        var f = F.ToList(); int at = f.FindIndex(x => x.Key == dim);
        if (value is null or "" or "!") { if (at >= 0) f.RemoveAt(at); } else if (at >= 0) f[at] = new(dim, value); else f.Add(new(dim, value));
        return this with { F = f, Id = null, At = null };
    }
    /// <summary>Pressed once it narrows, pressed again it does not.</summary>
    public Ask Toggle(string dim, string value) => With(dim, this[dim] == value ? null : value);
    /// <summary>Another list. The period and You come along, and the filters where they are given.</summary>
    public Ask Go(Place place, string? list = null, IEnumerable<KeyValuePair<string, string>>? f = null, string? id = null) => new() { Place = place, ListKey = list ?? (id != null ? First(place) : null), Id = id, F = f?.ToList() ?? [], In = In, You = You };
    /// <summary>One side of two, for <see cref="Beside"/>.</summary>
    public static string Side(string list, IEnumerable<KeyValuePair<string, string>> f) => string.Join('~', f.Select(x => $"{x.Key}:{x.Value.Replace("~", "%7E")}").Prepend(list));
    public static (string List, List<KeyValuePair<string, string>> F) Unside(string s)
    {
        var parts = s.Split('~');
        return (parts[0], [.. parts.Skip(1).Select(p => (p, i: p.IndexOf(':'))).Where(x => x.i > 0 && Dims.All.ContainsKey(x.p[..x.i])).Select(x => KeyValuePair.Create(x.p[..x.i], x.p[(x.i + 1)..].Replace("%7E", "~")))]);
    }

    public override string ToString()
    {
        var s = new StringBuilder("/admin");
        if (Place != Place.Today || ListKey != null || Id != null)
        {
            s.Append('/').Append(Place.ToString().ToLowerInvariant());
            if (ListKey != null || Id != null) s.Append('/').Append(Uri.EscapeDataString(List));
            if (Id != null) s.Append('/').Append(Uri.EscapeDataString(Id));
        }
        var q = new List<KeyValuePair<string, string?>>();
        foreach (var f in F) q.Add(new(f.Key == "by" ? Through : f.Key, f.Value));
        void Add(string k, string? v) { if (!string.IsNullOrEmpty(v)) q.Add(new(k, v)); }
        Add("q", Q); Add("in", In); Add("m", M); Add("by", By); Add("and", And); Add("sort", Sort); Add("as", As); Add("beside", Beside); if (Id != null) Add("at", At); if (You) Add("you", "in");
        return QueryHelpers.AddQueryString(s.ToString(), q!);
    }
}

/// <summary>A period, in the owner's days. Without a beginning it is everything on record.</summary>
public sealed record Span(string Key, DateOnly? From, DateOnly? To)
{
    public static readonly (string Key, string Name)[] Ready = [("today", "Today"), ("yesterday", "Yesterday"), ("7", "Last 7 days"), ("30", "Last 30 days"), ("90", "Last 90 days"), ("all", "Everything")];
    public static bool IsOne(string key) => Ready.Any(r => r.Key == key);
    public static readonly Span All = new("all", null, null);

    /// <summary>"2026-12-19", or "2026-12-16..2026-12-19".</summary>
    public static (DateOnly From, DateOnly To)? Days(string key)
    {
        static bool Day(string s, out DateOnly d) => DateOnly.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out d);
        if (key.Length == 10 && Day(key, out var one)) return (one, one);
        return key.Length == 22 && key[10..12] == ".." && Day(key[..10], out var a) && Day(key[12..], out var b) ? (a <= b ? a : b, a <= b ? b : a) : null;
    }
    public static string Key1(DateOnly d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    public static string Key2(DateOnly from, DateOnly to) => from == to ? Key1(from) : $"{Key1(from)}..{Key1(to)}";

    public static Span Of(string? key)
    {
        var today = DeskClock.Today;
        if (key != null && Days(key) is { } own) return new(key, own.From, own.To);
        return key switch { "today" => new(key, today, today), "yesterday" => new(key, today.AddDays(-1), today.AddDays(-1)), "7" => new(key, today.AddDays(-6), today), "30" => new(key, today.AddDays(-29), today), "90" => new(key, today.AddDays(-89), today), _ => All };
    }
    public static Span Day(DateOnly d) => new(Key1(d), d, d);

    /// <summary>The part of it from one day to another.</summary>
    public Span Cut(DateOnly from, DateOnly to)
    {
        if (From is { } f && f > from) from = f; if (To is { } t && t < to) to = t; return from == From && to == To ? this : new(Key2(from, to), from, to);
    }
    public bool Has(DateOnly d) => (From is not { } f || d >= f) && (To is not { } t || d <= t);
    public bool IsAll => From == null && To == null;
    public bool IsOneDay => From != null && From == To;
    /// <summary>On the button: "Last 7 days", "Dec 19", "Dec 16 to Dec 19", or "Since Dec 15" for everything.</summary>
    public string Name(DateOnly begins) => IsAll ? "Since " + Say.Date(begins) : IsOne(Key) ? Ready.First(r => r.Key == Key).Name : From == To ? Say.DayName(From!.Value) : $"{Say.Date(From!.Value)} to {Say.Date(To!.Value)}";
    /// <summary>At the end of a sentence: " in the last 7 days", " on Dec 19", " since Dec 15".</summary>
    public string Tail(DateOnly begins) => IsAll || From < begins && To >= DeskClock.Today ? " since " + Say.Date(begins) : Key switch { "today" or "yesterday" => " " + Key, "7" or "30" or "90" => $" in the last {Key} days", _ => From == To ? " " + Say.OnDay(From!.Value) : $" from {Say.Date(From!.Value)} to {Say.Date(To!.Value)}" };
}
