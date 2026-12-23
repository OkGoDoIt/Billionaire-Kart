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
        new("website", "Visited the website", "Arriving", $"e.name = 'page' AND e.props->>'name' IN ({Entrance.Pages})"),
        new("roster", "Saw the racer cards", "Arriving", "e.name = 'section' AND e.props->>'part' = 'racers'"),
        new("courses", "Saw the track cards", "Arriving", "e.name = 'section' AND e.props->>'part' = 'tracks'"),
        new("directory", "Opened the track directory", "Arriving", "e.name = 'page' AND e.props->>'name' = 'directory'"),
        new("preview", "Played a track preview", "Arriving", "e.name = 'preview'"),
        new("quiz", "Opened the driver quiz", "Arriving", "e.name = 'page' AND e.props->>'name' = 'quiz'"),
        new("license", "Saw a driver’s license", "Arriving", "e.name = 'page' AND e.props->>'name' = 'license'"),
        new("support", "Opened How to play", "Arriving", "e.name = 'page' AND e.props->>'name' = 'support'"),
        new("bench", "Opened KartBench", "Arriving", "e.name = 'page' AND e.props->>'name' = 'bench'"),
        new("tvpage", "Opened the website’s TV guide", "Arriving", "e.name = 'page' AND e.props->>'name' = 'tvguide'"),
        new("download", "Opened a download guide", "Arriving", "e.name = 'page' AND e.props->>'name' = 'download'"),
        new("guidechoice", "Opened a choice in the TV or a download guide", "Arriving", "e.name = 'guide_choice'"),
        new("opened", "Opened the game", "Arriving", "e.name IN ('game_open','boot','race_start','screen') AND EXISTS (SELECT 1 FROM analytics_visits a WHERE a.id = e.visit_id AND a.opened)"),
        new("front", "Saw the front page", "Arriving", "e.name = 'page' AND e.props->>'name' = 'front'"),
        new("guide", "Saw a track guide", "Arriving", "e.name = 'page' AND e.props->>'name' = 'guide'"),
        new("play", "Pressed Play", "Arriving", "e.name = 'press' AND e.props->>'play' = 'true'"),
        new("loaded", "Saw the game load", "Arriving", "e.name = 'boot'"),
        // A quick race can start before boot and skips the title and menu.
        new("ready", "Game loaded or race started", "Arriving", "e.name IN ('boot', 'race_start')"),
        new("setup", "Reached the menu or a race", "Arriving", "(e.name = 'race_start' OR (e.name = 'screen' AND e.props->>'name' = 'main'))"),
        new("menu", "Reached the main menu", "Arriving", "e.name = 'screen' AND e.props->>'name' = 'main'"),
        new("racers", "Chose a racer", "Setting up", "e.name = 'screen' AND e.props->>'name' = 'racers'"),
        new("tracks", "Chose a track", "Setting up", "e.name = 'screen' AND e.props->>'name' = 'tracks'"),
        new("started", "Started a race", "Racing", "e.name = 'race_start'"),
        new("quick", "Started a quick race", "Racing", "e.name = 'race_start' AND e.props->>'guide' = 'true'"),
        new("gridmenu", "Used Main menu on the grid", "Racing", "e.name = 'grid_menu'"),
        new("again", "Replayed the quick race", "Racing", "e.name = 'race_start' AND e.props->>'action' = 'again'"),
        new("next", "Took the next track", "Racing", "e.name = 'race_start' AND e.props->>'action' = 'next'"),
        new("go", "Reached GO", "Racing", "e.name = 'race_progress' AND e.props->>'percent' = '0'"),
        new("driving", "Drove 5%", "Racing", "e.name = 'race_progress' AND e.props->>'percent' = '5'"),
        new("quarter", "Drove 25%", "Racing", "e.name = 'race_progress' AND e.props->>'percent' = '25'"),
        new("half", "Drove 50%", "Racing", "e.name = 'race_progress' AND e.props->>'percent' = '50'"),
        new("threequarters", "Drove 75%", "Racing", "e.name = 'race_progress' AND e.props->>'percent' = '75'"),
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
        new("tvguide", "Read the Play on TV guide", "On a TV", "e.name = 'guide_close' AND e.props->>'guide' = 'tv'"),
        new("tvfound", "Connected a TV", "On a TV", "e.name = 'tv_found'"),
        new("tvon", "Moved the game to the TV", "On a TV", "e.name = 'tv_on'"),
        new("tvrace", "Started a race on the TV", "On a TV", "e.name = 'race_start' AND e.props->>'tv' = 'true'"),
        new("tvdone", "Finished a race on the TV", "On a TV", "e.name = 'race_end' AND e.props->>'tv' = 'true' AND e.props->>'outcome' = 'finished'"),
        new("shared", "Shared a result", "Sharing", "e.name = 'share' AND e.props->>'how' IN ('shared', 'copied')"),
        new("saved", "Saved a result picture", "Sharing", "e.name = 'share' AND e.props->>'how' = 'saved'"),
        new("trackshare", "Shared a track link", "Sharing", "e.name = 'track_share' AND e.props->>'how' IN ('shared', 'copied')"),
        new("invited", "Sent a room link", "Sharing", "e.name = 'invite' AND e.props->>'how' NOT IN ('cancelled', 'menu')"),
        new("getapp", "Opened Get the App", "Installing", "e.name = 'install_open'"),
        new("storelink", "Followed a store link", "Installing", "(e.name = 'store_open' OR (e.name = 'press' AND e.props->>'store' IS NOT NULL))"),
        new("accepted", "Accepted the install prompt", "Installing", "e.name = 'install_prompt' AND e.props->>'outcome' = 'accepted'"),
        new("installed", "Browser confirmed installation", "Installing", "e.name = 'installed'"),
        new("appopen", "Opened the installed game", "Installing", "e.name = 'boot' AND EXISTS (SELECT 1 FROM analytics_visits a WHERE a.id = e.visit_id AND (a.standalone OR a.browser = 'app'))"),
        new(Returned, "Came back another day", "Coming back", ""),
    ];
    public static readonly IReadOnlyDictionary<string, Moment> ByKey = All.ToDictionary(m => m.Key);

    public const string TvSteps = "tvfound,tvon,tvrace,tvdone";

    /// <summary>Ready-made funnels, for the questions asked most. The last says whether it follows people over time or one visit.</summary>
    public static readonly (string Label, string Steps, bool People)[] Ready =
    [
        ("First race", "arrived,ready,setup,started,finished,finished", true),
        ("Arrival to racing", "arrived,opened,started,finished,started", false),
        ("From the front page", "front,play,opened,started,finished,started", false),
        ("Website to game", "website,play,opened,started,finished", false),
        ("Driver quiz", "quiz,license,play,opened,started", false),
        ("Across pages", "website,website,play,opened,started", false),
        ("Race progress", "started,go,driving,quarter,half,threequarters,finished", false),
        ("After a quick start", "quick,finished,started,returned", true),
        ("From the grid to the menu", "quick,gridmenu,menu,started", false),
        ("Coming back", "arrived,started,finished,returned,returned", true),
        ("Going online", "arrived,menu,online,room,raced", true),
        ("Onto a TV", TvSteps, true),
        ("Sharing", "finished,shared,returned", true),
        ("Cups", "menu,cup,finished,cupdone", true),
    ];
}

/// <summary>One person in the people list: everything this browser (or every browser of one online player) has done.</summary>
public sealed class PersonRow
{
    public Guid VisitorId { get; set; }
    /// <summary>How many browsers and apps they have played in.</summary>
    public int Devices { get; set; }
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

    /// <summary>The funnel as common table expressions s0, s1, …: one row per visit (or per person) that got to each step,
    /// with when (t), when the step before was (p), and the value it is compared by (k). Steps are taken in order; other
    /// things may happen between them, and one event can be two different steps (a first race that was also a win).</summary>
    string Steps(IReadOnlyList<Moment> steps, bool people, Dimension? by, bool gameOnly = false, bool newOnly = false)
    {
        string cut = by == null ? "''" : $"left(coalesce({by.Sql}, ''), {Dimension.MaxValue})";
        var sql = new System.Text.StringBuilder($"eligible AS (SELECT v.* FROM analytics_visits v WHERE {(gameOnly ? VisitWhere : ArrivalWhere)}), ");
        // A campaign, first page, or Play link selects the cohort. Someone who
        // returns via a different route still belongs to their original cohort.
        string follow = "eligible";
        if (people && !gameOnly && !HasRaceFilter && Filters.Keys.Any(IsSource))
        {
            string other = string.Concat(Chosen(false).Where(x => !IsSource(x.Dim.Key)).Select(x => $" AND coalesce({x.Dim.Sql}, '') = {x.Param}"));
            sql.Append($"later AS (SELECT v.* FROM analytics_visits v WHERE NOT v.automated AND v.started_at >= @from AND v.started_at < @to{other}), ");
            follow = "later";
        }
        static bool IsSource(string key) => key is "firstpage" or "entry" or "entrytrack" or "entryracer" or "arrived" or "from" or "campaign";
        string first = newOnly ? "WHERE NOT v.back" : "";
        bool arrived = steps[0].Key == Moment.Arrived;
        // people: their first matching visit in the span, and everything after it
        sql.Append(people
            ? $"a0 AS (SELECT DISTINCT ON (v.person_id) v.person_id AS who, v.person_id, v.id AS visit_id, v.started_at AS t, -1 AS seq, {cut} AS k FROM eligible v {first} ORDER BY v.person_id, v.started_at, v.id)"
            : $"a0 AS (SELECT v.id AS who, v.person_id, v.id AS visit_id, v.started_at AS t, -1 AS seq, {cut} AS k FROM eligible v {first})");
        if (arrived) sql.Append(", s0 AS (SELECT who, person_id, t, t AS p, seq, k FROM a0)");
        string from = arrived ? "s0" : "a0";
        for (int i = arrived ? 1 : 0; i < steps.Count; i++)
        {
            var m = steps[i];
            string after = i > 0 && steps[i - 1].Key == m.Key ? ">" : ">=";
            string next = m.Key switch
            {
                Moment.Returned => $"SELECT w.started_at AS at, -1 AS seq FROM {follow} w WHERE w.person_id = f.person_id AND w.opened AND w.started_at >= f.t + interval '1 day' ORDER BY w.started_at LIMIT 1",
                Moment.Arrived => $"SELECT w.started_at AS at, -1 AS seq FROM {follow} w WHERE w.person_id = f.person_id AND w.started_at > f.t ORDER BY w.started_at LIMIT 1",
                _ => people
                    ? $"SELECT e.at, e.seq FROM {follow} w JOIN analytics_events e ON e.visit_id = w.id WHERE w.person_id = f.person_id AND e.at < @to AND (e.at, e.seq) {after} (f.t, f.seq) AND {m.Match} ORDER BY e.at, e.seq LIMIT 1"
                    : $"SELECT e.at, e.seq FROM analytics_events e WHERE e.visit_id = f.who AND {EventTime} AND e.seq {after} f.seq AND {m.Match} ORDER BY e.seq LIMIT 1",
            };
            sql.Append($", s{i} AS (SELECT f.who, f.person_id, n.at AS t, f.t AS p, n.seq, f.k FROM {from} f JOIN LATERAL ({next}) n ON true)");
            from = "s" + i;
        }
        return sql.ToString();
    }

    /// <summary>How many got to each step. k the step (from 0), k2 the value compared by (empty when nothing is), n how
    /// many, a median seconds since the step before.</summary>
    public Task<List<Cut>> FunnelSteps(KartDb db, IReadOnlyList<Moment> steps, bool people, Dimension? by = null, bool gameOnly = false, bool newOnly = false) => Cuts(db,
        $"WITH {Steps(steps, people, by, gameOnly, newOnly)} " + string.Join(" UNION ALL ", steps.Select((_, i) =>
            $"SELECT {i} AS k, k AS k2, count(*) AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM t - p)) AS a FROM s{i} GROUP BY k")));

    /// <summary>The people who got to one step of a funnel and not to the next.</summary>
    string StoppedAt(IReadOnlyList<Moment> steps, bool people, int step) =>
        $"WITH {Steps(steps, people, null)} SELECT person_id FROM s{step} WHERE who NOT IN (SELECT who FROM s{step + 1})";

    // ---- Paths ----

    /// <summary>What a visitor is looking at or doing, as a step of a path. A finished race is followed by its results screen, so it needs no step of its own.</summary>
    const string PathKey = """
        CASE e.name WHEN 'page' THEN CASE WHEN e.props->>'name' IN ('guide','directory','quiz','license','support','bench','tvguide','download','pad') THEN e.props->>'name' ELSE 'front' END
          WHEN 'press' THEN CASE WHEN e.props->>'play' = 'true' THEN 'play' END
          WHEN 'section' THEN CASE WHEN e.props->>'part' IN ('racers','tracks','chaos','together','rich','end') THEN 'part:' || (e.props->>'part') END
          WHEN 'game_open' THEN 'game' WHEN 'preview' THEN 'preview' WHEN 'screen' THEN 'screen:' || left(coalesce(e.props->>'name', ''), 40) WHEN 'race_start' THEN 'race' WHEN 'room_enter' THEN 'room'
          WHEN 'race_end' THEN CASE WHEN e.props->>'outcome' IN ('quit', 'restart') THEN 'end:' || (e.props->>'outcome') END
          WHEN 'share' THEN 'share' WHEN 'invite' THEN 'invite' WHEN 'installed' THEN 'installed' END
        """;

    string Paths => $"""
        eligible AS (SELECT v.id, v.person_id, v.started_at FROM analytics_visits v WHERE {ArrivalWhere}),
        m AS (SELECT e.visit_id, e.seq, {PathKey} AS key FROM analytics_events e JOIN eligible v ON v.id = e.visit_id
              WHERE {EventTime} AND e.name IN ('page', 'press', 'section', 'game_open', 'preview', 'screen', 'race_start', 'race_end', 'room_enter', 'share', 'invite', 'installed')),
        d AS (SELECT visit_id, seq, key FROM (SELECT m.*, lag(key) OVER (PARTITION BY visit_id ORDER BY seq) AS was FROM m WHERE key IS NOT NULL) x WHERE key IS DISTINCT FROM was)
        """;

    // One path per person uses their first qualifying visit. Keep even an arrival without
    // a recorded next step. Choose the visit before following a path so branches cannot overlap.
    public Task<List<Cut>> NextSteps(KartDb db, string start, IReadOnlyList<string> path, bool people = true) => Cuts(db, $"""
        WITH {Paths},
             b AS (SELECT DISTINCT ON ({(people ? "v.person_id" : "v.id")}) v.id, min(d.seq) AS s
                   FROM eligible v LEFT JOIN d ON d.visit_id = v.id AND (@start = '' OR d.key = @start)
                   WHERE @start = '' OR d.seq IS NOT NULL GROUP BY v.id, v.person_id, v.started_at
                   ORDER BY {(people ? "v.person_id, v.started_at, " : "")}v.id),
             g AS (SELECT ARRAY(SELECT d.key FROM d WHERE d.visit_id = b.id AND d.seq >= b.s ORDER BY d.seq LIMIT @len + 1) AS ks FROM b)
        SELECT coalesce(ks[@len + 1], '') AS k, count(*) AS n FROM g WHERE ks[1:@len] = @path GROUP BY 1 ORDER BY 2 DESC, 1
        """, new NpgsqlParameter("start", start), new NpgsqlParameter("len", path.Count), new NpgsqlParameter("path", NpgsqlDbType.Array | NpgsqlDbType.Text) { Value = path.ToArray() });

    /// <summary>The things visits did, for choosing where a path starts. k the thing, n visits that did it.</summary>
    public Task<List<Cut>> PathStarts(KartDb db) => Cuts(db, $"WITH {Paths} SELECT key AS k, count(DISTINCT visit_id) AS n FROM d GROUP BY 1 ORDER BY 2 DESC LIMIT 40");

    // ---- People ----

    public static readonly IReadOnlyDictionary<string, string> PeopleOrders = new Dictionary<string, string>
    {
        ["last"] = "p.last_at DESC", ["first"] = "p.first_at DESC", ["visits"] = "p.visits DESC, p.last_at DESC", ["days"] = "p.days DESC, p.seconds DESC", ["time"] = "p.seconds DESC",
        ["races"] = "coalesce(r.races, 0) DESC, p.last_at DESC", ["wins"] = "coalesce(r.wins, 0) DESC, p.last_at DESC", ["place"] = "r.place NULLS LAST, r.races DESC",
    };

    /// <summary>The people behind the slice's visits, each with their activity in this slice. Who is one
    /// person is settled in SamePerson.cs. <paramref name="stopped"/> keeps only those a funnel lost at one step.</summary>
    public Task<List<PersonRow>> People(KartDb db, string order, int skip, int take, (IReadOnlyList<Moment> Steps, bool People, int Step)? stopped = null)
    {
        string among = stopped is { } s
            ? $" AND v.person_id IN ({StoppedAt(s.Steps, s.People, s.Step)})"
            : "";
        return db.Database.SqlQueryRaw<PersonRow>($"""
            WITH v AS (SELECT v.person_id AS person, v.*, coalesce(v.connection, '') LIKE 'cellular%' AS roams
                       FROM analytics_visits v WHERE {ArrivalWhere}{among}),
                 p AS (SELECT person, (array_agg(visitor_id ORDER BY started_at DESC))[1] AS visitor_id, (array_agg(player_id ORDER BY started_at DESC) FILTER (WHERE player_id IS NOT NULL))[1] AS player_id, count(DISTINCT visitor_id) AS devices,
                              min(started_at) AS first_at, least(max(last_seen_at), @to) AS last_at, count(*) AS visits, count(DISTINCT date_bin(interval '24 hours', started_at, @from)) AS days, sum(active_seconds) AS seconds,
                              (array_agg(country ORDER BY started_at DESC) FILTER (WHERE country IS NOT NULL))[1] AS country,
                              (array_agg(region ORDER BY roams, started_at DESC) FILTER (WHERE city IS NOT NULL))[1] AS region, (array_agg(city ORDER BY roams, started_at DESC) FILTER (WHERE city IS NOT NULL))[1] AS city,
                              (array_agg(device ORDER BY started_at DESC) FILTER (WHERE device IS NOT NULL))[1] AS device, (array_agg(model ORDER BY started_at DESC) FILTER (WHERE model IS NOT NULL))[1] AS model,
                              (array_agg(channel ORDER BY started_at))[1] AS channel, (array_agg(source ORDER BY started_at))[1] AS source
                       FROM v GROUP BY person),
                 r AS (SELECT v.person_id AS person, count(*) AS races, count(*) FILTER (WHERE r.outcome = 'finished') AS finished,
                              count(*) FILTER (WHERE r.outcome = 'finished' AND r.mode <> 'timetrial' AND r.place IS NOT NULL) AS placed,
                              count(*) FILTER (WHERE r.outcome = 'finished' AND r.mode <> 'timetrial' AND r.place = 1) AS wins, avg(r.place) FILTER (WHERE r.outcome = 'finished' AND r.mode <> 'timetrial') AS place
                       FROM {RaceFrom} WHERE {RaceWhere} GROUP BY v.person_id)
            SELECT p.visitor_id AS "VisitorId", p.devices::int AS "Devices", p.player_id AS "PlayerId", p.first_at AS "First", p.last_at AS "Last", p.visits::int AS "Visits", p.days::int AS "Days", p.seconds::float8 AS "Seconds",
                   coalesce(r.races, 0)::int AS "Races", coalesce(r.finished, 0)::int AS "Finished", coalesce(r.placed, 0)::int AS "Placed", coalesce(r.wins, 0)::int AS "Wins", r.place::float8 AS "Place",
                   p.country AS "Country", p.region AS "Region", p.city AS "City", p.device AS "Device", p.model AS "Model", p.channel AS "Channel", p.source AS "Source", (count(*) OVER ())::int AS "Total"
            FROM p LEFT JOIN r ON r.person = p.person ORDER BY {PeopleOrders[order]}, p.visitor_id LIMIT {take} OFFSET {skip}
            """, Params()).ToListAsync();
    }

#pragma warning restore EF1002
}
