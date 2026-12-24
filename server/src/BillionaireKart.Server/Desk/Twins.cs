using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Two people who may be one, and what speaks for it (Analytics/Likeness.cs).</summary>
public sealed record Twin(Person A, Person B, Likeness Like)
{
    public Person Other(Person p) => p == A ? B : A;
    static readonly string[] Begins = ["The ", "Both ", "Nobody ", "Only ", "Left ", "Never ", "Last "];
    /// <summary>"Both look like the same iPhone, on iOS 26.2, and the same internet provider in Seattle".</summary>
    public string Why => Say.List(Like.Reasons.Select((r, i) => i > 0 && Begins.Any(b => r.StartsWith(b, StringComparison.Ordinal)) ? char.ToLowerInvariant(r[0]) + r[1..] : r));
}

/// <summary>Who may be one person, the likeliest first. Everybody is compared with everybody who has the same screen, which takes seconds with thousands of people. So it is
/// done beside the pages, again after a while, and a page never waits for more than a moment: it only suggests, and what it says is held against the book each time.</summary>
public sealed class Twins(IServiceScopeFactory scopes, DeskBooks books, ILogger<Twins> log)
{
    static readonly TimeSpan AMoment = TimeSpan.FromMilliseconds(400);
    readonly Lock _gate = new(); IReadOnlyList<Likeness> _found = []; DateTimeOffset _next; Task? _looking; volatile bool _old;

    async Task Look()
    {
        var watch = System.Diagnostics.Stopwatch.StartNew(); bool first = _next == default && _found.Count == 0; _old = false;
        try
        {
            using var scope = scopes.CreateScope(); var s = scope.ServiceProvider;
            _found = await Likeness.Best(s.GetRequiredService<KartDb>(), await s.GetRequiredService<Networks>().GetAsync(), 500);
        }
        catch (Exception e) { log.LogWarning(e, "Could not look for people who may be one"); }
        // To do has them from the book, which did not wait for the first ones
        if (first && _found.Count > 0 && watch.Elapsed > AMoment) books.Forget();
        _next = DateTimeOffset.UtcNow + (_old ? TimeSpan.Zero : TimeSpan.FromSeconds(10) + 30 * watch.Elapsed);
    }
    /// <summary>So few that it never becomes a chore: with some answered, the next ones follow. A mere "Possibly" is only said on the person's own page.</summary>
    const int Most = 20, Likely = 6;
    /// <summary>What To do asks: only what is likely, and one question about somebody at a time, as its answer can settle the others.</summary>
    public static (IReadOnlyList<Twin> Now, int Later) ToAsk(IReadOnlyList<Twin> all) { var asked = new HashSet<Person>(); List<Twin> one = [.. all.Where(t => t.Like.Score >= Likely && !asked.Contains(t.A) && !asked.Contains(t.B) && asked.Add(t.A) && asked.Add(t.B))]; return ([.. one.Take(Most)], Math.Max(0, one.Count - Most)); }

    /// <summary>The owner said who is whom.</summary>
    public void Forget() { _old = true; lock (_gate) _next = default; }

    /// <summary>All pairs that are still two people, and that the owner has not told apart.</summary>
    public async Task<IReadOnlyList<Twin>> AllAsync(DeskBook book, KartDb db)
    {
        Task? looking; lock (_gate) { if (_looking is not { IsCompleted: false } && DateTimeOffset.UtcNow >= _next) _looking = Task.Run(Look); looking = _looking; }
        if (looking is { IsCompleted: false }) await Task.WhenAny(looking, Task.Delay(AMoment));
        if (_found.Count == 0) return [];
        var apart = (await db.PersonLinks.AsNoTracking().Where(l => !l.Same).Select(l => new { l.A, l.B }).ToListAsync()).SelectMany(l => book.ByAny.GetValueOrDefault(l.A) is { } a && book.ByAny.GetValueOrDefault(l.B) is { } b ? new[] { (a, b), (b, a) } : []).ToHashSet();
        return [.. _found.Select(l => book.ByAny.GetValueOrDefault(l.A.Visitor) is { } a && book.ByAny.GetValueOrDefault(l.B.Visitor) is { } b && a != b && !apart.Contains((a, b)) ? new Twin(a, b, l) : null).OfType<Twin>().DistinctBy(t => (t.A, t.B))];
    }
}
