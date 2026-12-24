using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>What one press changed in what is on record about people. It is more than what the button says: who is one person with somebody who is banned is banned as well,
/// and who joins somebody left out is left out (SamePerson.cs). So it is found by comparing, and taking it back puts exactly these rows back and leaves everything else.</summary>
public sealed class Change
{
    sealed record State(Dictionary<long, PersonLink> Links, Dictionary<long, KnownPerson> Names, Dictionary<Guid, DateTimeOffset> Bans, HashSet<Guid> Out);
    static async Task<State> Read(KartDb db) => new(await db.PersonLinks.AsNoTracking().ToDictionaryAsync(l => l.Id), await db.KnownPeople.AsNoTracking().ToDictionaryAsync(k => k.Id),
        await db.Players.Where(p => p.BannedAt != null).ToDictionaryAsync(p => p.Id, p => p.BannedAt!.Value), await db.AnalyticsVisits.Where(v => v.Automated).Select(v => v.Id).ToHashSetAsync());
    static (long[] Made, T[] Gone) Rows<T>(Dictionary<long, T> was, Dictionary<long, T> now, Func<T, T, bool> same) =>
        ([.. now.Where(x => !was.TryGetValue(x.Key, out var w) || !same(w, x.Value)).Select(x => x.Key)], [.. was.Where(x => !now.TryGetValue(x.Key, out var n) || !same(x.Value, n)).Select(x => x.Value)]);

    static readonly SemaphoreSlim Turn = new(1, 1);
    /// <summary>What is on record about people is changed by one press at a time: whatever another one wrote in between would be taken for a part of this one, and be taken back with it.</summary>
    public static async Task<T> InTurnAsync<T>(Func<Task<T>> what) { await Turn.WaitAsync(); try { return await what(); } finally { Turn.Release(); } }

    long[] _linked = [], _named = []; PersonLink[] _unlinked = []; KnownPerson[] _unnamed = [];
    (Guid Player, DateTimeOffset? Was, DateTimeOffset? Now)[] _bans = []; Guid[] _leftOut = [], _counted = [];
    /// <summary>Who was not banned before.</summary>
    public IEnumerable<Guid> Banned => _bans.Where(b => b is { Was: null, Now: not null }).Select(b => b.Player);
    /// <summary>Visits that were left out before and count now.</summary>
    public int Counted => _counted.Length;

    /// <summary>Does it, and finds what that changed. Only <see cref="InTurnAsync"/>, as is <see cref="TakeBackAsync"/>.</summary>
    public static async Task<Change> OfAsync(KartDb db, Func<Task> press)
    {
        await SamePerson.RefreshAsync(db);   // what the rules would have done anyway is no part of it
        var was = await Read(db); await press(); var now = await Read(db); var c = new Change();
        // a browser that turns out to be the owner's meanwhile (You.cs) is no part of it either
        (c._linked, c._unlinked) = Rows(was.Links, now.Links, (_, _) => true); c._linked = [.. c._linked.Where(id => now.Links[id].B != You.Browser)];
        (c._named, c._unnamed) = Rows(was.Names, now.Names, (a, b) => (a.Name, a.VisitorId, a.PlayerId, a.HomeCity, a.HomeCountry, a.SetAt) == (b.Name, b.VisitorId, b.PlayerId, b.HomeCity, b.HomeCountry, b.SetAt));
        c._bans = [.. was.Bans.Keys.Union(now.Bans.Keys).Select(id => (id, was.Bans.TryGetValue(id, out var w) ? w : (DateTimeOffset?)null, now.Bans.TryGetValue(id, out var n) ? n : (DateTimeOffset?)null)).Where(b => b.Item2 != b.Item3)];
        // only a word leaves visits out, and a crawler may have come by meanwhile
        var said = c._linked.Select(id => now.Links[id]).Where(l => l.B == Testing.Word && l.Same).Select(l => l.A).ToArray(); var more = now.Out.Except(was.Out).ToArray();
        c._leftOut = said.Length == 0 ? [] : await db.AnalyticsVisits.Where(v => more.Contains(v.Id) && said.Contains(v.VisitorId)).Select(v => v.Id).ToArrayAsync(); c._counted = [.. was.Out.Except(now.Out)];
        return c;
    }

    /// <summary>Puts it back, and says who is banned again.</summary>
    public async Task<IReadOnlyList<Guid>> TakeBackAsync(KartDb db)
    {
        db.ChangeTracker.Clear();
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            await db.PersonLinks.Where(l => _linked.Contains(l.Id)).ExecuteDeleteAsync(); await db.KnownPeople.Where(k => _named.Contains(k.Id)).ExecuteDeleteAsync();
            // whoever deleted what is on record about them meanwhile stays gone
            var ids = _unlinked.SelectMany(l => new[] { l.A, l.B }).Concat(_unnamed.Select(k => k.VisitorId).OfType<Guid>()).Distinct().ToArray(); var players = _unnamed.Select(k => k.PlayerId).OfType<Guid>().ToArray();
            var here = (await db.AnalyticsVisits.Where(v => ids.Contains(v.VisitorId)).Select(v => v.VisitorId).Distinct().ToListAsync()).Concat([You.Visitor, You.Browser, Testing.Word]).ToHashSet(); var online = await db.Players.Where(p => players.Contains(p.Id)).Select(p => p.Id).ToHashSetAsync();
            // and what was said again meanwhile, as of a browser that opened the admin, is there already
            var again = (await db.PersonLinks.Select(l => new { l.A, l.B, l.Same }).ToListAsync()).Select(l => (l.A, l.B, l.Same)).ToHashSet();
            db.PersonLinks.AddRange(_unlinked.Where(l => (l.B == You.Browser || here.Contains(l.A)) && here.Contains(l.B) && !again.Contains((l.A, l.B, l.Same)))); db.KnownPeople.AddRange(_unnamed.Where(k => k.VisitorId is Guid v && here.Contains(v) || k.PlayerId is Guid p && online.Contains(p)));
            await db.SaveChangesAsync();
            foreach (var (player, was, now) in _bans) await db.Players.Where(p => p.Id == player && p.BannedAt == now).ExecuteUpdateAsync(u => u.SetProperty(p => p.BannedAt, was));
            await db.AnalyticsVisits.Where(v => _leftOut.Contains(v.Id)).ExecuteUpdateAsync(u => u.SetProperty(v => v.Automated, false)); await db.AnalyticsVisits.Where(v => _counted.Contains(v.Id)).ExecuteUpdateAsync(u => u.SetProperty(v => v.Automated, true));
            await tx.CommitAsync();
        }
        await SamePerson.RefreshAsync(db); return [.. _bans.Where(b => b.Was != null).Select(b => b.Player)];
    }
}
