using System.Diagnostics;
using System.Runtime.CompilerServices;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>
/// The one <see cref="DeskBook"/> that every page reads. The races run in the same process, so the admin takes only a small part of it: the book is there only
/// while somebody looks, there is one load at a time, and the next one waits in proportion to how long the last one took.
/// </summary>
public sealed class DeskBooks(IServiceScopeFactory scopes, Twins twins, IHostApplicationLifetime host, ILogger<DeskBooks> log) : IDisposable
{
    /// <summary>A new book comes this soon at the earliest, and only once this many times what the last one took has gone by.</summary>
    internal TimeSpan Soonest { get; init; } = TimeSpan.FromSeconds(10);
    internal int Rest { get; init; } = 30;
    /// <summary>A page that comes when nobody has asked whether there is anything new for this long waits for the answer.</summary>
    static readonly TimeSpan Stale = TimeSpan.FromSeconds(60);
    /// <summary>Those who are here stay longer, and the book says how long, so it is made again this often even if nothing else happens.</summary>
    static readonly TimeSpan Oldest = TimeSpan.FromMinutes(10);
    /// <summary>The book goes when no page was asked for and none was open for this long.</summary>
    static readonly TimeSpan Unlooked = TimeSpan.FromMinutes(5);
    /// <summary>From here on the log says how large it has become, at most once an hour.</summary>
    static readonly TimeSpan Long = TimeSpan.FromSeconds(5); const double Full = .5;

    readonly Lock _gate = new(); Timer? _unlooked;
    DeskBook? _book; Task<DeskBook>? _making; string _seen = ""; bool _changed; DateTimeOffset _asked, _next, _warned;

    /// <summary>For a page. It waits only when there is no book, when the owner just changed something, or when it could be long out of date.</summary>
    public async Task<DeskBook> GetAsync(CancellationToken ct = default)
    {
        while (true)
        {
            Task<DeskBook> making;
            lock (_gate)
            {
                Looked();
                var since = DateTimeOffset.UtcNow - _asked;
                if (_book != null && !_changed && since < Stale) { if (since > Soonest) _ = Make(); return _book; }
                ct.ThrowIfCancellationRequested(); making = Make();
            }
            await making.WaitAsync(ct);   // whoever goes away stops waiting, and the book is still made for the others
        }
    }

    /// <summary>For an open page that watches: a newer book, if something happened and it is time for one.</summary>
    public Task<DeskBook> NewestAsync(CancellationToken ct) { lock (_gate) { Looked(); return Make().WaitAsync(ct); } }

    /// <summary>The owner changed something: the next page shows it.</summary>
    public void Forget() { lock (_gate) _changed = true; }

    void Looked() => (_unlooked ??= new(_ => Drop())).Change(Unlooked, Timeout.InfiniteTimeSpan);

    /// <summary>Nobody looks any more, so the memory goes back. What is left is little, and so is the pause for it.</summary>
    internal void Drop() { if (LetGo()) GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: true, compacting: true); }

    /// <summary>Apart from <see cref="Drop"/>, whose frame would hold on to the book while the memory is collected.</summary>
    [MethodImpl(MethodImplOptions.NoInlining)]
    bool LetGo()
    {
        lock (_gate)
        {
            if (_making is { IsCompleted: false }) { Looked(); return false; }
            (_book, _making, _seen) = (null, null, "");
        }
        twins.Drop(); return true;
    }

    Task<DeskBook> Make() => _making is { IsCompleted: false } making ? making : _making = Task.Run(() => MakeAsync(host.ApplicationStopping));

    async Task<DeskBook> MakeAsync(CancellationToken ct)
    {
        DeskBook? last; bool changed; lock (_gate) (last, changed, _changed) = (_book, _changed, false);
        try
        {
            using var scope = scopes.CreateScope(); var db = scope.ServiceProvider.GetRequiredService<KartDb>(); var asked = DateTimeOffset.UtcNow;
            if (last != null && !changed && asked < _next) { _asked = asked; return last; }
            var seen = await SeenAsync(db, ct);
            if (last != null && !changed && seen == _seen && last.AsOf == (SamePerson.Changes, twins.Changes) && last.Made > DeskClock.Now - Oldest && DeskClock.Day(last.Made) == DeskClock.Today) { _asked = asked; return last; }

            var watch = Stopwatch.StartNew(); var book = await ActivatorUtilities.CreateInstance<BookLoader>(scope.ServiceProvider).LoadAsync(last, ct); var took = watch.Elapsed;
            var now = DateTimeOffset.UtcNow; lock (_gate) (_book, _seen, _asked, _next) = (book, seen, now, now + (Rest * took is var rest && rest > Soonest ? rest : Soonest));
            Size(book, took); return book;
        }
        catch (Exception e)
        {
            lock (_gate) _changed |= changed;
            if (!ct.IsCancellationRequested) log.LogWarning(e, "The admin's book could not be made");
            throw;
        }
    }

    void Size(DeskBook book, TimeSpan took)
    {
        long held = Environment.WorkingSet, most = GC.GetGCMemoryInfo().TotalAvailableMemoryBytes;
        if (took < Long && held < most * Full || DateTimeOffset.UtcNow - _warned < TimeSpan.FromHours(1)) return; _warned = DateTimeOffset.UtcNow;
        log.LogWarning("The admin's book has become large: {Visits} visits in {Ms} ms, and the server holds {Mb} MB, of {Most} MB that its heap may have", book.Visits.Count, (long)took.TotalMilliseconds, held >> 20, most >> 20);
    }

    /// <summary>Everything that would make another book. A heartbeat alone is nothing new, unless by it somebody has come, or has not been heard of for too long.</summary>
    static async Task<string> SeenAsync(KartDb db, CancellationToken ct)
    {
        DateTimeOffset here = DeskClock.Now - DeskBook.HereFor, going = DeskClock.Now - DeskBook.GoingFor;
        return await db.Database.SqlQuery<string>($"""
            SELECT concat_ws('|', (SELECT max(id) FROM analytics_events), (SELECT count(*) FROM analytics_visits),
                (SELECT md5(string_agg(id::text, '' ORDER BY id)) FROM analytics_visits WHERE last_seen_at > {here} AND NOT automated),
                (SELECT md5(string_agg(id::text, '' ORDER BY id)) FROM analytics_visits WHERE last_seen_at > {going} AND NOT automated),
                (SELECT max(id) FROM problem_reports), (SELECT max(id) FROM person_links), (SELECT concat(count(*), '-', count(left_at)) FROM room_stays), (SELECT count(*) FROM shares), (SELECT max(id) FROM races),
                (SELECT max(seen_at) FROM site_releases), (SELECT max(checked_at) FROM testflight_snapshots), (SELECT count(*) FROM posted_links)) AS "Value"
            """).FirstAsync(ct);
    }

    public void Dispose() => _unlooked?.Dispose();
}
