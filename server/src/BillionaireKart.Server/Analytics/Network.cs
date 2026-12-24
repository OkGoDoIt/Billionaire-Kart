using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>How somebody came to the game through somebody else, surest first.</summary>
public enum Told { Link, Shared, Room, Couch, Maybe }

/// <summary>One person in the network, with every browser and app known to be theirs (SamePerson.cs).</summary>
public sealed class Node
{
    public required Guid Id { get; init; }
    /// <summary>The browser or app they were in last.</summary>
    public Guid Visitor { get; init; }
    public DateTimeOffset First { get; init; }
    public DateTimeOffset Last { get; init; }
    public bool Opened { get; init; }
    public bool New { get; init; }
    public string? Channel { get; init; }

    public Node? By { get; set; }
    public Told How { get; set; }
    public List<Tie> Ties { get; } = [];
    /// <summary>Which group of friends, of three and more, they are in; -1 for none.</summary>
    public int Group { get; set; } = -1;
}

/// <summary>What two people have done together. <see cref="Closeness"/> sums it up from 0 to 100.</summary>
public sealed class Tie
{
    public required Node A { get; init; }
    public required Node B { get; init; }
    /// <summary>Time in the same friends' room.</summary>
    public int Rooms { get; set; }
    public int Days { get; set; }
    public int Races { get; set; }
    public double Minutes { get; set; }
    /// <summary>Races in public rooms, where the game put them together: no sign of knowing each other.</summary>
    public int PublicRaces { get; set; }
    /// <summary>Times one was the other's controller, in front of the same screen.</summary>
    public int Couch { get; set; }
    /// <summary>Links of one that the other opened, and shared results they took on.</summary>
    public int Links { get; set; }
    public int Challenges { get; set; }
    public bool Brought { get; set; }
    public bool Maybe { get; set; }
    public DateTimeOffset First { get; set; } = DateTimeOffset.MaxValue;
    public DateTimeOffset Last { get; set; } = DateTimeOffset.MinValue;

    public bool Together => Rooms > 0 || Couch > 0;
    public bool Real => Together || Brought || Links > 0 || Challenges > 0;
    public Node Other(Node n) => n == A ? B : A;
    public void Saw(DateTimeOffset at) { if (at < First) First = at; if (at > Last) Last = at; }

    /// <summary>"6 days together, 41 races, 3 h 5 min in friends’ rooms".</summary>
    public string Why
    {
        get
        {
            var p = new List<string>();
            if (Days > 0) p.Add(Say.Many(Days, "day") + " together");
            if (Races > 0) p.Add(Say.Races(Races));
            if (Minutes >= 1) p.Add(Say.Minutes(Minutes) + " in friends’ rooms");
            if (Couch > 0) p.Add(Say.Times(Couch) + " on one screen");
            if (Links > 0) p.Add(Say.Many(Links, "link") + " opened");
            if (Challenges > 0) p.Add(Say.Many(Challenges, "result") + " taken on");
            if (PublicRaces > 0) p.Add(Say.Races(PublicRaces) + " in public rooms");
            return p.Count > 0 ? string.Join(", ", p) : Brought ? "one brought the other" : Maybe ? "same city and provider, two days apart at most" : "";
        }
    }

    /// <summary>0 to 100. Days together say the most (friends come back to each other), then races, hours, being in one room
    /// in person, and links; a tie fades by half for every 90 days without anything new.</summary>
    public double Closeness
    {
        get
        {
            double sum = 4.0 * Math.Min(Days, 60) + 0.35 * Races + 1.5 * Minutes / 60 + 6.0 * Couch + (Brought ? 5 : 0) + 2.0 * Links + 1.5 * Challenges + 0.1 * PublicRaces + (Maybe ? 0.8 : 0);
            double fade = Last == DateTimeOffset.MinValue ? 1 : Math.Pow(0.5, Math.Max(0, (DeskClock.Now - Last).TotalDays) / 90);
            return 100 * (1 - Math.Exp(-sum / 22)) * (0.25 + 0.75 * fade);
        }
    }
}

/// <summary>Who told whom about the game, and who plays with whom, worked out from links, rooms, and controllers.</summary>
public sealed class Network
{
    const int MostPeople = 20_000;
    public List<Node> People { get; private set; } = [];
    public Dictionary<Guid, Node> ById { get; } = [];
    readonly Dictionary<Guid, Node> _byVisitor = [];
    public List<Tie> Ties { get; } = [];
    readonly Dictionary<(Guid, Guid), Tie> _ties = [];
    readonly List<(Node Screen, Node Pad, DateTimeOffset At)> _pads = [];
    public DateTimeOffset Made { get; } = DateTimeOffset.UtcNow;

    /// <summary>Visits, their events, and time in rooms, of players and not of tests. A room's stays name only a player, so one of a test is known by when the test was there.</summary>
    internal static IQueryable<T> Ask<T>(KartDb db, string sql) =>
#pragma warning disable EF1002 // callers pass fixed SQL
        db.Database.SqlQueryRaw<T>($"""
            WITH visits AS (SELECT v.* FROM analytics_visits v WHERE NOT v.automated),
                 events AS (SELECT e.* FROM analytics_events e JOIN visits v ON v.id = e.visit_id),
                 stays AS (SELECT s.* FROM room_stays s WHERE s.player_id IN (SELECT player_id FROM visits)
                           AND NOT EXISTS (SELECT 1 FROM analytics_visits test WHERE test.player_id = s.player_id
                               AND test.automated AND s.joined_at BETWEEN test.started_at AND test.last_seen_at))
            SELECT * FROM ({sql}) report
            """);
#pragma warning restore EF1002

    public Node? Of(Guid visitorOrPlayer) => ById.GetValueOrDefault(visitorOrPlayer) ?? _byVisitor.GetValueOrDefault(visitorOrPlayer);
    public Tie? Between(Node a, Node b) => _ties.GetValueOrDefault(Key(a, b));
    static (Guid, Guid) Key(Node a, Node b) => a.Id.CompareTo(b.Id) < 0 ? (a.Id, b.Id) : (b.Id, a.Id);

    Tie TieOf(Node a, Node b)
    {
        var key = Key(a, b);
        if (_ties.TryGetValue(key, out var t)) return t;
        var (x, y) = a.Id.CompareTo(b.Id) < 0 ? (a, b) : (b, a);
        t = new Tie { A = x, B = y };
        _ties[key] = t; Ties.Add(t); a.Ties.Add(t); b.Ties.Add(t);
        return t;
    }

    sealed class PersonRow { public Guid Person { get; set; } public Guid Visitor { get; set; } public Guid[] Visitors { get; set; } = []; public Guid[] Players { get; set; } = []; public DateTimeOffset First { get; set; } public DateTimeOffset Last { get; set; } public bool Opened { get; set; } public bool New { get; set; } public string? Channel { get; set; } }
    sealed class SeenRow { public Guid Visitor { get; set; } public DateTimeOffset At { get; set; } public DateTimeOffset Last { get; set; } public string? Country { get; set; } public string City { get; set; } = ""; public string Provider { get; set; } = ""; public bool First { get; set; } }
    sealed class CameRow { public Guid Visitor { get; set; } public DateTimeOffset At { get; set; } public string? Via { get; set; } public string? Share { get; set; } public string? Room { get; set; } }
    sealed class OwnerRow { public string Key { get; set; } = ""; public Guid Who { get; set; } }
    sealed class StayPair { public Guid A { get; set; } public Guid B { get; set; } public bool Public { get; set; } public Guid Room { get; set; } public double Minutes { get; set; } public int Races { get; set; } public DateTimeOffset First { get; set; } public DateTimeOffset Last { get; set; } }
    sealed class HostRow { public string Code { get; set; } = ""; public Guid PlayerId { get; set; } public DateTimeOffset JoinedAt { get; set; } }
    sealed class PairRow { public Guid A { get; set; } public Guid B { get; set; } public int N { get; set; } public DateTimeOffset First { get; set; } public DateTimeOffset Last { get; set; } }

    public static async Task<Network> Load(KartDb db)
    {
        await SamePerson.RefreshAsync(db);
        var net = new Network();
        foreach (var r in await Ask<PersonRow>(db, $"""
            SELECT v.person_id AS "Person", (array_agg(v.visitor_id ORDER BY v.started_at DESC))[1] AS "Visitor", array_agg(DISTINCT v.visitor_id) AS "Visitors",
                   coalesce(array_agg(DISTINCT v.player_id) FILTER (WHERE v.player_id IS NOT NULL), array[]::uuid[]) AS "Players",
                   min(v.started_at) AS "First", max(v.last_seen_at) AS "Last", bool_or(v.opened) AS "Opened", bool_or(v.opened AND NOT v.back) AS "New",
                   (array_agg(v.channel ORDER BY v.started_at))[1] AS "Channel"
            FROM visits v GROUP BY v.person_id ORDER BY max(v.last_seen_at) DESC LIMIT {MostPeople}
            """).ToListAsync())
        {
            var n = new Node { Id = r.Person, Visitor = r.Visitor, First = r.First, Last = r.Last, Opened = r.Opened, New = r.New, Channel = r.Channel };
            net.People.Add(n); net.ById[n.Id] = n;
            foreach (var v in r.Visitors.Concat(r.Players)) net._byVisitor[v] = n;
        }
        if (net.People.Count == 0) return net;
        await net.Played(db);
        await net.Came(db);
        await net.Guess(db);
        net.Gather();
        return net;
    }

    /// <summary>Time in rooms together, and on one screen.</summary>
    async Task Played(KartDb db)
    {
        var pairs = await Ask<StayPair>(db, $"""
            SELECT a.player_id AS "A", b.player_id AS "B", a.public AS "Public", a.room AS "Room", greatest(a.joined_at, b.joined_at) AS "First", least(a.left_at, b.left_at, now()) AS "Last",
                   (extract(epoch FROM least(a.left_at, b.left_at, now()) - greatest(a.joined_at, b.joined_at)) / 60)::float8 AS "Minutes",
                   (SELECT count(*) FROM (SELECT unnest(a.races) INTERSECT SELECT unnest(b.races)) x)::int AS "Races"
            FROM stays a JOIN stays b ON b.room = a.room AND a.player_id < b.player_id AND a.joined_at < coalesce(b.left_at, now()) AND b.joined_at < coalesce(a.left_at, now())
            """).ToListAsync();
        foreach (var two in pairs.GroupBy(p => (p.A, p.B)))
        {
            if (Of(two.Key.A) is not { } a || Of(two.Key.B) is not { } b || a == b) continue;
            var rooms = two.Where(p => !p.Public).ToList(); int met = two.Where(p => p.Public).Sum(p => p.Races);
            if (rooms.Count == 0 && met == 0) continue;
            var t = TieOf(a, b);
            t.PublicRaces += met; t.Rooms += rooms.Select(p => p.Room).Distinct().Count(); t.Days += rooms.Select(p => OwnerTime.Of(p.First).Date).Distinct().Count();
            t.Minutes += rooms.Sum(p => p.Minutes); t.Races += rooms.Sum(p => p.Races);
            foreach (var p in two) { t.Saw(p.First); t.Saw(p.Last); }
        }
        // a phone that was a controller, and the screen it was one for: the pairing's code, within the same hours
        var couch = await Ask<PairRow>(db, $"""
            SELECT s.visitor_id AS "A", p.visitor_id AS "B", count(DISTINCT s.visit_id)::int AS "N", min(s.at) AS "First", max(s.at) AS "Last"
            FROM events s JOIN events p ON p.name = 'page' AND p.props->>'pad' = s.props->>'pad' AND p.at BETWEEN s.at - interval '10 minutes' AND s.at + interval '6 hours'
            WHERE s.name = 'pad_join' AND s.visitor_id <> p.visitor_id GROUP BY 1, 2
            """).ToListAsync();
        foreach (var p in couch) if (Of(p.A) is { } a && Of(p.B) is { } b && a != b) { var t = TieOf(a, b); t.Couch += p.N; t.Saw(p.First); t.Saw(p.Last); _pads.Add((a, b, p.First)); }
    }

    /// <summary>Whose link each visit came by, and so who brought whom.</summary>
    async Task Came(KartDb db)
    {
        // a code is one person's copy of the address, or one time they sent a link
        var owners = new Dictionary<string, Node>();
        foreach (var o in await Ask<OwnerRow>(db, $"""
            SELECT DISTINCT ON (v.context->>'code') v.context->>'code' AS "Key", v.visitor_id AS "Who" FROM visits v WHERE NOT v.automated AND v.context->>'code' IS NOT NULL
            UNION ALL SELECT e.props->>'code', e.visitor_id FROM events e WHERE e.name IN ('share', 'invite', 'qr') AND e.props->>'code' IS NOT NULL
            """).ToListAsync())
            if (Of(o.Who) is { } who) owners[o.Key] = who;
        var sharers = new Dictionary<string, Node>();
        foreach (var o in await Ask<OwnerRow>(db, $"""
            SELECT s.id AS "Key", s.player_id AS "Who" FROM shares s WHERE s.player_id IN (SELECT player_id FROM visits)
            UNION ALL SELECT e.props->>'id', e.visitor_id FROM events e WHERE e.name = 'share' AND e.props->>'id' IS NOT NULL
            """).ToListAsync())
            if (Of(o.Who) is { } who) sharers.TryAdd(o.Key, who);
        var hosts = (await Ask<HostRow>(db, $"""SELECT code AS "Code", player_id AS "PlayerId", joined_at AS "JoinedAt" FROM stays WHERE host AND NOT public""").ToListAsync()).ToLookup(h => h.Code);

        var came = await Ask<CameRow>(db, $"""
            SELECT v.visitor_id AS "Visitor", v.started_at AS "At", v.context->>'via' AS "Via", v.context->>'share' AS "Share", v.context->>'room' AS "Room" FROM visits v
            WHERE NOT v.automated AND (v.context->>'via' <> '' OR v.context->>'share' <> '' OR v.context->>'room' <> '')
            UNION ALL SELECT e.visitor_id, e.at, e.props->>'code', e.props->>'share', e.props->>'room' FROM events e JOIN visits v ON v.id = e.visit_id WHERE NOT v.automated AND (e.name = 'link_open' OR (e.name = 'room_enter' AND e.props->>'by' = 'join' AND e.props->>'public' = 'false'))
            ORDER BY 2
            """).ToListAsync();
        foreach (var c in came)
        {
            if (Of(c.Visitor) is not { } n) continue;
            var from = c.Via is { Length: > 0 } via && owners.GetValueOrDefault(via) is { } coded ? coded
                : c.Share is { Length: > 0 } share && sharers.GetValueOrDefault(share) is { } sharer ? sharer
                : c.Room is { Length: > 0 } room && hosts[room].Where(h => h.JoinedAt <= c.At.AddMinutes(5) && h.JoinedAt >= c.At.AddDays(-3)).MaxBy(h => h.JoinedAt) is { } h ? Of(h.PlayerId) : null;
            if (from == null || from == n) continue;
            var how = c.Share is { Length: > 0 } ? Told.Shared : c.Room is { Length: > 0 } ? Told.Room : Told.Link;
            var t = TieOf(from, n);
            if (c.Via is { Length: > 0 } || how == Told.Shared) t.Links++;   // being in the room is counted as time together
            t.Saw(c.At);
            // brought: a link on the day they first came, from somebody who was there before them
            if (c.At <= n.First.AddDays(1)) Bring(from, n, how);
        }
        // or they first saw it as a controller, in front of somebody's screen
        foreach (var (screen, pad, at) in _pads) if (at <= pad.First.AddDays(1)) Bring(screen, pad, Told.Couch);

        foreach (var p in await Ask<PairRow>(db, $"""
            SELECT s.player_id AS "A", e.visitor_id AS "B", count(*)::int AS "N", min(e.at) AS "First", max(e.at) AS "Last" FROM events e JOIN shares s ON s.id = e.props->>'challenge'
            WHERE e.name = 'race_start' GROUP BY 1, 2
            """).ToListAsync())
            if (Of(p.A) is { } a && Of(p.B) is { } b && a != b) { var t = TieOf(a, b); t.Challenges += p.N; t.Saw(p.First); t.Saw(p.Last); }
    }

    void Bring(Node from, Node n, Told how)
    {
        if ((!n.New && n.Opened) || n.By != null || from.First >= n.First || Above(from, n)) return;
        n.By = from; n.How = how;
        if (how != Told.Maybe) TieOf(from, n).Brought = true;
    }

    /// <summary>Whether <paramref name="n"/> is above <paramref name="who"/> already: nobody brings the one who brought them.</summary>
    static bool Above(Node who, Node n) { for (var p = who; p != null; p = p.By) if (p == n) return true; return false; }

    /// <summary>People who came with no link, and first played from a city and provider where somebody had played in the two
    /// days before, and hardly anyone else ever has: word of mouth, probably. Where that friend is now, or has played since,
    /// changes nothing. A phone carrier is left out: half a country can share one. Marked as a guess everywhere it shows.</summary>
    async Task Guess(KartDb db)
    {
        var seen = await Ask<SeenRow>(db, """
            WITH p AS (SELECT person_id, visitor_id, started_at, last_seen_at, country, city, provider, row_number() OVER (PARTITION BY person_id ORDER BY started_at, id) = 1 AS first
                       FROM visits WHERE opened AND city IS NOT NULL AND provider IS NOT NULL AND coalesce(connection, '') NOT LIKE 'cellular%'),
                 few AS (SELECT country, city, provider FROM p GROUP BY 1, 2, 3 HAVING count(DISTINCT person_id) BETWEEN 2 AND 4)
            SELECT p.visitor_id AS "Visitor", p.started_at AS "At", p.last_seen_at AS "Last", p.country AS "Country", p.city AS "City", p.provider AS "Provider", p.first AS "First"
            FROM p JOIN few ON few.city = p.city AND few.provider = p.provider AND few.country IS NOT DISTINCT FROM p.country
            """).ToListAsync();
        var there = seen.Where(s => Of(s.Visitor) != null).ToLookup(s => (s.Country, s.City, s.Provider));
        foreach (var came in seen.Where(s => s.First).Select(s => (Who: Of(s.Visitor), Where: (s.Country, s.City, s.Provider))).OrderBy(x => x.Who?.First))
        {
            if (came.Who is not { } n || (!n.New && n.Opened) || n.By != null || n.Channel is not (null or "direct" or "app")) continue;
            var from = there[came.Where].Where(s => s.At < n.First && n.First - s.Last <= TimeSpan.FromDays(2)).OrderByDescending(s => s.Last).Select(s => Of(s.Visitor)!).FirstOrDefault(p => p != n && p.First < n.First && !Above(p, n));
            if (from == null) continue;
            Bring(from, n, Told.Maybe);
            var t = TieOf(from, n); t.Maybe = true; t.Saw(n.First);
        }
    }

    /// <summary>Which of <paramref name="n"/> belong together, by the Louvain method: people move to the group they have more to do
    /// with than chance would give, then whole groups do, until nothing gains. One tie between two groups does not make them one.</summary>
    static int[] Parts(int n, List<(int A, int B, double W)> edges)
    {
        var of = Enumerable.Range(0, n).ToArray();
        while (true)
        {
            var near = Enumerable.Range(0, n).Select(_ => new Dictionary<int, double>()).ToArray(); var degree = new double[n]; double twice = 0;
            foreach (var (a, b, w) in edges)
            {
                degree[a] += w; degree[b] += w; twice += 2 * w;
                if (a != b) { near[a][b] = near[a].GetValueOrDefault(b) + w; near[b][a] = near[b].GetValueOrDefault(a) + w; }
            }
            var group = Enumerable.Range(0, n).ToArray(); var sum = (double[])degree.Clone(); bool any = false, moved = true;
            for (int round = 0; round < 50 && moved; round++)
            {
                moved = false;
                for (int i = 0; i < n; i++)
                {
                    var to = new Dictionary<int, double>(); foreach (var (j, w) in near[i]) to[group[j]] = to.GetValueOrDefault(group[j]) + w;
                    sum[group[i]] -= degree[i];
                    int best = group[i]; double gain = to.GetValueOrDefault(best) - sum[best] * degree[i] / twice;
                    foreach (var (g, w) in to) { double x = w - sum[g] * degree[i] / twice; if (x > gain + 1e-9) (best, gain) = (g, x); }
                    if (best != group[i]) { group[i] = best; moved = any = true; }
                    sum[best] += degree[i];
                }
            }
            if (!any) return of;
            var id = new Dictionary<int, int>(); foreach (int g in group) id.TryAdd(g, id.Count);
            for (int i = 0; i < of.Length; i++) of[i] = id[group[of[i]]];
            edges = edges.GroupBy(e => (id[group[e.A]], id[group[e.B]])).Select(g => (g.Key.Item1, g.Key.Item2, g.Sum(e => e.W))).ToList(); n = id.Count;
        }
    }

    /// <summary>Puts everyone with a tie in a group.</summary>
    void Gather()
    {
        static double Weight(Tie t) => t.Together ? t.Closeness + 5 : t.Brought ? 6 : t.Links + t.Challenges > 0 ? 3 : 0;
        var tied = People.Where(p => p.Ties.Any(t => Weight(t) > 0)).OrderBy(p => p.First).ThenBy(p => p.Id).ToList(); var at = tied.Select((p, i) => (p, i)).ToDictionary(x => x.p, x => x.i);
        var part = Parts(tied.Count, Ties.Where(t => Weight(t) > 0).Select(t => (at[t.A], at[t.B], Weight(t))).ToList());
        int id = 0; foreach (var g in tied.GroupBy(p => part[at[p]]).Where(g => g.Count() >= 3)) { foreach (var p in g) p.Group = id; id++; }
    }

    /// <summary>The closest chain of people between two, both included; null when nothing connects them.</summary>
    public List<Node>? Path(Node a, Node b)
    {
        var from = new Dictionary<Node, Node?> { [a] = null };
        var queue = new Queue<Node>([a]);
        while (queue.TryDequeue(out var v) && v != b)
            foreach (var t in v.Ties.Where(t => t.Real).OrderByDescending(t => t.Closeness)) if (from.TryAdd(t.Other(v), v)) queue.Enqueue(t.Other(v));
        if (!from.ContainsKey(b)) return null;
        var path = new List<Node>();
        for (Node? n = b; n != null; n = from[n]) path.Add(n);
        path.Reverse();
        return path;
    }

}

/// <summary>The network as of a minute ago at most: working it out reads everyone, and several pages ask for it.</summary>
public sealed class Networks(IServiceScopeFactory scopes)
{
    static readonly TimeSpan Keep = TimeSpan.FromMinutes(1);
    readonly SemaphoreSlim _gate = new(1, 1);
    Network? _last;

    public async Task<Network> GetAsync()
    {
        if (_last is { } n && DateTimeOffset.UtcNow - n.Made < Keep) return n;
        await _gate.WaitAsync();
        try
        {
            if (_last is { } made && DateTimeOffset.UtcNow - made.Made < Keep) return made;
            using var scope = scopes.CreateScope();
            return _last = await Network.Load(scope.ServiceProvider.GetRequiredService<KartDb>());
        }
        finally { _gate.Release(); }
    }

    /// <summary>Worked out afresh next time: someone deleted their data.</summary>
    public void Forget() => _last = null;
}
