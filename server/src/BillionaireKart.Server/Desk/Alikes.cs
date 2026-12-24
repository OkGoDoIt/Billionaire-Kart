using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>The likeliest pairs who may be one person (Likeness.cs). Comparing everybody with everybody takes seconds once there are thousands, so it is done
/// every few minutes and behind the pages. What the owner said of a pair since counts at once.</summary>
public sealed class Alikes(IServiceScopeFactory scopes, ILogger<Alikes> log)
{
    static readonly TimeSpan Keep = TimeSpan.FromMinutes(5);
    /// <summary>So few that it never becomes a chore: with some answered, the next ones follow. A mere "Possibly" is only said on the person's own page.</summary>
    const int Most = 20, Likely = 6;
    IReadOnlyList<Likeness>? _all; DateTimeOffset _at; int _busy;

    public async Task<IReadOnlyList<Likeness>> GetAsync(KartDb db, Network net, Func<Guid, Guid?> personOf, CancellationToken ct = default)
    {
        if (_all == null) await FindAsync(db, net);
        else if (DateTimeOffset.UtcNow - _at > Keep && Interlocked.Exchange(ref _busy, 1) == 0) _ = Task.Run(async () =>
        {
            try { using var scope = scopes.CreateScope(); await FindAsync(scope.ServiceProvider.GetRequiredService<KartDb>(), net); }
            catch (Exception e) { log.LogWarning(e, "Who may be the same person could not be worked out"); }
            finally { _busy = 0; }
        });
        var apart = (await db.PersonLinks.AsNoTracking().Where(l => !l.Same).Select(l => new { l.A, l.B }).ToListAsync(ct)).SelectMany(l => personOf(l.A) is { } a && personOf(l.B) is { } b ? new[] { (a, b), (b, a) } : []).ToHashSet();
        return [.. _all!.Where(l => personOf(l.A.Id) is { } a && personOf(l.B.Id) is { } b && a != b && !apart.Contains((a, b))).Take(Most)];
    }
    async Task FindAsync(KartDb db, Network net) { _all = await Likeness.Best(db, net, Likely, 400); _at = DateTimeOffset.UtcNow; }
}
