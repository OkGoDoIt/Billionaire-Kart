using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>The likeliest pairs who may be one person (Likeness.cs). Comparing everybody with everybody takes seconds once there are thousands, so it is done
/// every few minutes and behind the pages. What the owner said of a pair since counts at once.</summary>
public sealed class Alikes(IServiceScopeFactory scopes, DeskBooks books, ILogger<Alikes> log)
{
    static readonly TimeSpan Keep = TimeSpan.FromMinutes(5), Patience = TimeSpan.FromMilliseconds(400);
    /// <summary>So few that it never becomes a chore: with some answered, the next ones follow. A mere "Possibly" is only said on the person's own page.</summary>
    const int Most = 20, Likely = 6;
    volatile IReadOnlyList<Likeness>? _all; DateTimeOffset _at; int _busy;

    public async Task<IReadOnlyList<Likeness>> GetAsync(KartDb db, Network net, Func<Guid, Guid?> personOf, CancellationToken ct = default)
    {
        if ((_all == null || DateTimeOffset.UtcNow - _at > Keep) && Interlocked.Exchange(ref _busy, 1) == 0)
        {
            var found = Task.Run(() => FindAsync(net), CancellationToken.None);
            if (_all == null) await Task.WhenAny(found, Task.Delay(Patience, ct));   // the first page after a start does not wait for it for long
        }
        if (_all is not { } all) return [];
        var apart = (await db.PersonLinks.AsNoTracking().Where(l => !l.Same).Select(l => new { l.A, l.B }).ToListAsync(ct)).SelectMany(l => personOf(l.A) is { } a && personOf(l.B) is { } b ? new[] { (a, b), (b, a) } : []).ToHashSet();
        // one question about somebody at a time: its answer can settle the others
        var asked = new HashSet<Guid>();
        return [.. all.Where(l => personOf(l.A.Id) is { } a && personOf(l.B.Id) is { } b && a != b && !apart.Contains((a, b)) && !asked.Contains(a) && !asked.Contains(b) && asked.Add(a) && asked.Add(b)).Take(Most)];
    }
    async Task FindAsync(Network net)
    {
        try
        {
            using var scope = scopes.CreateScope(); bool first = _all == null; var began = DateTimeOffset.UtcNow;
            var all = await Likeness.Best(scope.ServiceProvider.GetRequiredService<KartDb>(), net, Likely, 400); _at = DateTimeOffset.UtcNow; _all = all;
            if (first && _at - began > Patience) books.Forget();
        }
        catch (Exception e) { log.LogWarning(e, "Who may be the same person could not be worked out"); }
        finally { _busy = 0; }
    }
}
