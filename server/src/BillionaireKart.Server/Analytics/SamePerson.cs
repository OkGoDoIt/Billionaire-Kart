using System.Text.Json;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// Which visitors are one person. A visitor is one browser or one app; a person can have several. Only what is certain
/// joins them: the admin says so, they carry the same online player, the same browser (its cookie outlived its storage,
/// or was copied into the game on the Home Screen), or the same iCloud, by a random id the Apple apps keep there
/// (never a Game Center id: Apple forbids relating people by those). Anything that merely looks alike is
/// a suggestion for the admin (Likeness.cs) and joins nothing. The admin's "not the same" always wins.
/// The answer is kept on each visit (person_id), so every figure about people can count it.
///
/// What the admin says of a person holds for all of it, and so for whatever joins them later: left out as testing, and banned.
/// </summary>
public static class SamePerson
{
    sealed class Row
    {
        public bool Out { get; set; } public Guid Visitor { get; set; } public DateTimeOffset First { get; set; } public Guid[] Persons { get; set; } = []; public Guid[] Players { get; set; } = []; public Guid[] Browsers { get; set; } = []; public string[] Accounts { get; set; } = [];
        /// <summary>Left out by a rule, and not by the admin's word: no person of its own, but something that may have carried several people's records.</summary>
        public bool Machine;
    }

    static readonly SemaphoreSlim Gate = new(1, 1);
    static readonly TimeSpan Keep = TimeSpan.FromSeconds(20);
    static DateTimeOffset _at;

    /// <summary>Counts up whenever somebody turned out to be another person than was on record, so that the admin's book is made again (Desk/DeskBooks.cs).</summary>
    public static int Changes => _changes;
    static int _changes;

    /// <summary>The same as <see cref="RefreshAsync"/>, at most every few seconds: for pages that are about to read figures.</summary>
    public static Task CatchUpAsync(KartDb db) => DateTimeOffset.UtcNow - _at < Keep ? Task.CompletedTask : RefreshAsync(db);

    /// <summary>Works it out from everything on record, and writes down what changed.</summary>
    public static Task RefreshAsync(KartDb db) => RefreshAsync(db, default);
    public static async Task RefreshAsync(KartDb db, CancellationToken ct)
    {
        await Gate.WaitAsync(ct);
        try
        {
            var rows = await db.Database.SqlQuery<Row>($"""
                SELECT visitor_id AS "Visitor", bool_and(automated) AS "Out", min(started_at) AS "First", array_agg(DISTINCT person_id) AS "Persons",
                       coalesce(array_agg(DISTINCT player_id) FILTER (WHERE player_id IS NOT NULL), array[]::uuid[]) AS "Players", coalesce(array_agg(DISTINCT browser_id) FILTER (WHERE browser_id IS NOT NULL), array[]::uuid[]) AS "Browsers",
                       coalesce(array_agg(DISTINCT context->'hw'->>'account') FILTER (WHERE length(context->'hw'->>'account') BETWEEN 16 AND 64), array[]::text[]) AS "Accounts"
                FROM analytics_visits GROUP BY 1
                """).ToListAsync(ct);
            var links = await db.PersonLinks.AsNoTracking().OrderBy(l => l.At).ThenBy(l => l.Id).ToListAsync(ct);
            var word = links.Where(l => l.B == Testing.Word).GroupBy(l => l.A).ToDictionary(g => g.Key, g => g.Last());
            // the owner is one person, however many browsers they and their agents test in (Desk/You.cs)
            HashSet<Guid> mine = [.. links.Where(l => l.B == Desk.You.Visitor && l.Same).Select(l => l.A)], browsers = [.. links.Where(l => l.B == Desk.You.Browser && l.Same).Select(l => l.A)];
            foreach (var r in rows) r.Machine = r.Out && word.GetValueOrDefault(r.Visitor)?.Same != true;
            bool Owner(Row r) => mine.Contains(r.Visitor) || r.Browsers.Any(browsers.Contains);
            var person = Work(rows, links.Where(l => l.B != Testing.Word).ToList(), Owner);

            var wrong = rows.Where(r => r.Persons.Length != 1 || r.Persons[0] != person[r.Visitor]).ToList();
            if (wrong.Count > 0)
            {
                var visitors = wrong.Select(r => r.Visitor).ToArray(); var persons = wrong.Select(r => person[r.Visitor]).ToArray();
                await using var tx = await db.Database.BeginTransactionAsync();
                await db.Database.ExecuteSqlAsync($"UPDATE analytics_visits v SET person_id = n.person FROM unnest({visitors}, {persons}) AS n(visitor, person) WHERE v.visitor_id = n.visitor AND v.person_id <> n.person");
                await tx.CommitAsync(); _changes++;
            }
            if (word.Count > 0) await HandOnWord(db, rows, person, word);
            await HandOnBans(db, rows, person, rows.Where(Owner).Select(r => person[r.Visitor]).ToHashSet());
            // Late arrivals and toggling testing can change the first real visit even
            // when an identity stayed the same. One ordered pass also settles timestamp ties.
            await db.Database.ExecuteSqlAsync($"""
                WITH ordered AS (
                    SELECT id, analytics_back(context) OR row_number() OVER (PARTITION BY person_id ORDER BY started_at, id) > 1 AS known
                    FROM analytics_visits WHERE opened AND NOT automated)
                UPDATE analytics_visits v SET back = o.known FROM ordered o WHERE v.id = o.id AND v.back <> o.known
                """, ct);
            _at = DateTimeOffset.UtcNow;
        }
        finally { Gate.Release(); }
    }

    /// <summary>"Leave out as testing" and "Count them" were said of a person: the latest holds for every device of theirs, those from after it included.</summary>
    static async Task HandOnWord(KartDb db, List<Row> rows, Dictionary<Guid, Guid> person, Dictionary<Guid, PersonLink> word)
    {
        foreach (var them in rows.GroupBy(r => person[r.Visitor]))
        {
            if (them.Select(r => word.GetValueOrDefault(r.Visitor)).OfType<PersonLink>().MaxBy(l => (l.At, l.Id)) is not { } last) continue;
            var others = them.Where(r => word.GetValueOrDefault(r.Visitor)?.Same == true ? !last.Same || !r.Out : last.Same).Select(r => r.Visitor).ToArray();
            if (others.Length > 0) await Say(db, others, last.Same, last.At);
        }
    }

    /// <summary>Someone who was banned and comes back on a new online record is banned on that one too. Only a record made since, and only
    /// where nobody else is touched: a record that two people have used (the admin said they are two) bans neither of them any further. Nor does it reach the owner, who is
    /// in the admin and bans nobody by saying "This is me".</summary>
    static async Task HandOnBans(KartDb db, List<Row> rows, Dictionary<Guid, Guid> person, HashSet<Guid> owner)
    {
        var banned = await db.Players.Where(p => p.BannedAt != null).ToDictionaryAsync(p => p.Id, p => p.BannedAt!.Value);
        if (banned.Count == 0) return;
        var users = rows.Where(r => !r.Machine).SelectMany(r => r.Players.Select(p => (Player: p, Person: person[r.Visitor]))).Distinct().ToList();
        var shared = users.GroupBy(u => u.Player).Where(g => g.Count() > 1).Select(g => g.Key).ToHashSet();
        foreach (var them in users.Where(u => !shared.Contains(u.Player) && !owner.Contains(u.Person)).GroupBy(u => u.Person, u => u.Player))
        {
            if (!them.Any(banned.ContainsKey) || them.All(banned.ContainsKey)) continue;
            var (since, all, now) = (them.Where(banned.ContainsKey).Min(p => banned[p]), them.ToArray(), DateTimeOffset.UtcNow);
            await db.Players.Where(p => all.Contains(p.Id) && p.BannedAt == null && p.CreatedAt > since).ExecuteUpdateAsync(u => u.SetProperty(p => p.BannedAt, now));
        }
    }

    /// <summary>Keeps the admin's word on these visitors, and marks their visits by it. Counted again, a visit that says itself that nobody was playing stays out.</summary>
    static async Task Say(KartDb db, Guid[] visitors, bool testing, DateTimeOffset at)
    {
        await using var tx = await db.Database.BeginTransactionAsync();
        await db.PersonLinks.Where(l => l.B == Testing.Word && visitors.Contains(l.A)).ExecuteDeleteAsync();
        db.PersonLinks.AddRange(visitors.Select(v => new PersonLink { A = v, B = Testing.Word, Same = testing, At = at }));
        await db.SaveChangesAsync();
        if (testing) await db.AnalyticsVisits.Where(v => visitors.Contains(v.VisitorId) && !v.Automated).ExecuteUpdateAsync(u => u.SetProperty(v => v.Automated, true));
        else await Count(db, visitors, (visit, agent, _) => Testing.Surely(visit, agent));
        await tx.CommitAsync();
    }

    /// <summary>Counts the visits of these that were left out, except those <paramref name="stays"/> says to leave.</summary>
    static async Task Count(KartDb db, Guid[] visitors, Func<JsonElement, string, string?, bool> stays)
    {
        var left = await db.AnalyticsVisits.Where(v => visitors.Contains(v.VisitorId) && v.Automated).Select(v => new { v.Id, v.Context, v.UserAgent, v.Provider }).ToListAsync();
        var count = left.Where(v => { using var said = JsonDocument.Parse(v.Context); return !stays(said.RootElement, v.UserAgent ?? "", v.Provider); }).Select(v => v.Id).ToArray();
        await db.AnalyticsVisits.Where(v => count.Contains(v.Id)).ExecuteUpdateAsync(u => u.SetProperty(v => v.Automated, false));
    }

    /// <summary>The admin says this person is our own testing, or takes that back.</summary>
    public static async Task LeaveOutAsync(KartDb db, Guid visitor, bool testing)
    {
        await RefreshAsync(db);
        var all = (await PeopleOf(db, [visitor])).SelectMany(p => p).ToArray();
        if (all.Length == 0) return;
        await Say(db, all, testing, DateTimeOffset.UtcNow);
        await RefreshAsync(db);
    }

    static Dictionary<Guid, Guid> Work(List<Row> rows, List<PersonLink> links, Func<Row, bool> owner)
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
        if (rows.Where(r => !r.Machine && owner(r)).OrderBy(r => r.First).ThenBy(r => r.Visitor).ToList() is { Count: > 1 } own) foreach (var r in own.Skip(1)) Join(own[0].Visitor, r.Visitor);
        void JoinAll<T>(Func<Row, T[]> what) where T : notnull
        {
            // A test install must not connect two real visitors through its player and browser.
            // Keep test-only groups together for the admin’s review and undo. Somebody the admin left out is no
            // such install: their new devices have to find them.
            foreach (var same in rows.SelectMany(r => what(r).Select(k => (k, r))).GroupBy(x => (x.r.Machine, x.k), x => x.r))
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

    /// <summary>The admin says this visitor is somebody else than the rest of the person it was taken for.</summary>
    public static async Task SeparateAsync(KartDb db, Guid visitor)
    {
        await RefreshAsync(db);
        var rest = (await PeopleOf(db, [visitor])).SelectMany(p => p).Where(v => v != visitor).ToList();
        if (rest.Count > 0) await PartAsync(db, [visitor], rest);
    }

    /// <summary>One person becomes two. The rest stay together, and keep the name and whatever else was said of the person. Those that leave are one person as well.</summary>
    /// <param name="since">For somebody taken for the owner: since when. See <see cref="NameBook.StayAsync"/>.</param>
    public static async Task PartAsync(KartDb db, IReadOnlyList<Guid> leave, IReadOnlyList<Guid> rest, DateTimeOffset? since = null)
    {
        var now = DateTimeOffset.UtcNow;
        bool leftOut = await db.PersonLinks.AnyAsync(l => leave.Contains(l.A) && l.B == Testing.Word && l.Same);
        await db.PersonLinks.Where(l => l.Same && leave.Contains(l.A) != leave.Contains(l.B)).ExecuteDeleteAsync();
        // either may only have hung together through the other
        foreach (var them in new[] { leave, rest }) db.PersonLinks.AddRange(them.Skip(1).Select(v => new PersonLink { A = them[0], B = v, Same = true, At = now }));
        db.PersonLinks.AddRange(leave.SelectMany(v => rest.Select(o => new PersonLink { A = v, B = o, Same = false, At = now })));
        await db.SaveChangesAsync();
        if (rest.Count > 0) await NameBook.StayAsync(db, leave, rest, since);
        if (leftOut)
        {
            // the rules decide again, and as ever one visit of testing is enough for all of them
            await Count(db, [.. leave], Testing.Is);
            if (await db.AnalyticsVisits.AnyAsync(v => leave.Contains(v.VisitorId) && v.Automated)) await db.AnalyticsVisits.Where(v => leave.Contains(v.VisitorId)).ExecuteUpdateAsync(u => u.SetProperty(v => v.Automated, true));
        }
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

/// <summary>All there is of one person, for what the admin does to the whole of it: a ban, or a deletion.</summary>
/// <param name="Person">Null for an online record that no visit has.</param>
/// <param name="Players">Every online record they have used.</param>
/// <param name="Own">Those of them that nobody else has used since.</param>
/// <param name="Tests">Visitors that are nothing but tests, by a rule, and carried one of their own records: kept apart in the figures, but theirs.</param>
public sealed record Whole(Guid? Person, Guid[] Players, Guid[] Own, Guid[] Tests)
{
    public IQueryable<AnalyticsVisit> Visits(KartDb db) => db.AnalyticsVisits.Where(v => v.PersonId == Person || Tests.Contains(v.VisitorId) && (v.PlayerId == null || Own.Contains(v.PlayerId.Value)));

    /// <summary>The person behind a visitor, or behind an online record: whoever used it last. Null when nobody and nothing has this id.</summary>
    public static async Task<Whole?> OfAsync(KartDb db, Guid? visitor, Guid? player = null)
    {
        var person = await PersonAsync(db, visitor, player);
        if (person == null && (player == null || !await db.Players.AnyAsync(p => p.Id == player))) return null;
        var players = await db.Players.Where(p => p.Id == player || db.AnalyticsVisits.Any(v => v.PersonId == person && v.PlayerId == p.Id)).Select(p => p.Id).ToArrayAsync();
        var own = new List<Guid>();
        foreach (var p in players) if (await PersonAsync(db, null, p) == person) own.Add(p);
        var tests = await Marked(db).Where(v => v.PersonId != person && v.PlayerId != null && own.Contains(v.PlayerId.Value) && !db.AnalyticsVisits.Any(w => w.VisitorId == v.VisitorId && !w.Automated)).Select(v => v.VisitorId).Distinct().ToArrayAsync();
        return new(person, players, [.. own], tests);
    }

    /// <summary>Whose it is. A record's last user, and a test install that carried it only when nobody else did.</summary>
    public static Task<Guid?> PersonAsync(KartDb db, Guid? visitor, Guid? player) =>
        db.AnalyticsVisits.Where(v => visitor != null ? v.VisitorId == visitor : player != null && v.PlayerId == player)
            .OrderBy(v => Marked(db).Any(m => m.Id == v.Id)).ThenByDescending(v => v.StartedAt).Select(v => (Guid?)v.PersonId).FirstOrDefaultAsync();

    /// <summary>Visits that a rule marked, and not the admin.</summary>
    static IQueryable<AnalyticsVisit> Marked(KartDb db) => db.AnalyticsVisits.Where(v => v.Automated && !db.PersonLinks.Any(l => l.A == v.VisitorId && l.B == Testing.Word && l.Same));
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
        Give(ctx, secure);
        return null;   // counted from the next report on, which shows that the browser keeps it
    }
    /// <summary>A new id, for a browser that has none yet.</summary>
    public static Guid Give(HttpContext ctx, bool secure)
    {
        var id = Guid.NewGuid();
        ctx.Response.Cookies.Append(Name, id.ToString("N"), new CookieOptions { HttpOnly = true, Secure = secure, SameSite = SameSiteMode.Lax, MaxAge = TimeSpan.FromDays(400), Path = "/", IsEssential = true });
        return id;
    }
    public static Guid? Read(HttpRequest req) => Guid.TryParseExact(req.Cookies[Name], "N", out var id) ? id : null;
    public static void Clear(HttpContext ctx) => ctx.Response.Cookies.Delete(Name, new CookieOptions { Path = "/" });
}
