using System.Globalization;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;
using BillionaireKart.Server.Pages.Admin;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>How somebody came to the game through somebody else, surest first.</summary>
public enum Told { Link, Shared, Room, Couch, Maybe }

/// <summary>One person in the network, with every browser and app known to be theirs (SamePerson.cs).</summary>
public sealed class Node
{
    public required Guid Id { get; init; }
    public Guid Visitor { get; init; }
    /// <summary>The online player they were last; <see cref="Players"/> has every one, when their devices went online apart from each other.</summary>
    public Player? Player { get; init; }
    public Guid[] Players { get; init; } = [];
    public Guid[] Visitors { get; init; } = [];
    public DateTimeOffset First { get; init; }
    public DateTimeOffset Last { get; init; }
    public int Visits { get; init; }
    public int Days { get; init; }
    public int Races { get; init; }
    public bool Opened { get; init; }
    public bool New { get; init; }
    public string? City { get; init; }
    public string? Country { get; init; }
    /// <summary>What they played on last, in words.</summary>
    public string? Device { get; init; }
    public string? Channel { get; init; }
    public int Sent { get; set; }
    public int SentOpened { get; set; }

    /// <summary>When they last opened a link that came from somebody.</summary>
    public DateTimeOffset? Followed { get; set; }

    public Node? By { get; set; }
    public Told How { get; set; }
    public List<Node> Brought { get; } = [];
    public List<Tie> Ties { get; } = [];
    /// <summary>Everyone who came through them: the people they brought, the people those brought, and so on.</summary>
    public int Reach { get; set; }
    public int Depth { get; set; }
    public int Group { get; set; } = -1;
    /// <summary>How often the shortest way between two others leads through them, 0 to 1 of the most in the network.</summary>
    public double Bridge { get; set; }

    public bool Stayed => Days > 1;
    public Shown Shown { get; init; }
    public string Name => Shown.Text;
    /// <summary>Minutes in the game in each of the last twelve weeks, this week last.</summary>
    public double[] Weeks { get; } = new double[Network.WeeksShown];
    public string Url => Who.Link(Visitor);
    public int Friends => Ties.Count(t => t.Together);
    /// <summary>One figure for how much they spread the game, for ordering people: who came directly and stayed counts most,
    /// then who came through those, then friends played with and links that were opened.</summary>
    public double Pull => 5 * Brought.Count(b => b.How != Told.Maybe) + 4 * Brought.Count(b => b.Stayed) + 2 * Math.Max(0, Reach - Brought.Count) + Friends + 0.5 * SentOpened;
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
    /// <summary>Minutes in friends' rooms together in each of the last twelve weeks.</summary>
    public double[] Weeks { get; } = new double[Network.WeeksShown];
    public DateTimeOffset First { get; set; } = DateTimeOffset.MaxValue;
    public DateTimeOffset Last { get; set; } = DateTimeOffset.MinValue;

    public bool Together => Rooms > 0 || Couch > 0;
    public bool Real => Together || Brought || Links > 0 || Challenges > 0;
    public Node Other(Node n) => n == A ? B : A;
    public void Saw(DateTimeOffset at) { if (at < First) First = at; if (at > Last) Last = at; }

    /// <summary>0 to 100. Days together say the most (friends come back to each other), then races, hours, being in one room
    /// in person, and links; a tie fades by half for every 90 days without anything new.</summary>
    public double Closeness
    {
        get
        {
            double sum = Parts.Sum(p => p.Points);
            double fade = Last == DateTimeOffset.MinValue ? 1 : Math.Pow(0.5, Math.Max(0, (DateTimeOffset.UtcNow - Last).TotalDays) / 90);
            return 100 * (1 - Math.Exp(-sum / 22)) * (0.25 + 0.75 * fade);
        }
    }
    /// <summary>What adds up to it: each thing they did, how much of it, and what it counts for.</summary>
    public List<(string What, string HowMuch, double Points)> Parts => new List<(string, string, double)>
    {
        ("Days together", Fmt.Count(Days), 4.0 * Math.Min(Days, 60)), ("Races in friends’ rooms", Fmt.Count(Races), 0.35 * Races), ("Time in friends’ rooms", Fmt.Duration(Minutes * 60), 1.5 * Minutes / 60),
        ("Times on one screen", Fmt.Count(Couch), 6.0 * Couch), ("One brought the other", "Yes", Brought ? 5 : 0), ("Links opened", Fmt.Count(Links), 2.0 * Links), ("Shared results taken on", Fmt.Count(Challenges), 1.5 * Challenges),
        ("Races in public rooms", Fmt.Count(PublicRaces), 0.1 * PublicRaces), ("Same city and provider", "Yes", Maybe ? 0.8 : 0),
    }.Where(p => p.Item3 > 0).ToList();
    public string Word => Closeness switch { >= 65 => "Very close", >= 40 => "Close", >= 18 => "Friends", _ => Maybe && !Real ? "Maybe" : "Met" };

    /// <summary>Why, in words: "6 days together, 41 races, 3 h in rooms".</summary>
    public string Why
    {
        get
        {
            var p = new List<string>();
            if (Days > 0) p.Add(Days == 1 ? "1 day together" : $"{Days} days together");
            if (Races > 0) p.Add(Fmt.Races(Races));
            if (Minutes >= 1) p.Add(Fmt.Duration(Minutes * 60) + " in friends’ rooms");
            if (Couch > 0) p.Add(Couch == 1 ? "once on one screen" : $"{Couch} times on one screen");
            if (Links > 0) p.Add(Links == 1 ? "1 link opened" : $"{Links} links opened");
            if (Challenges > 0) p.Add(Challenges == 1 ? "1 result taken on" : $"{Challenges} results taken on");
            if (PublicRaces > 0) p.Add($"{Fmt.Races(PublicRaces)} in public rooms");
            if (p.Count == 0) p.Add(Brought ? "one brought the other" : Maybe ? "same city and provider, two days apart at most" : "");
            return string.Join(", ", p);
        }
    }
}

public sealed record FriendGroup(int Id, List<Node> Members, int Races, double Minutes, DateTimeOffset Last, string? UsualDay)
{
    /// <summary>Minutes any two of them spent together, week by week.</summary>
    public double[] Weeks { get; } = [.. Enumerable.Range(0, Network.WeeksShown).Select(w => Members.SelectMany(m => m.Ties).Where(t => Members.Contains(t.A) && Members.Contains(t.B)).Select(t => t.Weeks[w]).DefaultIfEmpty().Max())];
    /// <summary>They play together, and were not only told by the same person.</summary>
    public bool Plays => Members.Count(m => m.Ties.Any(t => t.Together && t.Other(m).Group == Id)) >= 3;
}

/// <summary>Who told whom about the game, and who plays with whom, worked out from links, rooms, and controllers.</summary>
public sealed partial class Slice
{
    // Network evidence must come from the same population as its nodes. Room stays have
    // player IDs only, so require a participant with eligible telemetry in this range.
    internal IQueryable<T> NetworkQuery<T>(KartDb db, string sql) =>
#pragma warning disable EF1002 // callers pass fixed report SQL, data values travel through Params
        db.Database.SqlQueryRaw<T>($"""
            WITH visits AS (SELECT v.* FROM analytics_visits v WHERE {ArrivalWhere}),
                 events AS (SELECT e.* FROM analytics_events e JOIN visits v ON v.id = e.visit_id WHERE {EventTime}),
                 stays AS (SELECT s.* FROM room_stays s WHERE s.joined_at >= @from AND s.joined_at < @to
                           AND s.player_id IN (SELECT player_id FROM visits)
                           AND NOT EXISTS (SELECT 1 FROM analytics_visits test WHERE test.player_id = s.player_id
                               AND test.automated AND s.joined_at BETWEEN test.started_at AND test.last_seen_at))
            SELECT * FROM ({sql}) report
            """, Params());
#pragma warning restore EF1002
}

public sealed class Network
{
    static Slice AllTime() => new(DateTimeOffset.UnixEpoch, DateTimeOffset.UtcNow, new Dictionary<string, string>());
    internal Slice Window { get; private init; } = AllTime();

    const int MostPeople = 20_000;
    public const int WeeksShown = 12;
    /// <summary>Which of the last twelve weeks a time is in, or -1 when it is longer ago.</summary>
    static int WeekOf(DateTimeOffset at) { int ago = (int)((DateTimeOffset.UtcNow - at).TotalDays / 7); return ago is >= 0 and < WeeksShown ? WeeksShown - 1 - ago : -1; }

    public List<Node> People { get; private set; } = [];
    public Dictionary<Guid, Node> ById { get; } = [];
    readonly Dictionary<Guid, Node> _byVisitor = [];
    public List<Tie> Ties { get; } = [];
    readonly Dictionary<(Guid, Guid), Tie> _ties = [];
    readonly List<(Node Screen, Node Pad, DateTimeOffset At)> _pads = [];
    public List<FriendGroup> Groups { get; private set; } = [];
    public DateTimeOffset Made { get; } = DateTimeOffset.UtcNow;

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

    sealed class PersonRow { public Guid Person { get; set; } public Guid Visitor { get; set; } public Guid[] Visitors { get; set; } = []; public Guid[] Players { get; set; } = []; public Guid? PlayerId { get; set; } public DateTimeOffset First { get; set; } public DateTimeOffset Last { get; set; } public int Visits { get; set; } public int Days { get; set; } public int Races { get; set; } public bool Opened { get; set; } public bool New { get; set; } public string? City { get; set; } public string? Country { get; set; } public string? Device { get; set; } public string? Channel { get; set; } }
    sealed class SeenRow { public Guid Visitor { get; set; } public DateTimeOffset At { get; set; } public DateTimeOffset Last { get; set; } public string? Country { get; set; } public string City { get; set; } = ""; public string Provider { get; set; } = ""; public bool First { get; set; } }
    sealed class CameRow { public Guid Visitor { get; set; } public DateTimeOffset At { get; set; } public string? Via { get; set; } public string? Share { get; set; } public string? Room { get; set; } }
    sealed class OwnerRow { public string Key { get; set; } = ""; public Guid Who { get; set; } public bool Sent { get; set; } }
    sealed class WeekRow { public Guid Visitor { get; set; } public DateTimeOffset At { get; set; } public double Minutes { get; set; } }
    sealed class StayPair { public Guid A { get; set; } public Guid B { get; set; } public bool Public { get; set; } public Guid Room { get; set; } public double Minutes { get; set; } public int Races { get; set; } public DateTimeOffset First { get; set; } public DateTimeOffset Last { get; set; } }
    sealed class HostRow { public string Code { get; set; } = ""; public Guid PlayerId { get; set; } public DateTimeOffset JoinedAt { get; set; } }
    sealed class PairRow { public Guid A { get; set; } public Guid B { get; set; } public int N { get; set; } public DateTimeOffset First { get; set; } public DateTimeOffset Last { get; set; } }
    sealed class NightRow { public Guid PlayerId { get; set; } public int Day { get; set; } public int N { get; set; } }

    public static async Task<Network> Load(KartDb db)
    {
        await SamePerson.RefreshAsync(db);
        return await Load(db, AllTime());
    }

    public static async Task<Network> Load(KartDb db, Slice slice)
    {
        var net = new Network { Window = slice };
        var rows = await slice.NetworkQuery<PersonRow>(db, $"""
            WITH v AS (SELECT x.person_id AS person, x.* FROM visits x),
                 r AS (SELECT v.person_id AS person, count(*) AS n FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id WHERE {slice.RaceWhere} GROUP BY 1)
            SELECT v.person AS "Person", (array_agg(v.visitor_id ORDER BY v.started_at DESC))[1] AS "Visitor", array_agg(DISTINCT v.visitor_id) AS "Visitors", (array_agg(v.player_id ORDER BY v.started_at DESC) FILTER (WHERE v.player_id IS NOT NULL))[1] AS "PlayerId",
                   coalesce(array_agg(DISTINCT v.player_id) FILTER (WHERE v.player_id IS NOT NULL), array[]::uuid[]) AS "Players",
                   min(v.started_at) AS "First", least(max(v.last_seen_at), @to) AS "Last", count(*)::int AS "Visits", count(DISTINCT (v.started_at AT TIME ZONE @zone)::date) FILTER (WHERE v.opened)::int AS "Days",
                   coalesce(max(r.n), 0)::int AS "Races", bool_or(v.opened) AS "Opened",
                   bool_or(v.opened AND NOT v.back) AS "New",
                   (array_agg(v.city ORDER BY v.city IS NULL, coalesce(v.connection, '') LIKE 'cellular%', v.started_at DESC) FILTER (WHERE v.city IS NOT NULL OR v.country IS NOT NULL))[1] AS "City",
                   (array_agg(v.country ORDER BY v.city IS NULL, coalesce(v.connection, '') LIKE 'cellular%', v.started_at DESC) FILTER (WHERE v.city IS NOT NULL OR v.country IS NOT NULL))[1] AS "Country",
                   (array_agg(v.model ORDER BY v.started_at DESC) FILTER (WHERE v.model IS NOT NULL))[1] AS "Device", (array_agg(v.channel ORDER BY v.started_at))[1] AS "Channel"
            FROM v LEFT JOIN r ON r.person = v.person GROUP BY v.person ORDER BY max(v.last_seen_at) DESC LIMIT {MostPeople}
            """).ToListAsync();
        var players = await db.Players.AsNoTracking().ToDictionaryAsync(p => p.Id);
        var names = await NameBook.Load(db);
        foreach (var r in rows)
        {
            var player = r.PlayerId is Guid p ? players.GetValueOrDefault(p) : null;
            var n = new Node { Id = r.Person, Visitor = r.Visitor, Visitors = r.Visitors, Players = r.Players, Player = player, Shown = names.Of(player, r.Visitor, r.City, r.Country), First = r.First, Last = r.Last, Visits = r.Visits, Days = r.Days, Races = r.Races, Opened = r.Opened, New = r.New, City = r.City, Country = r.Country, Device = r.Device, Channel = r.Channel };
            net.People.Add(n); net.ById[n.Id] = n;
            foreach (var v in r.Visitors.Concat(r.Players)) net._byVisitor[v] = n;
        }
        if (net.People.Count == 0) return net;

        foreach (var w in await slice.NetworkQuery<WeekRow>(db, $"SELECT visitor_id AS \"Visitor\", started_at AS \"At\", active_seconds / 60.0::float8 AS \"Minutes\" FROM visits WHERE NOT automated AND opened AND started_at > @to - interval '84 days'").ToListAsync())
            if (net.Of(w.Visitor) is { } who && WeekOf(w.At) is >= 0 and var week) who.Weeks[week] += Math.Max(w.Minutes, 0.1);

        await net.Played(db);
        await net.Came(db);
        await net.Guess(db);
        net.Measure();
        await net.Gather(db);
        return net;
    }

    /// <summary>Time in rooms together, and on one screen.</summary>
    async Task Played(KartDb db)
    {
        var pairs = await Window.NetworkQuery<StayPair>(db, $"""
            SELECT a.player_id AS "A", b.player_id AS "B", a.public AS "Public", a.room AS "Room", greatest(a.joined_at, b.joined_at) AS "First", least(least(a.left_at, @to), least(b.left_at, @to)) AS "Last",
                   (extract(epoch FROM least(least(a.left_at, @to), least(b.left_at, @to)) - greatest(a.joined_at, b.joined_at)) / 60)::float8 AS "Minutes",
                   (SELECT count(*) FROM (SELECT unnest(a.races) INTERSECT SELECT unnest(b.races)) x)::int AS "Races"
            FROM stays a JOIN stays b ON b.room = a.room AND a.player_id < b.player_id AND a.joined_at < least(b.left_at, @to) AND b.joined_at < least(a.left_at, @to)
            """).ToListAsync();
        foreach (var two in pairs.GroupBy(p => (p.A, p.B)))
        {
            if (Of(two.Key.A) is not { } a || Of(two.Key.B) is not { } b || a == b) continue;
            var rooms = two.Where(p => !p.Public).ToList(); int met = two.Where(p => p.Public).Sum(p => p.Races);
            if (rooms.Count == 0 && met == 0) continue;
            var t = TieOf(a, b);
            t.PublicRaces += met; t.Rooms += rooms.Select(p => p.Room).Distinct().Count(); t.Days += rooms.Select(p => OwnerTime.Of(p.First).Date).Distinct().Count();
            t.Minutes += rooms.Sum(p => p.Minutes); t.Races += rooms.Sum(p => p.Races);
            foreach (var p in two) { t.Saw(p.First); t.Saw(p.Last); if (!p.Public && WeekOf(p.First) is >= 0 and var week) t.Weeks[week] += p.Minutes; }
        }
        // a phone that was a controller, and the screen it was one for: the pairing's code, within the same hours
        var couch = await Window.NetworkQuery<PairRow>(db, $"""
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
        foreach (var o in await Window.NetworkQuery<OwnerRow>(db, $"""
            SELECT DISTINCT ON (v.context->>'code') v.context->>'code' AS "Key", v.visitor_id AS "Who", false AS "Sent" FROM visits v WHERE NOT v.automated AND v.context->>'code' IS NOT NULL
            UNION ALL SELECT e.props->>'code', e.visitor_id, (e.name <> 'qr' AND coalesce(e.props->>'how', '') NOT IN ('cancelled', 'failed', 'preparing', 'again')) FROM events e WHERE e.name IN ('share', 'invite', 'qr') AND e.props->>'code' IS NOT NULL
            """).ToListAsync())
            if (Of(o.Who) is { } who) { owners[o.Key] = who; if (o.Sent) who.Sent++; }
        var sharers = new Dictionary<string, Node>();
        foreach (var o in await Window.NetworkQuery<OwnerRow>(db, $"""
            SELECT s.id AS "Key", s.player_id AS "Who", false AS "Sent" FROM shares s WHERE s.created_at >= @from AND s.created_at < @to AND s.player_id IN (SELECT player_id FROM visits)
            UNION ALL SELECT e.props->>'id', e.visitor_id, false FROM events e WHERE e.name = 'share' AND e.props->>'id' IS NOT NULL
            """).ToListAsync())
            if (Of(o.Who) is { } who) sharers.TryAdd(o.Key, who);
        var hosts = (await Window.NetworkQuery<HostRow>(db, $"""SELECT code AS "Code", player_id AS "PlayerId", joined_at AS "JoinedAt" FROM stays WHERE host AND NOT public""").ToListAsync()).ToLookup(h => h.Code);

        var came = await Window.NetworkQuery<CameRow>(db, $"""
            SELECT v.visitor_id AS "Visitor", v.started_at AS "At", v.context->>'via' AS "Via", v.context->>'share' AS "Share", v.context->>'room' AS "Room" FROM visits v
            WHERE NOT v.automated AND (v.context->>'via' <> '' OR v.context->>'share' <> '' OR v.context->>'room' <> '')
            UNION ALL SELECT e.visitor_id, e.at, e.props->>'code', e.props->>'share', e.props->>'room' FROM events e JOIN visits v ON v.id = e.visit_id WHERE NOT v.automated AND (e.name = 'link_open' OR (e.name = 'room_enter' AND e.props->>'by' = 'join' AND e.props->>'public' = 'false'))
            ORDER BY 2
            """).ToListAsync();
        var opened = new HashSet<(Node, string)>();
        foreach (var c in came)
        {
            if (Of(c.Visitor) is not { } n) continue;
            var from = c.Via is { Length: > 0 } via && owners.GetValueOrDefault(via) is { } coded ? coded
                : c.Share is { Length: > 0 } share && sharers.GetValueOrDefault(share) is { } sharer ? sharer
                : c.Room is { Length: > 0 } room && hosts[room].Where(h => h.JoinedAt <= c.At.AddMinutes(5) && h.JoinedAt >= c.At.AddDays(-3)).MaxBy(h => h.JoinedAt) is { } h ? Of(h.PlayerId) : null;
            if (from == null || from == n) continue;
            var how = c.Share is { Length: > 0 } ? Told.Shared : c.Room is { Length: > 0 } ? Told.Room : Told.Link;
            var t = TieOf(from, n);
            if (c.Via is { Length: > 0 } || how == Told.Shared) { t.Links++; n.Followed = c.At; }   // being in the room is counted as time together
            t.Saw(c.At);
            if (c.Via is { Length: > 0 } key && opened.Add((n, key))) from.SentOpened++;
            // brought: a link on the day they first came, from somebody who was there before them
            if (c.At <= n.First.AddDays(1)) Bring(from, n, how);
        }
        // or they first saw it as a controller, in front of somebody's screen
        foreach (var (screen, pad, at) in _pads) if (at <= pad.First.AddDays(1)) Bring(screen, pad, Told.Couch);

        foreach (var p in await Window.NetworkQuery<PairRow>(db, $"""
            SELECT s.player_id AS "A", e.visitor_id AS "B", count(*)::int AS "N", min(e.at) AS "First", max(e.at) AS "Last" FROM events e JOIN shares s ON s.id = e.props->>'challenge'
            WHERE e.name = 'race_start' AND s.created_at >= @from AND s.created_at < @to GROUP BY 1, 2
            """).ToListAsync())
            if (Of(p.A) is { } a && Of(p.B) is { } b && a != b) { var t = TieOf(a, b); t.Challenges += p.N; t.Saw(p.First); t.Saw(p.Last); }
    }

    void Bring(Node from, Node n, Told how)
    {
        if ((!n.New && n.Opened) || n.By != null || from.First >= n.First || Above(from, n)) return;
        n.By = from; n.How = how; from.Brought.Add(n);
        if (how != Told.Maybe) TieOf(from, n).Brought = true;
    }

    /// <summary>Whether <paramref name="n"/> is above <paramref name="who"/> already: nobody brings the one who brought them.</summary>
    static bool Above(Node who, Node n) { for (var p = who; p != null; p = p.By) if (p == n) return true; return false; }

    /// <summary>People who came with no link, and first played from a city and provider where somebody had played in the two
    /// days before, and hardly anyone else ever has: word of mouth, probably. Where that friend is now, or has played since,
    /// changes nothing. A phone carrier is left out: half a country can share one. Marked as a guess everywhere it shows.</summary>
    async Task Guess(KartDb db)
    {
        var seen = await Window.NetworkQuery<SeenRow>(db, """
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

    void Measure()
    {
        foreach (var root in People.Where(p => p.By == null)) Count(root);
        void Count(Node root)
        {
            // children before parents, without recursion: a chain can be long
            var order = new List<Node> { root };
            for (int i = 0; i < order.Count; i++) foreach (var c in order[i].Brought) { c.Depth = order[i].Depth + 1; order.Add(c); }
            for (int i = order.Count - 1; i >= 0; i--) order[i].Reach = order[i].Brought.Sum(c => 1 + c.Reach);
        }

        // Bridges (Brandes): how many shortest ways between others lead through each person. The most connected thousand are enough.
        var nodes = People.Where(p => p.Ties.Any(t => t.Real)).OrderByDescending(p => p.Ties.Count).Take(1000).ToList();
        var inside = nodes.ToHashSet(); var score = nodes.ToDictionary(n => n, _ => 0.0);
        foreach (var s in nodes)
        {
            var stack = new Stack<Node>(); var before = new Dictionary<Node, List<Node>>(); var ways = new Dictionary<Node, double> { [s] = 1 }; var far = new Dictionary<Node, int> { [s] = 0 };
            var queue = new Queue<Node>([s]);
            while (queue.TryDequeue(out var v))
            {
                stack.Push(v);
                foreach (var t in v.Ties.Where(t => t.Real))
                {
                    var w = t.Other(v); if (!inside.Contains(w)) continue;
                    if (far.TryAdd(w, far[v] + 1)) queue.Enqueue(w);
                    if (far[w] == far[v] + 1) { ways[w] = ways.GetValueOrDefault(w) + ways[v]; if (!before.TryGetValue(w, out var list)) before[w] = list = []; list.Add(v); }
                }
            }
            var share = new Dictionary<Node, double>();
            while (stack.TryPop(out var w)) { if (before.TryGetValue(w, out var list)) foreach (var v in list) share[v] = share.GetValueOrDefault(v) + ways[v] / ways[w] * (1 + share.GetValueOrDefault(w)); if (w != s) score[w] += share.GetValueOrDefault(w); }
        }
        double most = score.Count > 0 ? score.Values.Max() : 0;
        if (most > 0) foreach (var (n, v) in score) n.Bridge = v / most;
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

    /// <summary>Puts everyone with a tie in a group, and says what each group does together.</summary>
    async Task Gather(KartDb db)
    {
        static double Weight(Tie t) => t.Together ? t.Closeness + 5 : t.Brought ? 6 : t.Links + t.Challenges > 0 ? 3 : 0;
        var tied = People.Where(p => p.Ties.Any(t => Weight(t) > 0)).OrderBy(p => p.First).ToList();
        var at = tied.Select((p, i) => (p, i)).ToDictionary(x => x.p, x => x.i);
        var part = Parts(tied.Count, Ties.Where(t => Weight(t) > 0).Select(t => (at[t.A], at[t.B], Weight(t))).ToList());
        var label = tied.ToDictionary(p => p, p => part[at[p]]);
        var nights = (await Window.NetworkQuery<NightRow>(db, $"""
            SELECT player_id AS "PlayerId", extract(isodow FROM joined_at - interval '4 hours')::int AS "Day", count(DISTINCT joined_at::date)::int AS "N" FROM stays WHERE NOT public GROUP BY 1, 2
            """).ToListAsync()).ToLookup(n => n.PlayerId);
        int id = 0;
        foreach (var g in label.GroupBy(l => l.Value, l => l.Key).Where(g => g.Count() >= 3).OrderByDescending(g => g.Count()).ThenBy(g => g.Min(p => p.First)))
        {
            var members = g.OrderByDescending(p => p.Ties.Where(t => label.TryGetValue(t.Other(p), out int l) && l == g.Key).Sum(t => t.Closeness)).ToList();
            var set = members.ToHashSet();
            var ties = members.SelectMany(p => p.Ties).Distinct().Where(t => set.Contains(t.A) && set.Contains(t.B)).ToList();
            var day = members.SelectMany(m => m.Players).SelectMany(p => nights[p]).GroupBy(n => n.Day).Select(d => (d.Key, N: d.Sum(x => x.N))).OrderByDescending(d => d.N).ToList();
            string? usual = day.Count > 0 && day[0].N >= 4 && day[0].N >= 0.35 * day.Sum(d => d.N) ? CultureInfo.InvariantCulture.DateTimeFormat.GetDayName((DayOfWeek)(day[0].Key % 7)) : null;
            foreach (var m in members) m.Group = id;
            Groups.Add(new(id++, members, ties.Sum(t => t.Races), ties.Sum(t => t.Minutes), ties.Count > 0 ? ties.Max(t => t.Last) : members.Max(m => m.Last), usual));
        }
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

    /// <summary>Everyone within <paramref name="steps"/> ties of somebody, with how many steps away they are.</summary>
    public Dictionary<Node, int> Around(Node who, int steps)
    {
        var far = new Dictionary<Node, int> { [who] = 0 };
        var queue = new Queue<Node>([who]);
        while (queue.TryDequeue(out var v))
            if (far[v] < steps) foreach (var t in v.Ties.Where(t => t.Real || t.Maybe)) if (far.TryAdd(t.Other(v), far[v] + 1)) queue.Enqueue(t.Other(v));
        return far;
    }

    /// <summary>The chain of people that led to somebody, from the one who found the game by themselves.</summary>
    public static List<Node> Line(Node n) { var line = new List<Node>(); for (var p = n; p != null; p = p.By) line.Add(p); line.Reverse(); return line; }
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
