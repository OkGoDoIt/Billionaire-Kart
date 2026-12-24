using System.Diagnostics;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Two people who may be one, and what speaks for it (Analytics/Likeness.cs).</summary>
public sealed record Twin(Person A, Person B, Likeness Like)
{
    public Person Other(Person p) => p == A ? B : A;
    /// <summary>"Both look like the same iPhone on iOS 26.2, with the same internet provider in Seattle. Nobody else plays from there."</summary>
    public string Why => Whole(Like);
    /// <summary>What speaks for it, in sentences. Whatever they have the same of goes with the first one.</summary>
    public static string Whole(Likeness like)
    {
        const string same = "The same "; var both = like.Reasons.Where(r => r.StartsWith(same, StringComparison.Ordinal)).Select(r => "the" + r[3..]).ToList(); var rest = like.Reasons.Where(r => !r.StartsWith(same, StringComparison.Ordinal)).ToList();
        static string Said(string r) => r.Split(' ')[0] switch
        {
            "Left" => "One l" + r[1..].Replace(" and opened ", ", and the other opened ", StringComparison.Ordinal), "Last" or "Never" => "They were " + char.ToLowerInvariant(r[0]) + r[1..],
            "Both" when r.StartsWith("Both on ", StringComparison.Ordinal) || r.StartsWith("Both in ", StringComparison.Ordinal) => "Both are" + r[4..], _ => r,
        };
        return string.Join(' ', rest.Select((r, i) => (Said(r) + (i == 0 && both.Count > 0 ? ", with " + Say.List(both) : "")).TrimEnd('.') + "."));   // a company's name can end with one
    }
}

/// <summary>Who may be one person, the likeliest first. Everybody is compared with everybody who has the same screen, which takes a while with thousands of people. So it is
/// done beside the pages, again after a rest, and a page never waits for more than a moment: it only suggests, and what it says is held against the book each time.</summary>
public sealed class Twins(IServiceScopeFactory scopes, ILogger<Twins> log)
{
    internal TimeSpan AMoment { get; init; } = TimeSpan.FromMilliseconds(400);
    readonly Lock _gate = new();
    IReadOnlyList<Likeness> _found = []; DateTimeOffset _next; Task? _looking; int _asked;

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
            if (found != null && !found.Select(Pair).SequenceEqual(_found.Select(Pair))) { _found = found; Changes++; }
            _next = DateTimeOffset.UtcNow + TimeSpan.FromSeconds(10) + 30 * watch.Elapsed;
        }
        static (Guid, Guid, int) Pair(Likeness l) => (l.A, l.B, l.Score);
    }

    /// <summary>So few that it never becomes a chore: with some answered, the next ones follow. A mere "Possibly" is only said on the person's own page.</summary>
    const int Most = 20, Likely = 6;
    /// <summary>What To do asks: only what is likely, and one question about somebody at a time, as its answer can settle the others.</summary>
    static (IReadOnlyList<Twin> Now, int Later) ToAsk(IReadOnlyList<Twin> all)
    {
        var asked = new HashSet<Person>();
        List<Twin> one = [.. all.Where(t => t.Like.Score >= Likely && !asked.Contains(t.A) && !asked.Contains(t.B) && asked.Add(t.A) && asked.Add(t.B))];
        return ([.. one.Take(Most)], Math.Max(0, one.Count - Most));
    }

    /// <summary>The owner said who is whom.</summary>
    public void Forget() { lock (_gate) { _asked++; _next = default; } }
    /// <summary>Nobody looks at the admin any more.</summary>
    public void Drop() { lock (_gate) { _asked++; _next = default; _found = []; } }

    /// <summary>All pairs that are still two people, and that the owner has not told apart.</summary>
    public async Task<IReadOnlyList<Twin>> AllAsync(DeskBook book, KartDb db) => await In(book, db, (await FoundAsync(book.Network)).Found);

    /// <summary>Puts into a book what To do asks: into a new one, and into the one that is there when others were found since.</summary>
    public async Task AskAsync(DeskBook book, KartDb db)
    {
        var (found, changes) = await FoundAsync(book.Network); var (ask, later) = ToAsk(await In(book, db, found));
        if (later != book.AlikeLater || !ask.Select(Said).SequenceEqual(book.Alike.Select(Said))) book.Suggest(ask, later);
        book.AlikeAsOf = changes;
        static (Person, Person, string) Said(Twin t) => (t.A, t.B, t.Why);
    }

    async Task<(IReadOnlyList<Likeness> Found, int Changes)> FoundAsync(Network net)
    {
        Task? looking;
        lock (_gate)
        {
            if (_looking is not { IsCompleted: false } && DateTimeOffset.UtcNow >= _next) { int asked = _asked; _looking = Task.Run(() => Look(net, asked)); }
            looking = _looking;
        }
        if (looking is { IsCompleted: false }) await Task.WhenAny(looking, Task.Delay(AMoment));
        lock (_gate) return (_found, Changes);
    }

    static async Task<IReadOnlyList<Twin>> In(DeskBook book, KartDb db, IReadOnlyList<Likeness> found)
    {
        if (found.Count == 0) return [];
        var links = await db.PersonLinks.AsNoTracking().Where(l => !l.Same).Select(l => new { l.A, l.B }).ToListAsync(); var apart = new HashSet<(Person, Person)>();
        foreach (var l in links) if (book.ByAny.GetValueOrDefault(l.A) is { } a && book.ByAny.GetValueOrDefault(l.B) is { } b) { apart.Add((a, b)); apart.Add((b, a)); }
        var all = new List<Twin>();
        foreach (var l in found) if (book.ByAny.GetValueOrDefault(l.A) is { } a && book.ByAny.GetValueOrDefault(l.B) is { } b && a != b && !apart.Contains((a, b))) all.Add(new(a, b, l));
        return [.. all.DistinctBy(t => (t.A, t.B))];
    }
}
