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
        if (!_known.ContainsKey(browser)) await Change.InTurnAsync(async () => { await PutAsync(browser); return true; });
    }
    async Task PutAsync(Guid browser)
    {
        if (_known.ContainsKey(browser)) return;
        using var scope = scopes.CreateScope(); var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        if (!await db.PersonLinks.AnyAsync(l => l.A == browser && l.B == Browser))
        {
            db.PersonLinks.Add(new PersonLink { A = browser, B = Browser, Same = true, At = DateTimeOffset.UtcNow }); await db.SaveChangesAsync();
            await OneAsync(db); await SamePerson.RefreshAsync(db); books.Forget();
        }
        _known.TryAdd(browser, true);   // only once it is on record: until then every page tries again
    }

    /// <summary>The owner is one person. That outranks an earlier "Not mine" or "Somebody else" between what is theirs now, which would keep them two.</summary>
    static async Task OneAsync(KartDb db)
    {
        var all = (await SamePerson.PeopleOf(db, await OfAsync(db))).SelectMany(p => p).ToArray();
        await db.PersonLinks.Where(l => !l.Same && all.Contains(l.A) && all.Contains(l.B)).ExecuteDeleteAsync();
    }

    /// <summary>"This is me", said of a person. All that is theirs is marked at one moment, by which it is known later what was said together (<see cref="TogetherAsync"/>).</summary>
    public async Task MarkAsync(KartDb db, Guid visitor)
    {
        await SamePerson.RefreshAsync(db);
        var all = (await SamePerson.PeopleOf(db, [visitor])).SelectMany(p => p).ToArray(); if (all.Length == 0) return; var now = DateTimeOffset.UtcNow;
        await db.PersonLinks.Where(l => l.B == Visitor && all.Contains(l.A)).ExecuteDeleteAsync();
        db.PersonLinks.AddRange(all.Select(v => new PersonLink { A = v, B = Visitor, Same = true, At = now })); await db.SaveChangesAsync();
        await OneAsync(db); await SamePerson.RefreshAsync(db); books.Forget();
    }

    /// <summary>What "This is me" was said of at once, where it was several browsers and apps, and when.</summary>
    public static async Task<IReadOnlyList<(DateTimeOffset At, Guid[] All)>> TogetherAsync(KartDb db) =>
        [.. (await db.PersonLinks.AsNoTracking().Where(l => l.B == Visitor && l.Same).ToListAsync()).GroupBy(l => l.At).Where(g => g.Count() > 1).OrderByDescending(g => g.Key).Select(g => (g.Key, g.Select(l => l.A).ToArray()))];

    /// <summary>Whatever this browser has been here as. The admin is open in it, so none of that can be somebody else's: the next page would make it the owner's again.</summary>
    public static async Task<HashSet<Guid>> HereAsync(KartDb db, HttpContext? http) =>
        http != null && BrowserCookie.Read(http.Request) is { } cookie ? (await db.AnalyticsVisits.Where(v => v.BrowserId == cookie).Select(v => v.VisitorId).Distinct().ToListAsync()).ToHashSet() : [];

    /// <summary>"Not mine", said of some of the owner's browsers and apps: they are somebody else's, one person's, and the rest stay the owner's.</summary>
    public async Task LetGoAsync(KartDb db, Guid[] leave)
    {
        await SamePerson.RefreshAsync(db);
        var rest = (await SamePerson.PeopleOf(db, leave)).SelectMany(p => p).Except(leave).ToArray();
        var browsers = await db.AnalyticsVisits.Where(v => leave.Contains(v.VisitorId) && v.BrowserId != null).Select(v => v.BrowserId!.Value).Distinct().ToArrayAsync();
        var marks = await db.PersonLinks.AsNoTracking().Where(l => l.Same && (l.B == Visitor || l.B == Browser)).ToListAsync(); var now = DateTimeOffset.UtcNow;
        // what was the owner's by the same cookie stays theirs by name, each with a moment of its own
        var by = await db.AnalyticsVisits.Where(v => rest.Contains(v.VisitorId) && v.BrowserId != null && browsers.Contains(v.BrowserId.Value)).Select(v => v.VisitorId).Distinct().ToListAsync();
        db.PersonLinks.AddRange(by.Except(marks.Where(l => l.B == Visitor).Select(l => l.A)).Select((v, i) => new PersonLink { A = v, B = Visitor, Same = true, At = now.AddMilliseconds(i) })); await db.SaveChangesAsync();
        await db.PersonLinks.Where(l => l.B == Visitor && leave.Contains(l.A) || l.B == Browser && browsers.Contains(l.A)).ExecuteDeleteAsync();
        foreach (var b in browsers) _known.TryRemove(b, out _);
        // the owner is given no name, so one that they have is from before they were taken for the owner, and goes with them
        await SamePerson.PartAsync(db, leave, rest, marks.Where(l => leave.Contains(l.A) || browsers.Contains(l.A)).Select(l => l.At).DefaultIfEmpty().Min()); books.Forget();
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
