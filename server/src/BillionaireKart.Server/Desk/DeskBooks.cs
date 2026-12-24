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
    /// <summary>But one slow load does not hold the admin back for longer than this.</summary>
    static readonly TimeSpan Longest = TimeSpan.FromMinutes(2);
    /// <summary>Whoever comes back after nobody looked for this long waits for what is on record now.</summary>
    internal TimeSpan Stale { get; init; } = TimeSpan.FromSeconds(60);
    /// <summary>The book goes when nobody looked for this long.</summary>
    internal TimeSpan Unlooked { get; init; } = TimeSpan.FromMinutes(5);
    /// <summary>Those who are here stay longer, and the book says how long, so it is made again this often even if nothing else happens.</summary>
    static readonly TimeSpan Oldest = TimeSpan.FromMinutes(10);
    /// <summary>With more than this part of the server's memory in use there is no room for two books, so the old one goes before the next is made. The log then says how large it has become, as it does when a load takes long.</summary>
    internal double Full { get; init; } = .4;
    static readonly TimeSpan Long = TimeSpan.FromSeconds(5);

    readonly Lock _gate = new(); Timer? _unlooked;
    DeskBook? _book; Task<DeskBook>? _making; string _seen = "";
    /// <summary>Counts up when the book that is there no longer does: the owner changed something, or nobody has looked for a while. Pages wait until the book has caught up with it.</summary>
    int _wanted, _has;
    DateTimeOffset _looked, _next, _warned;

    /// <summary>For a page. It waits only when there is no book, or when the one that is there no longer does.</summary>
    public async Task<DeskBook> GetAsync(CancellationToken ct = default)
    {
        while (true)
        {
            Task<DeskBook> making;
            lock (_gate)
            {
                Looked();
                if (_book is { } book && _has == _wanted) { if (Due(book)) _ = Make(); return book; }
                ct.ThrowIfCancellationRequested(); making = Make();
            }
            await making.WaitAsync(ct);   // whoever goes away stops waiting, and the book is still made for the others
        }
    }

    /// <summary>For an open page that watches: a newer book, if something happened and it is time for one.</summary>
    public Task<DeskBook> NewestAsync(CancellationToken ct)
    {
        lock (_gate)
        {
            Looked();
            return _book is { } book && _has == _wanted && !Due(book) ? Task.FromResult(book) : Make().WaitAsync(ct);
        }
    }

    /// <summary>The owner changed something: the next page shows it.</summary>
    public void Forget() { lock (_gate) { _wanted++; _seen = ""; } }

    readonly SemaphoreSlim _putting = new(1, 1);
    /// <summary>The same, where only a small thing was changed: it is put into the book that is there. Two presses at once take turns, so that the later one leaves what is on record now.</summary>
    public async Task PutAsync(Touched what)
    {
        await _putting.WaitAsync();
        try
        {
            DeskBook? book;
            // a load that goes on may have read it from before, and who is who may have changed with it
            lock (_gate) book = what != Touched.Everything && _has == _wanted && _making is not { IsCompleted: false } && _book?.SameAsOf == SamePerson.Changes ? _book : null;
            if (book == null) { Forget(); return; }
            using var scope = scopes.CreateScope(); await ActivatorUtilities.CreateInstance<BookLoader>(scope.ServiceProvider, twins).PutAsync(book, what);
        }
        finally { _putting.Release(); }
    }

    void Looked()
    {
        var now = DateTimeOffset.UtcNow; if (now - _looked > Stale) _wanted++;
        _looked = now; DropLater();
    }

    /// <summary>It is time to ask whether something happened, or it was found meanwhile that others may be one person.</summary>
    bool Due(DeskBook book) => DateTimeOffset.UtcNow >= _next || book.AlikeAsOf != twins.Changes;

    void DropLater() => (_unlooked ??= new(_ => Drop())).Change(Unlooked, Timeout.InfiniteTimeSpan);

    /// <summary>Nobody looks any more, so the memory goes back. What is left is little, and so is the pause for it.</summary>
    internal void Drop() { if (LetGo()) GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: true, compacting: true); }

    /// <summary>Apart from <see cref="Drop"/>, whose frame would hold on to the book while the memory is collected.</summary>
    [MethodImpl(MethodImplOptions.NoInlining)]
    bool LetGo()
    {
        lock (_gate)
        {
            if (_making is { IsCompleted: false }) { DropLater(); return false; }
            (_book, _making, _seen) = (null, null, "");
        }
        twins.Drop(); return true;
    }

    Task<DeskBook> Make() => _making is { IsCompleted: false } making ? making : _making = Task.Run(() => MakeAsync(host.ApplicationStopping));

    async Task<DeskBook> MakeAsync(CancellationToken ct)
    {
        int wanted; bool rests; lock (_gate) (wanted, rests) = (_wanted, _has == _wanted && DateTimeOffset.UtcNow < _next);
        try
        {
            using var scope = scopes.CreateScope(); var db = scope.ServiceProvider.GetRequiredService<KartDb>();
            var seen = rests ? null : await SeenAsync(db, ct);
            if (Still(seen) is { } same)
            {
                if (same.AlikeAsOf != twins.Changes) await twins.AskAsync(same, db);
                if (!rests) lock (_gate) (_has, _next) = (wanted, DateTimeOffset.UtcNow + Soonest);
                return same;
            }

            var watch = Stopwatch.StartNew(); var book = await ActivatorUtilities.CreateInstance<BookLoader>(scope.ServiceProvider, twins).LoadAsync(HandOn(), ct); var took = watch.Elapsed;
            var rest = Rest * took; if (rest > Longest) rest = Longest; if (rest < Soonest) rest = Soonest;
            lock (_gate) (_book, _has, _seen, _next) = (book, wanted, wanted == _wanted ? seen ?? "" : "", DateTimeOffset.UtcNow + rest);
            Size(book, took); return book;
        }
        catch (Exception e)
        {
            if (!ct.IsCancellationRequested) log.LogWarning(e, "The admin's book could not be made");
            throw;
        }
    }

    /// <summary>The book that is there, if nothing has happened since. Without <paramref name="seen"/> that was not asked.</summary>
    DeskBook? Still(string? seen)
    {
        lock (_gate)
            return seen == null || seen == _seen && _book is { } b && b.SameAsOf == SamePerson.Changes && b.Made > DeskClock.Now - Oldest && DeskClock.Day(b.Made) == DeskClock.Today ? _book : null;
    }

    /// <summary>What the next book takes over from this one. Nothing of <see cref="MakeAsync"/> may hold on to the book itself, or it could not go when there is no room for two.</summary>
    [MethodImpl(MethodImplOptions.NoInlining)]
    Handed? HandOn()
    {
        lock (_gate)
        {
            var handed = _book?.HandOn(); if (Used().Part > Full) _book = null;
            return handed;
        }
    }

    /// <summary>What the heap held when it was last collected, of what it may have.</summary>
    static (long Held, long Most, double Part) Used() { var m = GC.GetGCMemoryInfo(); return (m.HeapSizeBytes, m.TotalAvailableMemoryBytes, (double)m.HeapSizeBytes / m.TotalAvailableMemoryBytes); }

    /// <summary>Says how large it has become, at most once an hour.</summary>
    void Size(DeskBook book, TimeSpan took)
    {
        var (held, most, part) = Used(); if (took < Long && part < Full || DateTimeOffset.UtcNow - _warned < TimeSpan.FromHours(1)) return;
        _warned = DateTimeOffset.UtcNow;
        log.LogWarning("The admin's book has become large: {Visits} visits in {Ms} ms, and the server's heap holds {Mb} MB, of {Most} MB that it may have", book.Visits.Count, (long)took.TotalMilliseconds, held >> 20, most >> 20);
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
            """).SingleAsync(ct);
    }

    public void Dispose() => _unlooked?.Dispose();
}
