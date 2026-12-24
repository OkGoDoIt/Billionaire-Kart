using System.Globalization;
using BillionaireKart.Server.Data;
using Microsoft.AspNetCore.WebUtilities;

namespace BillionaireKart.Server.Desk;

/// <summary>The admin's addresses before December 2026, for bookmarks, for links in old notes, and for tools/problems.mjs: each leads to where the same thing is now.</summary>
public static class OldAddresses
{
    /// <summary>A filter as Analytics called it, by what it is called now. Values that were written differently are put right in <see cref="Value"/>.</summary>
    static readonly Dictionary<string, string> Filters = new()
    {
        ["track"] = "track", ["racer"] = "racer", ["mode"] = "mode", ["online"] = "online", ["cc"] = "cc", ["level"] = "skill", ["players"] = "humans", ["controls"] = "controls", ["ontv"] = "tv", ["device"] = "on", ["model"] = "model", ["os"] = "system", ["connection"] = "connection", ["provider"] = "provider",
        ["visitor"] = "back", ["firstpage"] = "landed", ["country"] = "where", ["region"] = "region", ["city"] = "city", ["language"] = "language", ["quality"] = "quality", ["version"] = "release", ["firstweek"] = "first", ["week"] = "week", ["tester"] = "beta",
    };
    static string Value(string key, string v) => (key, v) switch
    {
        ("device", "desktop" or "handheld") => "computer", ("online", "yes") => "online", ("online", _) => "alone", ("version", _) => v.Length > 7 ? v[..7] : v, _ => v,
    };

    public static void Map(WebApplication app)
    {
        var old = app.MapGroup("/admin").RequireAuthorization(p => p.AddAuthenticationSchemes(Web.AdminAuth.Scheme).RequireAuthenticatedUser());
        old.MapGet("/players", (HttpRequest r) => To(r.Query["playerId"].ToString() is { Length: > 0 } id ? Person(id) : r.Query["number"].ToString() is { Length: > 0 } n ? QueryHelpers.AddQueryString("/admin/people/all", "q", "#" + n) : "/admin/people/all"));
        old.MapGet("/races", () => To("/admin/racing/online"));
        old.MapGet("/shares", () => To("/admin/growth/shared"));
        old.MapGet("/problem", (long? id) => To(id is long p ? $"/admin/problems/current/p{p}" : "/admin/problems"));
        old.MapGet("/analytics/person", (string? id, string? player) => To(Person(id ?? player ?? "")));
        old.MapGet("/analytics/pair", (string? a, string? b) => To($"/admin/people/all/{Uri.EscapeDataString($"{a}+{b}")}"));
        old.MapGet("/analytics/visit", async (Guid? id, DeskBooks books) => To((await books.GetAsync()).Visits.FirstOrDefault(v => v.Id == id) is { P: { } p } v ? Person($"{p.Key}@visit-{v.Id}") : "/admin/people/all/" + id));
        old.MapGet("/analytics", (HttpRequest r) => To(Analytics(r)));
    }
    static IResult To(string address) => Results.LocalRedirect(address);
    static string Person(string id) => $"/admin/people/all/{Uri.EscapeDataString(id)}";

    static string Analytics(HttpRequest r)
    {
        var place = r.Query["view"].ToString() switch
        {
            "people" => "people/all", "journeys" => "explore/road", "network" => "explore/map", "arriving" => "growth/from", "returning" => "explore/return", "sharing" => "growth/shared", "racing" => "racing/all", "online" => "racing/online",
            "tv" => "problems/tv", "devices" => "explore/devices", "health" => "problems", "testflight" => "growth/apps", _ => "explore/people",
        };
        var q = new Dictionary<string, string?>();
        if (int.TryParse(r.Query["days"], NumberStyles.None, CultureInfo.InvariantCulture, out int days)) q["in"] = days switch { <= 1 => "today", <= 7 => "7", <= 30 => "30", <= 90 => "90", _ => null };
        foreach (var (key, value) in r.Query) if (Filters.TryGetValue(key, out var now) && value.ToString() is { Length: > 0 } v) q[now] = Value(key, v);
        return QueryHelpers.AddQueryString("/admin/" + place, q.Where(x => x.Value != null)!);
    }
}
