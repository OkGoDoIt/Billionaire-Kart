using System.Diagnostics;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Two people who may be one, and what speaks for it (Analytics/Likeness.cs).</summary>
public sealed record Twin(Person A, Person B, Likeness Like)
{
    public Person Other(Person p) => p == A ? B : A;
    /// <summary>"One left Safari, and the other opened Chrome 4 minutes later. Both look like the same iPhone, on iOS 26.2."</summary>
    public string Why => Whole(Like);
    public static string Whole(Likeness like) => string.Join(' ', like.Reasons.Select(r => r.TrimEnd('.') + "."));   // a company's name can end with one
}

/// <summary>Who may be one person, the likeliest first. Everybody is compared with everybody who has the same screen, which takes a while with thousands of people. So it is
/// done beside the pages, again after a rest, and a page never waits for more than a moment: it only suggests, and what it says is held against the book each time.</summary>
public sealed class Twins(IServiceScopeFactory scopes, ILogger<Twins> log)
{
    internal TimeSpan AMoment { get; init; } = TimeSpan.FromMilliseconds(150);
    readonly Lock _gate = new();
    IReadOnlyList<Likeness> _found = []; DateTimeOffset _next; Task? _looking; int _asked; bool _looked;

    /// <summary>Counts up when others are found than before, so that the book gets them (<see cref="DeskBooks"/>).</summary>
    public int Changes { get; private set; }

    async Task Look(Network net, int asked)
    {
        var watch = Stopwatch.StartNew(); IReadOnlyList<Likeness>? found = null;
        try
        {
            using var scope = scopes.CreateScope();
            found = await Likeness.Best(scope.ServiceProvider.GetRequiredService<KartDb>(), net, 500);
        }
        catch (Exception e) { log.LogWarning(e, "Could not look for people who may be one"); }
        lock (_gate)
        {
            if (asked != _asked) return;   // the owner said something meanwhile, or nobody looks any more
            if (found != null && !found.Select(Pair).SequenceEqual(_found.Select(Pair)) || !_looked) { _found = found ?? _found; _looked = true; Changes++; }
            _next = DateTimeOffset.UtcNow + TimeSpan.FromSeconds(10) + 30 * watch.Elapsed;
        }
        static (Guid, Guid, int) Pair(Likeness l) => (l.A, l.B, l.Score);
    }

    /// <summary>So few that it never becomes a chore: with some answered, the next ones follow.</summary>
    const int Most = 10;
    /// <summary>Whoever was not here for this many days is not asked about any more.</summary>
    const int Gone = 30;
    /// <summary>What To do asks: only what is all but certain, and one question about somebody at a time, as its answer can settle the others. Anything weaker is said on the person's own page.</summary>
    static (IReadOnlyList<Twin> Now, int Later) ToAsk(IReadOnlyList<Twin> all)
    {
        var asked = new HashSet<Person>(); var since = DeskClock.Now.AddDays(-Gone);
        List<Twin> one = [.. all.Where(t => t.Like.Strong && (t.A.Last > since || t.B.Last > since) && !asked.Contains(t.A) && !asked.Contains(t.B) && asked.Add(t.A) && asked.Add(t.B))];
        return ([.. one.Take(Most)], Math.Max(0, one.Count - Most));
    }

    /// <summary>The owner said who is whom.</summary>
    public void Forget() { lock (_gate) { _asked++; _next = default; } }
    /// <summary>Nobody looks at the admin any more.</summary>
    public void Drop() { lock (_gate) { _asked++; _next = default; _found = []; _looked = false; } }

    /// <summary>All pairs that are still two people, and that the owner has not told apart.</summary>
    public async Task<IReadOnlyList<Twin>> AllAsync(DeskBook book, KartDb db) => await In(book, db, (await FoundAsync(book.Network)).Found);

    /// <summary>Puts into a book what To do asks: into a new one, and into the one that is there when others were found since.</summary>
    /// <param name="wait">For how long at most, where that is not a moment: To do waits until it knows what to ask.</param>
    public async Task AskAsync(DeskBook book, KartDb db, TimeSpan? wait = null)
    {
        var (found, changes, known) = await FoundAsync(book.Network, wait); var (ask, later) = ToAsk(await Open(book, db, await In(book, db, found)));
        if (later != book.AlikeLater || !ask.Select(Said).SequenceEqual(book.Alike.Select(Said)) || known != book.AlikeKnown) book.Suggest(ask, later, known);
        book.AlikeAsOf = changes;
        static (Person, Person, string) Said(Twin t) => (t.A, t.B, t.Why);
    }

    async Task<(IReadOnlyList<Likeness> Found, int Changes, bool Known)> FoundAsync(Network net, TimeSpan? wait = null)
    {
        Task? looking;
        lock (_gate)
        {
            if (_looking is not { IsCompleted: false } && DateTimeOffset.UtcNow >= _next) { int asked = _asked; _looking = Task.Run(() => Look(net, asked)); }
            looking = _looking;
        }
        if (looking is { IsCompleted: false }) await Task.WhenAny(looking, Task.Delay(wait ?? AMoment));
        lock (_gate) return (_found, Changes, _looked);
    }

    /// <summary>Without those of whom the owner said "I don't know".</summary>
    static async Task<IReadOnlyList<Twin>> Open(DeskBook book, KartDb db, IReadOnlyList<Twin> all)
    {
        if (all.Count == 0) return all; var unsure = Pairs(book, (await db.UnsurePairs.AsNoTracking().ToListAsync()).Select(l => (l.A, l.B)));
        return [.. all.Where(t => !unsure.Contains((t.A, t.B)))];
    }
    /// <summary>Who they are by now, both ways round.</summary>
    static HashSet<(Person, Person)> Pairs(DeskBook book, IEnumerable<(Guid A, Guid B)> links)
    {
        var all = new HashSet<(Person, Person)>();
        foreach (var l in links) if (book.ByAny.GetValueOrDefault(l.A) is { } a && book.ByAny.GetValueOrDefault(l.B) is { } b) { all.Add((a, b)); all.Add((b, a)); }
        return all;
    }

    static async Task<IReadOnlyList<Twin>> In(DeskBook book, KartDb db, IReadOnlyList<Likeness> found)
    {
        if (found.Count == 0) return [];
        var apart = Pairs(book, (await db.PersonLinks.AsNoTracking().Where(l => !l.Same).ToListAsync()).Select(l => (l.A, l.B)));
        var all = new List<Twin>();
        foreach (var l in found) if (book.ByAny.GetValueOrDefault(l.A) is { } a && book.ByAny.GetValueOrDefault(l.B) is { } b && a != b && !apart.Contains((a, b))) all.Add(new(a, b, l));
        return [.. all.DistinctBy(t => (t.A, t.B))];
    }
}
