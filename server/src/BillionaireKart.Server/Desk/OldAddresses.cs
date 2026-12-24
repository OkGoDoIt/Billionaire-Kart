using System.Globalization;
using BillionaireKart.Server.Analytics;
using Microsoft.AspNetCore.WebUtilities;

namespace BillionaireKart.Server.Desk;

/// <summary>The admin's addresses before December 2026, for bookmarks, and for links in old notes: each leads to where the same thing is now.</summary>
public static class OldAddresses
{
    /// <summary>A filter as Analytics called it, by what it is called now. What needs more than another name is in <see cref="Now"/>. How somebody pressed Play on the website is no filter any more.</summary>
    static readonly Dictionary<string, string> Filters = new()
    {
        ["track"] = "track", ["racer"] = "racer", ["mode"] = "mode", ["online"] = "online", ["cc"] = "cc", ["level"] = "skill", ["players"] = "humans", ["controls"] = "controls", ["ontv"] = "tv", ["device"] = "on", ["model"] = "model", ["system"] = "system", ["os"] = "system", ["connection"] = "connection", ["provider"] = "provider",
        ["visitor"] = "back", ["firstpage"] = "landed", ["country"] = "where", ["region"] = "region", ["city"] = "city", ["language"] = "language", ["quality"] = "quality", ["version"] = "release", ["firstweek"] = "first", ["week"] = "week", ["tester"] = "beta", ["app"] = "ours", ["store"] = "got", ["appversion"] = "version",
        ["browser"] = "app", ["installed"] = "app", ["via"] = "got", ["arrived"] = "came", ["firstchannel"] = "came", ["from"] = "came", ["campaign"] = "came", ["firstcampaign"] = "came",
    };
    const string InBrowser = "!our app|Home Screen";
    /// <summary>The filter that says the same now, or null where there is none. A value that is written differently is looked up in what is on record.</summary>
    static (string Key, string? Value) Now(DeskBook b, string old, string v)
    {
        string Any(Func<Visit, string?> of, Func<string, bool> fits) => string.Join('|', b.Visits.Select(of).OfType<string>().Distinct().Where(fits)) is { Length: > 0 } s ? s : v;
        string Ways(Func<Came, bool> fits) => string.Join('|', b.People.Select(p => p.Came).Distinct().Where(fits).Select(c => c.Label)) is { Length: > 0 } s ? s : Sources.Name(v);
        // Safari never said which iPhone it is, and what it may be is not a name any more
        string Model() => BookLoader.ModelOf(v, null, null, true) is var name && b.Visits.Exists(x => x.Model == name) ? name : v.StartsWith("iPad", StringComparison.Ordinal) ? "iPad" : v.StartsWith("iPhone", StringComparison.Ordinal) ? "iPhone" : name;
        return (old, v) switch
        {
            ("device", "desktop" or "handheld") or ("system", "desktop") => ("on", "computer"), ("system", "ios") => ("system", Any(x => x.System, s => s.StartsWith("iOS", StringComparison.Ordinal) || s.StartsWith("iPadOS", StringComparison.Ordinal))), ("system", "android") => ("system", Any(x => x.System, s => s.StartsWith("Android", StringComparison.Ordinal))),
            ("online", _) => ("online", v == "yes" ? "online" : "alone"), ("version", _) => ("release", v.Length > 7 ? v[..7] : v), ("language", _) => ("language", v.Split('-')[0].ToLowerInvariant()), ("model", _) => ("model", Model()), ("appversion", _) => ("version", Any(x => x.Version, s => s.EndsWith(" " + v, StringComparison.Ordinal))),
            ("browser", _) => ("app", BookLoader.AppOf(v, false)), ("installed", "app") => ("app", "our app"), ("installed", "yes") or ("via", "webapp") => ("app", "Home Screen"), ("installed", _) or ("via", "browser") => ("app", InBrowser), ("via", "testflight") => ("beta", "yes"), ("store", "appstore") => ("got", "apple|testflight"),
            ("arrived" or "firstchannel", _) => ("came", Ways(c => c.How == BookLoader.CameBy(v, v, null, v, false).How)), ("from", _) => ("came", Ways(c => c.Label == Sources.Name(v) || c.Label.StartsWith(Sources.Name(v) + ", ", StringComparison.Ordinal) || b.LinkSites.GetValueOrDefault(c.Label) == Sources.Name(v))),
            ("firstpage", _) => ("landed", string.Join('|', b.People.Select(p => p.Visits[0].Began).OfType<string>().Distinct().Where(x => x == v || x.StartsWith(v + ":", StringComparison.Ordinal))) is { Length: > 0 } s ? s : v),
            ("campaign" or "firstcampaign", _) => ("came", b.Links.Find(l => l.Tag.Equals(v, StringComparison.OrdinalIgnoreCase))?.Label), _ => (Filters[old], v),
        };
    }

    public static void Map(WebApplication app)
    {
        var old = app.MapGroup("/admin").RequireAuthorization(p => p.AddAuthenticationSchemes(Web.AdminAuth.Scheme).RequireAuthenticatedUser());
        old.MapGet("/players", (HttpRequest r) => To(r.Query["playerId"].ToString() is { Length: > 0 } id ? Person(id) : r.Query["number"].ToString() is { Length: > 0 } n ? QueryHelpers.AddQueryString("/admin/people/all", "q", "#" + n) : "/admin/people/all"));
        old.MapGet("/races", () => To("/admin/racing/online"));
        old.MapGet("/shares", () => To("/admin/growth/shared"));
        old.MapGet("/problem", (string? id, string? report) => To(string.IsNullOrWhiteSpace(id) ? "/admin/problems" : $"/admin/problems/current/{Uri.EscapeDataString("p" + id)}{(long.TryParse(report, NumberStyles.None, CultureInfo.InvariantCulture, out long r) ? "?at=r" + r : "")}"));
        old.MapGet("/analytics/person", (string? id, string? player) => To(Person(id ?? player ?? "")));
        old.MapGet("/analytics/pair", (string? a, string? b) => To($"/admin/people/all/{Uri.EscapeDataString($"{a}+{b}")}"));
        old.MapGet("/analytics/visit", async (string? id, DeskBooks books) => To(Person(Guid.TryParse(id, out var visit) && (await books.GetAsync()).VisitById.GetValueOrDefault(visit) is { P: { } p } ? $"{p.Key}{VisitPage.Mark}{visit}" : id ?? "")));
        old.MapGet("/analytics", async (HttpRequest r, DeskBooks books) => To(Analytics(r, await books.GetAsync())));
    }
    static IResult To(string address) => Results.LocalRedirect(address);
    static string Person(string id) => $"/admin/people/all/{Uri.EscapeDataString(id)}";
    static string? Within(string? days) => int.TryParse(days, NumberStyles.None, CultureInfo.InvariantCulture, out int n) ? n switch { <= 1 => "today", <= 7 => "7", <= 30 => "30", <= 90 => "90", _ => null } : null;

    static string Analytics(HttpRequest r, DeskBook book)
    {
        var place = r.Query["view"].ToString() switch
        {
            "people" => "people/all", "journeys" => "explore/road", "network" => "explore/map", "arriving" => "growth/from", "returning" => "explore/return", "sharing" => "growth/shared", "racing" => "racing/all", "online" => "racing/online",
            "tv" => "problems/tv", "devices" => "explore/devices", "health" => "problems", "testflight" => "growth/apps", _ => "explore/people",
        };
        var q = new Dictionary<string, string?>(); if (Within(r.Query["days"]) is { } span) q["in"] = span;
        foreach (var (key, value) in r.Query) if (Filters.ContainsKey(key) && value.ToString() is { Length: > 0 } v && Now(book, key, v) is (var now, { } said)) q[now] = said;
        return QueryHelpers.AddQueryString("/admin/" + place, q);
    }

    /// <summary>Problems is where it was, and said its period, "all", and "tests" in other words. A number of days played is a filter of today's, so only the others are periods.</summary>
    internal static Ask Problems(HttpRequest r, Ask ask)
    {
        if (ask is not { Place: Place.Problems, ListKey: null }) return ask; static bool Yes(string? v) => "true".Equals(v, StringComparison.OrdinalIgnoreCase);
        var days = r.Query["days"].ToString(); if (days is "7" or "30" or "90") ask = ask.With("days", null) with { In = Within(days) };
        return Yes(r.Query["tests"]) ? ask with { ListKey = "tests", In = null } : Yes(r.Query["all"]) ? ask with { ListKey = "fixed" } : ask;
    }
}
