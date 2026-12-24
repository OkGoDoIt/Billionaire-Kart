using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Web;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>
/// The owner, and the agents that test for them: one person, who makes half of all visits and is in no figure unless asked. Which browsers and
/// apps are theirs is kept in person_links, with one of two fixed ids in place of a second visitor:
/// a browser that is signed in to the admin, or that opened the private link (<see cref="Path"/>), by its cookie; and
/// a browser or app that the owner marked with "This is me". SamePerson.cs joins them all, so what they add later finds them.
/// </summary>
public sealed class You(IConfiguration config, IServiceScopeFactory scopes, DeskBooks books)
{
    /// <summary>The other end of a person_links row that says this visitor is the owner.</summary>
    public static readonly Guid Visitor = new("0e0e0e0e-0001-4000-8000-000000000000");
    /// <summary>The same for a browser, by its cookie (BrowserCookie), whatever visitor ids it has had.</summary>
    public static readonly Guid Browser = new("0e0e0e0e-0002-4000-8000-000000000000");
    readonly ConcurrentDictionary<Guid, bool> _known = new();

    /// <summary>Every visitor that is the owner.</summary>
    public static async Task<HashSet<Guid>> OfAsync(KartDb db, CancellationToken ct = default) => (await db.AnalyticsVisits
        .Where(v => db.PersonLinks.Any(l => l.Same && (l.B == Visitor && l.A == v.VisitorId || l.B == Browser && l.A == v.BrowserId))).Select(v => v.VisitorId).Distinct().ToListAsync(ct)).ToHashSet();

    /// <summary>A page of the admin is open in this browser, so it is the owner's.</summary>
    public async Task NoteAsync(HttpContext ctx)
    {
        if (BrowserCookie.Read(ctx.Request) is { } id) await RememberAsync(id);
    }

    async Task RememberAsync(Guid browser)
    {
        if (!_known.TryAdd(browser, true)) return;
        using var scope = scopes.CreateScope(); var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        if (await db.PersonLinks.AnyAsync(l => l.A == browser && l.B == Browser)) return;
        db.PersonLinks.Add(new PersonLink { A = browser, B = Browser, Same = true, At = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(); await SamePerson.RefreshAsync(db); books.Forget();
    }

    /// <summary>"This is me", said of a person, and taken back of one.</summary>
    public async Task MarkAsync(KartDb db, Guid visitor, bool me)
    {
        await SamePerson.RefreshAsync(db);
        var all = (await SamePerson.PeopleOf(db, [visitor])).SelectMany(p => p).ToArray(); if (all.Length == 0) return;
        var browsers = await db.AnalyticsVisits.Where(v => all.Contains(v.VisitorId) && v.BrowserId != null).Select(v => v.BrowserId!.Value).Distinct().ToArrayAsync();
        await db.PersonLinks.Where(l => l.B == Visitor && all.Contains(l.A) || l.B == Browser && browsers.Contains(l.A) && !me).ExecuteDeleteAsync();
        if (me) { db.PersonLinks.AddRange(all.Select(v => new PersonLink { A = v, B = Visitor, Same = true, At = DateTimeOffset.UtcNow })); await db.SaveChangesAsync(); }
        foreach (var b in browsers) _known.TryRemove(b, out _);
        await SamePerson.RefreshAsync(db); books.Forget();
    }

    /// <summary>"Not mine", said of one of the owner's browsers or apps: it is somebody else's, and the rest stay the owner's.</summary>
    public async Task LetGoAsync(KartDb db, Guid visitor)
    {
        await SamePerson.RefreshAsync(db);
        var rest = (await SamePerson.PeopleOf(db, [visitor])).SelectMany(p => p).Where(v => v != visitor).ToArray(); if (rest.Length == 0) return;
        var browsers = await db.AnalyticsVisits.Where(v => v.VisitorId == visitor && v.BrowserId != null).Select(v => v.BrowserId!.Value).Distinct().ToArrayAsync();
        // what was the owner's by the same cookie stays theirs by name
        var known = await db.PersonLinks.Where(l => l.B == Visitor && l.Same).Select(l => l.A).ToListAsync(); var now = DateTimeOffset.UtcNow;
        var by = await db.AnalyticsVisits.Where(v => rest.Contains(v.VisitorId) && v.BrowserId != null && browsers.Contains(v.BrowserId.Value)).Select(v => v.VisitorId).Distinct().ToListAsync();
        db.PersonLinks.AddRange(by.Except(known).Select(v => new PersonLink { A = v, B = Visitor, Same = true, At = now })); await db.SaveChangesAsync();
        await db.PersonLinks.Where(l => l.B == Visitor && l.A == visitor || l.B == Browser && browsers.Contains(l.A)).ExecuteDeleteAsync();
        foreach (var b in browsers) _known.TryRemove(b, out _);
        await SamePerson.SeparateAsync(db, visitor); books.Forget();
    }

    /// <summary>A link that only the owner knows, made from the admin's own secret: opened once in a browser, that browser is theirs from then on. For agents
    /// that test in a real browser, which nothing else tells from a player.</summary>
    public string Path => "/api/you/" + Key;
    string Key => Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(config["Kart:AdminToken"] ?? ""), "the owner's browsers"u8))[..24];

    public static void Map(WebApplication app) => app.MapGet("/api/you/{key}", async (string key, HttpContext ctx, You you, AdminAuth auth, IHostEnvironment env) =>
    {
        if (!auth.Enabled || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes(you.Key))) return Results.NotFound();
        await you.RememberAsync(BrowserCookie.Read(ctx.Request) ?? BrowserCookie.Give(ctx, !env.IsDevelopment() || ctx.Request.IsHttps));
        ctx.Response.Headers.CacheControl = "no-store";
        return Results.Redirect("/play");
    });
}
