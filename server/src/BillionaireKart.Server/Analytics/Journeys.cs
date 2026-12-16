using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace BillionaireKart.Server.Analytics;

/// <summary>Something a visitor can do, as a step of a funnel. <paramref name="Match"/> is its SQL over an event, e: one of the constants below, never input.</summary>
public sealed record Moment(string Key, string Label, string Group, string Match)
{
    /// <summary>Every funnel begins with arriving: opening the front page or the game.</summary>
    public const string Arrived = "arrived", Returned = "returned";

    public static readonly IReadOnlyList<Moment> All =
    [
        new(Arrived, "Arrived", "Arriving", ""),
        new("front", "Saw the front page", "Arriving", "e.name = 'page'"),
        new("play", "Pressed Play", "Arriving", "e.name = 'press' AND e.props->>'play' = 'true'"),
        new("loaded", "Saw the game load", "Arriving", "e.name = 'boot'"),
        new("menu", "Reached the main menu", "Arriving", "e.name = 'screen' AND e.props->>'name' = 'main'"),
        new("racers", "Chose a racer", "Setting up", "e.name = 'screen' AND e.props->>'name' = 'racers'"),
        new("tracks", "Chose a track", "Setting up", "e.name = 'screen' AND e.props->>'name' = 'tracks'"),
        new("started", "Started a race", "Racing", "e.name = 'race_start'"),
        new("lap", "Finished a lap", "Racing", "e.name = 'lap'"),
        new("finished", "Finished a race", "Racing", "e.name = 'race_end' AND e.props->>'outcome' = 'finished'"),
        new("won", "Won a race", "Racing", "e.name = 'race_end' AND e.props->>'outcome' = 'finished' AND e.props->>'rank' = '1' AND e.props->>'mode' <> 'timetrial'"),
        new("quit", "Quit a race", "Racing", "e.name = 'race_end' AND e.props->>'outcome' = 'quit'"),
        new("cup", "Started a cup", "Racing", "e.name = 'cup_start'"),
        new("cupdone", "Finished a cup", "Racing", "e.name = 'cup_end'"),
        new("trial", "Started a Time Trial", "Racing", "e.name = 'race_start' AND e.props->>'mode' = 'timetrial'"),
        new("online", "Opened online play", "Online", "e.name = 'screen' AND e.props->>'name' LIKE 'online%'"),
        new("room", "Got into a room", "Online", "e.name = 'room_enter'"),
        new("raced", "Raced online", "Online", "e.name = 'race_start' AND e.props->>'online' = 'true'"),
        new("shared", "Shared a result", "Sharing", "e.name = 'share' AND e.props->>'how' IN ('shared', 'copied', 'saved')"),
        new("invited", "Sent a room link", "Sharing", "e.name = 'invite' AND e.props->>'how' NOT IN ('cancelled', 'menu')"),
        new("getapp", "Opened Get the App", "Sharing", "e.name = 'install_open'"),
        new(Returned, "Came back another day", "Coming back", ""),
    ];
    public static readonly IReadOnlyDictionary<string, Moment> ByKey = All.ToDictionary(m => m.Key);

    /// <summary>Ready-made funnels, for the questions asked most. The last says whether it follows people over time or one visit.</summary>
    public static readonly (string Label, string Steps, bool People)[] Ready =
    [
        ("First race", "arrived,loaded,menu,started,finished,finished", false),
        ("From the front page", "front,play,loaded,started,finished", false),
        ("Coming back", "arrived,started,finished,returned,returned", true),
        ("Going online", "arrived,menu,online,room,raced", true),
        ("Sharing", "finished,shared,returned", true),
        ("Cups", "menu,cup,finished,cupdone", false),
    ];
}

/// <summary>One person in the people list: everything this browser (or every browser of one online player) has done.</summary>
public sealed class PersonRow
{
    public Guid VisitorId { get; set; }
    public Guid? PlayerId { get; set; }
    public DateTimeOffset First { get; set; }
    public DateTimeOffset Last { get; set; }
    public int Visits { get; set; }
    public int Days { get; set; }
    public double Seconds { get; set; }
    public int Races { get; set; }
    public int Finished { get; set; }
    public int Placed { get; set; }
    public int Wins { get; set; }
    public double? Place { get; set; }
    public string? Country { get; set; }
    public string? Region { get; set; }
    public string? City { get; set; }
    public string? Device { get; set; }
    public string? Model { get; set; }
    public string? Channel { get; set; }
    public string? Source { get; set; }
    public int Total { get; set; }
}

public sealed partial class Slice
{
#pragma warning disable EF1002 // every interpolated piece is a constant of this project's; values travel as parameters

    /// <summary>Visits that match, those that never got past the website's front page included.</summary>
    string ArrivalWhere => $"v.started_at >= @from AND v.started_at < @to AND NOT v.automated{VisitFilters}" +
        (HasRaceFilter ? $" AND EXISTS (SELECT 1 FROM analytics_races r WHERE r.visit_id = v.id{RaceFilters})" : "");

    /// <summary>The funnel as common table expressions s0, s1, …: one row per visit (or per person) that got to each step,
    /// with when (t), when the step before was (p), and the value it is compared by (k). Steps are taken in order; other
    /// things may happen between them, and one event can be two different steps (a first race that was also a win).</summary>
    string Steps(IReadOnlyList<Moment> steps, bool people, Dimension? by)
    {
        string cut = by == null ? "''" : $"left(coalesce({by.Sql}, ''), {Dimension.MaxValue})";
        var sql = new System.Text.StringBuilder();
        bool arrived = steps[0].Key == Moment.Arrived;
        // people: their first matching visit in the span, and everything after it
        sql.Append(people
            ? $"a0 AS (SELECT DISTINCT ON (v.visitor_id) v.visitor_id AS who, v.visitor_id, v.id AS visit_id, v.started_at AS t, -1 AS seq, {cut} AS k FROM analytics_visits v WHERE {ArrivalWhere} ORDER BY v.visitor_id, v.started_at)"
            : $"a0 AS (SELECT v.id AS who, v.visitor_id, v.id AS visit_id, v.started_at AS t, -1 AS seq, {cut} AS k FROM analytics_visits v WHERE {ArrivalWhere})");
        if (arrived) sql.Append(", s0 AS (SELECT who, visitor_id, t, t AS p, seq, k FROM a0)");
        string from = arrived ? "s0" : "a0";
        for (int i = arrived ? 1 : 0; i < steps.Count; i++)
        {
            var m = steps[i];
            string after = i > 0 && steps[i - 1].Key == m.Key ? ">" : ">=";
            string next = m.Key switch
            {
                Moment.Returned => "SELECT w.started_at AS at, -1 AS seq FROM analytics_visits w WHERE w.visitor_id = f.visitor_id AND w.opened AND NOT w.automated AND w.started_at >= f.t + interval '1 day' ORDER BY w.started_at LIMIT 1",
                Moment.Arrived => "SELECT w.started_at AS at, -1 AS seq FROM analytics_visits w WHERE w.visitor_id = f.visitor_id AND NOT w.automated AND w.started_at > f.t ORDER BY w.started_at LIMIT 1",
                _ => people
                    ? $"SELECT e.at, e.seq FROM analytics_events e WHERE e.visitor_id = f.visitor_id AND e.at {after} f.t AND {m.Match} ORDER BY e.at LIMIT 1"
                    : $"SELECT e.at, e.seq FROM analytics_events e WHERE e.visit_id = f.who AND e.seq {after} f.seq AND {m.Match} ORDER BY e.seq LIMIT 1",
            };
            sql.Append($", s{i} AS (SELECT f.who, f.visitor_id, n.at AS t, f.t AS p, n.seq, f.k FROM {from} f JOIN LATERAL ({next}) n ON true)");
            from = "s" + i;
        }
        return sql.ToString();
    }

    /// <summary>How many got to each step. k the step (from 0), k2 the value compared by (empty when nothing is), n how
    /// many, a median seconds since the step before.</summary>
    public Task<List<Cut>> FunnelSteps(KartDb db, IReadOnlyList<Moment> steps, bool people, Dimension? by = null) => Cuts(db,
        $"WITH {Steps(steps, people, by)} " + string.Join(" UNION ALL ", steps.Select((_, i) =>
            $"SELECT {i} AS k, k AS k2, count(*) AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM t - p)) AS a FROM s{i} GROUP BY k")));

    /// <summary>The people who got to one step of a funnel and not to the next.</summary>
    string StoppedAt(IReadOnlyList<Moment> steps, bool people, int step) =>
        $"WITH {Steps(steps, people, null)} SELECT visitor_id FROM s{step} WHERE who NOT IN (SELECT who FROM s{step + 1})";

    // ---- Paths ----

    /// <summary>What a visitor is looking at or doing, as a step of a path. A finished race is followed by its results screen, so it needs no step of its own.</summary>
    const string PathKey = """
        CASE e.name WHEN 'page' THEN 'front' WHEN 'screen' THEN 'screen:' || left(coalesce(e.props->>'name', ''), 40) WHEN 'race_start' THEN 'race' WHEN 'room_enter' THEN 'room'
          WHEN 'race_end' THEN CASE WHEN e.props->>'outcome' IN ('quit', 'restart') THEN 'end:' || (e.props->>'outcome') END
          WHEN 'share' THEN 'share' WHEN 'invite' THEN 'invite' WHEN 'installed' THEN 'installed' END
        """;

    string Paths => $"""
        m AS (SELECT e.visit_id, e.seq, {PathKey} AS key FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
              WHERE {ArrivalWhere} AND e.name IN ('page', 'screen', 'race_start', 'race_end', 'room_enter', 'share', 'invite', 'installed')),
        d AS (SELECT visit_id, seq, key FROM (SELECT m.*, lag(key) OVER (PARTITION BY visit_id ORDER BY seq) AS was FROM m WHERE key IS NOT NULL) x WHERE key IS DISTINCT FROM was)
        """;

    /// <summary>Where visits go next. Follows visits from their beginning (or from the first time they got to
    /// <paramref name="start"/>) along <paramref name="path"/>, and says what came after: k the next thing ('' when the visit ended there), n visits.</summary>
    public Task<List<Cut>> NextSteps(KartDb db, string start, IReadOnlyList<string> path) => Cuts(db, $"""
        WITH {Paths},
             b AS (SELECT visit_id, min(seq) AS s FROM d WHERE @start = '' OR key = @start GROUP BY 1),
             g AS (SELECT visit_id, array_agg(key ORDER BY i) AS ks
                   FROM (SELECT d.visit_id, d.key, row_number() OVER (PARTITION BY d.visit_id ORDER BY d.seq) AS i FROM d JOIN b ON b.visit_id = d.visit_id WHERE d.seq >= b.s) x
                   WHERE i <= @len + 1 GROUP BY 1)
        SELECT coalesce(ks[@len + 1], '') AS k, count(*) AS n FROM g WHERE coalesce(ks[1:@len], array[]::text[]) = @path GROUP BY 1 ORDER BY 2 DESC, 1
        """, new NpgsqlParameter("start", start), new NpgsqlParameter("len", path.Count), new NpgsqlParameter("path", NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = path.ToArray() });

    /// <summary>The things visits did, for choosing where a path starts. k the thing, n visits that did it.</summary>
    public Task<List<Cut>> PathStarts(KartDb db) => Cuts(db, $"WITH {Paths} SELECT key AS k, count(DISTINCT visit_id) AS n FROM d GROUP BY 1 ORDER BY 2 DESC LIMIT 40");

    // ---- People ----

    public static readonly IReadOnlyDictionary<string, string> PeopleOrders = new Dictionary<string, string>
    {
        ["last"] = "p.last_at DESC", ["first"] = "p.first_at DESC", ["visits"] = "p.visits DESC, p.last_at DESC", ["days"] = "p.days DESC, p.seconds DESC", ["time"] = "p.seconds DESC",
        ["races"] = "coalesce(r.races, 0) DESC, p.last_at DESC", ["wins"] = "coalesce(r.wins, 0) DESC, p.last_at DESC", ["place"] = "r.place NULLS LAST, r.races DESC",
    };

    /// <summary>The people behind the slice's visits, each with everything they have ever done. Browsers that carry the same
    /// online player are one person. <paramref name="stopped"/> keeps only those a funnel lost at one step.</summary>
    public Task<List<PersonRow>> People(KartDb db, string order, int skip, int take, (IReadOnlyList<Moment> Steps, bool People, int Step)? stopped = null)
    {
        string among = stopped is { } s
            ? $"SELECT visitor_id FROM ({StoppedAt(s.Steps, s.People, s.Step)}) q"
            : $"SELECT v.visitor_id FROM analytics_visits v WHERE {ArrivalWhere}";
        return db.Database.SqlQueryRaw<PersonRow>($"""
            WITH ids AS (SELECT visitor_id, (array_agg(player_id ORDER BY started_at DESC) FILTER (WHERE player_id IS NOT NULL))[1] AS player_id FROM analytics_visits WHERE NOT automated GROUP BY 1),
                 who AS (SELECT visitor_id, player_id, coalesce(player_id, visitor_id) AS person FROM ids),
                 chosen AS (SELECT DISTINCT w.person FROM who w WHERE w.visitor_id IN ({among})),
                 v AS (SELECT w.person, w.player_id, x.* FROM chosen c JOIN who w ON w.person = c.person JOIN (
                         SELECT id, visitor_id, started_at, last_seen_at, active_seconds, opened, country, region, city, device, model, channel, source FROM analytics_visits WHERE NOT automated) x ON x.visitor_id = w.visitor_id),
                 p AS (SELECT person, (array_agg(visitor_id ORDER BY started_at DESC))[1] AS visitor_id, (array_agg(player_id) FILTER (WHERE player_id IS NOT NULL))[1] AS player_id,
                              min(started_at) AS first_at, max(last_seen_at) AS last_at, count(*) AS visits, count(DISTINCT (started_at AT TIME ZONE 'UTC')::date) AS days, sum(active_seconds) AS seconds,
                              (array_agg(country ORDER BY started_at DESC) FILTER (WHERE country IS NOT NULL))[1] AS country,
                              (array_agg(region ORDER BY started_at DESC) FILTER (WHERE city IS NOT NULL))[1] AS region, (array_agg(city ORDER BY started_at DESC) FILTER (WHERE city IS NOT NULL))[1] AS city,
                              (array_agg(device ORDER BY started_at DESC) FILTER (WHERE device IS NOT NULL))[1] AS device, (array_agg(model ORDER BY started_at DESC) FILTER (WHERE model IS NOT NULL))[1] AS model,
                              (array_agg(channel ORDER BY started_at))[1] AS channel, (array_agg(source ORDER BY started_at))[1] AS source
                       FROM v GROUP BY person),
                 r AS (SELECT v.person, count(*) AS races, count(*) FILTER (WHERE r.outcome = 'finished') AS finished,
                              count(*) FILTER (WHERE r.outcome = 'finished' AND r.mode <> 'timetrial' AND r.place IS NOT NULL) AS placed,
                              count(*) FILTER (WHERE r.outcome = 'finished' AND r.mode <> 'timetrial' AND r.place = 1) AS wins, avg(r.place) FILTER (WHERE r.outcome = 'finished' AND r.mode <> 'timetrial') AS place
                       FROM v JOIN analytics_races r ON r.visit_id = v.id GROUP BY v.person)
            SELECT p.visitor_id AS "VisitorId", p.player_id AS "PlayerId", p.first_at AS "First", p.last_at AS "Last", p.visits::int AS "Visits", p.days::int AS "Days", p.seconds::float8 AS "Seconds",
                   coalesce(r.races, 0)::int AS "Races", coalesce(r.finished, 0)::int AS "Finished", coalesce(r.placed, 0)::int AS "Placed", coalesce(r.wins, 0)::int AS "Wins", r.place::float8 AS "Place",
                   p.country AS "Country", p.region AS "Region", p.city AS "City", p.device AS "Device", p.model AS "Model", p.channel AS "Channel", p.source AS "Source", (count(*) OVER ())::int AS "Total"
            FROM p LEFT JOIN r ON r.person = p.person ORDER BY {PeopleOrders[order]}, p.visitor_id LIMIT {take} OFFSET {skip}
            """, Params()).ToListAsync();
    }

#pragma warning restore EF1002
}
