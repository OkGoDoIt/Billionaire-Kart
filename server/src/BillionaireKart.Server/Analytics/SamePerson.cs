using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>Why two visitors are taken for one person, surest first.</summary>
public enum SameBy { Admin, Player, Browser, Account }

/// <summary>
/// Which visitors are one person. A visitor is one browser or one app; a person can have several. Only what is certain
/// joins them: the admin says so, they carry the same online player, the same browser (its cookie outlived its storage,
/// or was copied into the game on the Home Screen), or the same iCloud, by a random id the Apple apps keep there
/// (never a Game Center id: Apple forbids relating people by those). Anything that merely looks alike is
/// a suggestion for the admin (Likeness.cs) and joins nothing. The admin's "not the same" always wins.
/// The answer is kept on each visit (person_id), so every figure about people can count it.
/// </summary>
public static class SamePerson
{
    sealed class Row { public bool Testing { get; set; } public Guid Visitor { get; set; } public DateTimeOffset First { get; set; } public Guid[] Persons { get; set; } = []; public Guid[] Players { get; set; } = []; public Guid[] Browsers { get; set; } = []; public string[] Accounts { get; set; } = []; }

    static readonly SemaphoreSlim Gate = new(1, 1);
    static readonly TimeSpan Keep = TimeSpan.FromSeconds(20);
    static DateTimeOffset _at;

    /// <summary>The same as <see cref="RefreshAsync"/>, at most every few seconds: for pages that are about to read figures.</summary>
    public static Task CatchUpAsync(KartDb db) => DateTimeOffset.UtcNow - _at < Keep ? Task.CompletedTask : RefreshAsync(db);

    /// <summary>Works it out from everything on record, and writes down what changed.</summary>
    public static async Task RefreshAsync(KartDb db)
    {
        await Gate.WaitAsync();
        try
        {
            var rows = await db.Database.SqlQuery<Row>($"""
                SELECT visitor_id AS "Visitor", bool_and(automated) AS "Testing", min(started_at) AS "First", array_agg(DISTINCT person_id) AS "Persons",
                       coalesce(array_agg(DISTINCT player_id) FILTER (WHERE player_id IS NOT NULL), array[]::uuid[]) AS "Players", coalesce(array_agg(DISTINCT browser_id) FILTER (WHERE browser_id IS NOT NULL), array[]::uuid[]) AS "Browsers",
                       coalesce(array_agg(DISTINCT context->'hw'->>'account') FILTER (WHERE length(context->'hw'->>'account') BETWEEN 16 AND 64), array[]::text[]) AS "Accounts"
                FROM analytics_visits GROUP BY 1
                """).ToListAsync();
            var links = await db.PersonLinks.AsNoTracking().OrderBy(l => l.At).ThenBy(l => l.Id).ToListAsync();
            var person = Work(rows, links);

            var wrong = rows.Where(r => r.Persons.Length != 1 || r.Persons[0] != person[r.Visitor]).ToList();
            if (wrong.Count > 0)
            {
                var visitors = wrong.Select(r => r.Visitor).ToArray(); var persons = wrong.Select(r => person[r.Visitor]).ToArray();
                await using var tx = await db.Database.BeginTransactionAsync();
                await db.Database.ExecuteSqlAsync($"UPDATE analytics_visits v SET person_id = n.person FROM unnest({visitors}, {persons}) AS n(visitor, person) WHERE v.visitor_id = n.visitor AND v.person_id <> n.person");
                await tx.CommitAsync();
            }
            // Late arrivals and toggling testing can change the first real visit even
            // when an identity stayed the same. One ordered pass also settles timestamp ties.
            await db.Database.ExecuteSqlAsync($"""
                WITH ordered AS (
                    SELECT id, analytics_back(context) OR row_number() OVER (PARTITION BY person_id ORDER BY started_at, id) > 1 AS known
                    FROM analytics_visits WHERE opened AND NOT automated)
                UPDATE analytics_visits v SET back = o.known FROM ordered o WHERE v.id = o.id AND v.back <> o.known
                """);
            _at = DateTimeOffset.UtcNow;
        }
        finally { Gate.Release(); }
    }

    static Dictionary<Guid, Guid> Work(List<Row> rows, List<PersonLink> links)
    {
        var root = rows.ToDictionary(r => r.Visitor, r => r.Visitor); var members = rows.ToDictionary(r => r.Visitor, r => new List<Guid> { r.Visitor });
        Guid Find(Guid v) { while (root[v] != v) v = root[v] = root[root[v]]; return v; }
        var apart = links.Where(l => !l.Same && root.ContainsKey(l.A) && root.ContainsKey(l.B)).ToList();
        void Join(Guid a, Guid b)
        {
            (a, b) = (Find(a), Find(b));
            if (a == b || apart.Any(l => Find(l.A) is var x && Find(l.B) is var y && (x == a && y == b || x == b && y == a))) return;
            if (members[a].Count < members[b].Count) (a, b) = (b, a);
            root[b] = a; members[a].AddRange(members[b]); members.Remove(b);
        }
        // surest first: a "not the same" between two people stops whatever would have joined them later on
        foreach (var l in links.Where(l => l.Same && root.ContainsKey(l.A) && root.ContainsKey(l.B))) Join(l.A, l.B);
        void JoinAll<T>(Func<Row, T[]> what) where T : notnull
        {
            // A test install must not connect two real visitors through its player and browser.
            // Keep test-only groups together for the admin’s review and undo.
            foreach (var same in rows.SelectMany(r => what(r).Select(k => (k, r))).GroupBy(x => (x.r.Testing, x.k), x => x.r))
                if (same.OrderBy(r => r.First).ThenBy(r => r.Visitor).ToList() is { Count: > 1 } them) foreach (var r in them.Skip(1)) Join(them[0].Visitor, r.Visitor);
        }
        JoinAll(r => r.Players); JoinAll(r => r.Browsers); JoinAll(r => r.Accounts);
        // a person goes by the visitor they first came as, so the id stays while others are added
        var first = rows.ToDictionary(r => r.Visitor, r => r.First);
        var result = new Dictionary<Guid, Guid>();
        foreach (var them in members.Values) { var id = them.OrderBy(v => first[v]).ThenBy(v => v).First(); foreach (var v in them) result[v] = id; }
        return result;
    }

    /// <summary>Every visitor of the person each of these belongs to.</summary>
    public static async Task<List<List<Guid>>> PeopleOf(KartDb db, IReadOnlyCollection<Guid> visitors) =>
        (await db.AnalyticsVisits.Where(v => db.AnalyticsVisits.Any(w => visitors.Contains(w.VisitorId) && w.PersonId == v.PersonId)).Select(v => new { v.PersonId, v.VisitorId }).Distinct().ToListAsync())
            .GroupBy(x => x.PersonId, x => x.VisitorId).Select(g => g.ToList()).ToList();

    /// <summary>The admin says these are all one person. Takes back any "not the same" between them.</summary>
    public static async Task CombineAsync(KartDb db, IReadOnlyCollection<Guid> visitors)
    {
        await RefreshAsync(db);
        var people = await PeopleOf(db, visitors);
        if (people.Count < 2) return;
        var all = people.SelectMany(p => p).ToList();
        await db.PersonLinks.Where(l => !l.Same && all.Contains(l.A) && all.Contains(l.B)).ExecuteDeleteAsync();
        foreach (var other in people.Skip(1)) db.PersonLinks.Add(new PersonLink { A = people[0][0], B = other[0], Same = true, At = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
        await RefreshAsync(db);
    }

    /// <summary>The admin says this visitor is somebody else than the rest of the person it was taken for. The rest stay together.</summary>
    public static async Task SeparateAsync(KartDb db, Guid visitor)
    {
        await RefreshAsync(db);
        var rest = (await PeopleOf(db, [visitor])).SelectMany(p => p).Where(v => v != visitor).ToList();
        if (rest.Count == 0) return;
        var now = DateTimeOffset.UtcNow;
        await db.PersonLinks.Where(l => l.Same && (l.A == visitor || l.B == visitor)).ExecuteDeleteAsync();
        for (int i = 1; i < rest.Count; i++) db.PersonLinks.Add(new PersonLink { A = rest[0], B = rest[i], Same = true, At = now });   // they may only have hung together through the one that leaves
        foreach (var other in rest) db.PersonLinks.Add(new PersonLink { A = visitor, B = other, Same = false, At = now });
        await db.SaveChangesAsync();
        await RefreshAsync(db);
    }

    /// <summary>The admin says these two are different people: they are not suggested again, and nothing joins them by itself.</summary>
    public static async Task ApartAsync(KartDb db, Guid a, Guid b)
    {
        if (a == b || await db.PersonLinks.AnyAsync(l => !l.Same && (l.A == a && l.B == b || l.A == b && l.B == a))) return;
        db.PersonLinks.Add(new PersonLink { A = a, B = b, Same = false, At = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
        await RefreshAsync(db);
    }
}

/// <summary>
/// The cookie that tells the server it is the same browser again. It says nothing and opens nothing: it is a random id.
/// The page cannot read it, so it outlives Safari's clearing of what pages store (after a week without a visit), and since
/// iOS 17.2 the game added to the Home Screen starts with a copy of it. An app has no cookies of the site.
/// </summary>
public static class BrowserCookie
{
    public const string Name = "bk_browser";

    /// <summary>This browser's id, made and sent along when it has none.</summary>
    public static Guid? Of(HttpContext ctx, bool secure)
    {
        if (Web.OriginPolicy.IsApp(ctx.Request.Headers.Origin)) return null;
        if (Guid.TryParseExact(ctx.Request.Cookies[Name], "N", out var known)) return known;
        var id = Guid.NewGuid();
        ctx.Response.Cookies.Append(Name, id.ToString("N"), new CookieOptions { HttpOnly = true, Secure = secure, SameSite = SameSiteMode.Lax, MaxAge = TimeSpan.FromDays(400), Path = "/", IsEssential = true });
        return null;   // counted from the next report on, which shows that the browser keeps it
    }
    public static Guid? Read(HttpRequest req) => Guid.TryParseExact(req.Cookies[Name], "N", out var id) ? id : null;
    public static void Clear(HttpContext ctx) => ctx.Response.Cookies.Delete(Name, new CookieOptions { Path = "/" });
}
