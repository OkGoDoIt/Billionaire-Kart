using BillionaireKart.Server.Data;
using Npgsql;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// The questions the Analytics page's sections ask of a slice, beyond its headline figures: where people come from,
/// whether they come back, what they share, how the racing goes, who plays together, and what breaks. Each returns
/// <see cref="Cut"/> rows and says what the letters hold. Every interpolated piece is one of this class's constants.
/// </summary>
public sealed partial class Slice
{
#pragma warning disable EF1002

    const string Raced = "EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = v.id AND e.at >= @from AND e.at < @to AND e.name = 'race_start')";
    const string FinishedOne = "EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = v.id AND e.at >= @from AND e.at < @to AND e.name = 'race_end' AND e.props->>'outcome' = 'finished')";
    /// <summary>Came again a day or more after this visit began. Only a visit that began over a day ago can be asked.</summary>
    const string CameBack = "EXISTS (SELECT 1 FROM analytics_visits w WHERE w.person_id = v.person_id AND w.opened AND NOT w.automated AND w.started_at < @to AND w.started_at >= v.started_at + interval '1 day')";
    const string HadADay = "v.started_at < @to - interval '1 day'";
    const string BootMs = "(SELECT analytics_num(e.props->'ms') FROM analytics_events e WHERE e.visit_id = v.id AND e.at >= @from AND e.at < @to AND e.name = 'boot' ORDER BY e.seq LIMIT 1)";
    /// <summary>The share of all starts that were won. Someone who gave up did not win.</summary>
    const string Won = $"avg(coalesce(r.outcome = 'finished' AND r.place = 1, false)::int) FILTER (WHERE {Done} AND r.mode <> 'timetrial')";
    const string Finished = $"avg((r.outcome = 'finished')::int) FILTER (WHERE {Done})", QuitShare = $"avg((r.outcome = 'quit')::int) FILTER (WHERE {Done})", Restarted = $"avg((r.outcome = 'restart')::int) FILTER (WHERE {Done})";
    const string AvgPlace = "avg(r.place) FILTER (WHERE r.outcome = 'finished' AND r.mode <> 'timetrial')";

    // ---- Where people come from ----

    /// <summary>The ways a visit can be grouped by where it came from. The value is SQL over the visit, v.</summary>
    public static class Arrival
    {
        public static readonly string Source = $"left(coalesce({Sources.Sql}, ''), 80)";
        public const string Country = "coalesce(v.country, '')";
        public static readonly string Region = $"coalesce({Dimension.ByKey["region"].Sql}, '')";
        public static readonly string City = $"coalesce({Dimension.ByKey["city"].Sql}, '')";
        public const string Campaign = "left(coalesce(v.utm_campaign, ''), 80)";
        public const string Channel = "coalesce(v.channel, '')";
        public const string Language = "left(coalesce(v.language, ''), 16)";
    }

    /// <summary>People by where they came from. n people, a visits, b new people, c share that raced, d share that
    /// finished a race, e median seconds in the game, f share of new people who came back on a later day (of g who could have),
    /// h people who opened the game. <paramref name="everyone"/> counts those too who read the website and left: what a link
    /// or a site brought is everybody who followed it.</summary>
    public Task<List<Cut>> Arrivals(KartDb db, string key, string? key2 = null, bool everyone = false) => Cuts(db, $"""
        WITH vs AS (SELECT {key} AS k, {key2 ?? "''"} AS k2, v.person_id, v.opened, v.back, v.active_seconds, ({Raced})::int AS raced, ({FinishedOne})::int AS finished,
                           CASE WHEN NOT v.back AND {HadADay} THEN ({CameBack})::int END AS returned
                    FROM analytics_visits v WHERE {(everyone ? ArrivalWhere : VisitWhere)})
        SELECT k, k2, count(DISTINCT person_id) AS n, count(*) AS a, count(DISTINCT person_id) FILTER (WHERE NOT back) AS b,
               count(DISTINCT person_id) FILTER (WHERE raced = 1)::float8 / count(DISTINCT person_id) AS c,
               count(DISTINCT person_id) FILTER (WHERE finished = 1)::float8 / count(DISTINCT person_id) AS d,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY active_seconds) FILTER (WHERE opened) AS e, avg(returned) AS f, count(returned) AS g,
               count(DISTINCT person_id) FILTER (WHERE opened) AS h
        FROM vs GROUP BY 1, 2 ORDER BY 3 DESC, 1 LIMIT {MostRows}
        """);

    /// <summary>n new people, g cities, a share of those that raced, b median and c slowest-tenth milliseconds to the
    /// title screen, d median seconds from arriving to a first race, e countries, f share of new people who came back (of h).</summary>
    public Task<Cut> AcquisitionTotals(KartDb db) => One(db, $"""
        WITH vs AS (SELECT v.person_id, v.back, v.country, {Dimension.ByKey["city"].Sql} AS city, ({Raced})::int AS raced,
                           CASE WHEN NOT v.back AND {HadADay} THEN ({CameBack})::int END AS returned, {BootMs} AS ms,
                           (SELECT extract(epoch FROM min(e.at) - v.started_at) FROM analytics_events e WHERE e.visit_id = v.id AND e.at >= @from AND e.at < @to AND e.name = 'race_start') AS first_race
                    FROM analytics_visits v WHERE {VisitWhere})
        SELECT count(DISTINCT person_id) FILTER (WHERE NOT back) AS n, avg(raced) FILTER (WHERE NOT back) AS a,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) AS b, percentile_cont(0.9) WITHIN GROUP (ORDER BY ms) AS c,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY first_race) FILTER (WHERE NOT back) AS d,
               count(DISTINCT country) AS e, avg(returned) AS f, count(DISTINCT city) AS g, count(returned) AS h
        FROM vs
        """);

    /// <summary>Visits by how long the game took to reach its title screen. k 0 never got there, 1 under 2 s, 2 under 4,
    /// 3 under 8, 4 under 15, 5 longer; n visits, a share that went on to race. A game come back to after a long time away was
    /// up already: its visit loads nothing.</summary>
    public Task<List<Cut>> LoadTimes(KartDb db) => Cuts(db, $"""
        SELECT k, count(*) AS n, avg(raced) AS a
        FROM (SELECT CASE WHEN ms IS NULL THEN 0 WHEN ms < 2000 THEN 1 WHEN ms < 4000 THEN 2 WHEN ms < 8000 THEN 3 WHEN ms < 15000 THEN 4 ELSE 5 END AS k, raced
              FROM (SELECT {BootMs} AS ms, ({Raced})::int AS raced FROM analytics_visits v WHERE {VisitWhere} AND v.landing IS DISTINCT FROM 'resume') y) x
        GROUP BY 1 ORDER BY 1
        """);

    /// <summary>The words searched for, on the rare visit whose search engine passed them on. k words, k2 engine, n visits.</summary>
    public Task<List<Cut>> SearchWords(KartDb db) => Cuts(db, $"""
        SELECT lower(replace(substring(v.referrer from '[?&](?:q|query|p|text|wd)=([^&#]+)'), '+', ' ')) AS k, max({Sources.Sql}) AS k2, count(DISTINCT v.person_id) AS n
        FROM analytics_visits v WHERE {ArrivalWhere} AND v.channel = 'search' AND v.referrer ~ '[?&](q|query|p|text|wd)=[^&#]'
        GROUP BY 1 ORDER BY 3 DESC LIMIT {MostRows}
        """);

    // ---- Coming back ----

    /// <summary>One row per person in this span before averaging time and visits.</summary>
    public Task<Cut> Active(KartDb db) => One(db, $"""
        WITH a AS (SELECT v.person_id, bool_or(NOT v.back) AS fresh, sum(v.active_seconds) AS secs, count(*) AS visits
                   FROM analytics_visits v WHERE {VisitWhere} GROUP BY 1)
        SELECT count(*) AS n, count(*) FILTER (WHERE fresh) AS a, count(*) FILTER (WHERE NOT fresh) AS b,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY secs) AS c, avg(visits) AS d, count(*) FILTER (WHERE visits > 1) AS e
        FROM a
        """);

    /// <summary>Who played in each hour, day, or week (t). n people, a new ones, b also here the one before, c the other returning ones.</summary>
    public Task<List<Cut>> Growth(KartDb db, TimeSpan period) => Cuts(db, $"""
        WITH p AS (SELECT d, i FROM unnest(@steps) WITH ORDINALITY AS s(d, i)),
             seen AS (SELECT width_bucket(v.started_at, @steps) AS i, v.person_id, bool_or(NOT v.back) AS fresh
                      FROM analytics_visits v WHERE {VisitWhere} GROUP BY 1, 2),
             act AS (SELECT i, person_id, fresh, coalesce(lag(i) OVER (PARTITION BY person_id ORDER BY i) = i - 1, false) AS before FROM seen)
        SELECT p.d AS t, count(x.person_id) AS n, count(*) FILTER (WHERE x.fresh) AS a,
               count(*) FILTER (WHERE NOT x.fresh AND x.before) AS b, count(*) FILTER (WHERE NOT x.fresh AND NOT x.before) AS c
        FROM p LEFT JOIN act x ON x.i = p.i
        GROUP BY p.d ORDER BY p.d
        """, StepsOf(period));

    /// <summary>New people by the day, or the days, they first came on (t), and whether they were back so many days (k) later:
    /// n people, a those who are that far along, b those who were back.</summary>
    public Task<List<Cut>> Cohorts(KartDb db, TimeSpan group) => Cuts(db, $"""
        WITH firsts AS (SELECT v.person_id, v.started_at AS first_at FROM analytics_visits v WHERE NOT v.back AND {VisitWhere}),
             c AS (SELECT (@steps)[width_bucket(f.first_at, @steps)] AS cohort, d.n AS day,
                          (f.first_at + make_interval(days => d.n + 1) <= @to) AS due,
                          EXISTS (SELECT 1 FROM analytics_visits w WHERE w.person_id = f.person_id AND w.opened AND NOT w.automated
                                  AND w.started_at < @to AND w.started_at >= f.first_at + make_interval(days => d.n) AND w.started_at < f.first_at + make_interval(days => d.n + 1)) AS came
                   FROM firsts f CROSS JOIN (VALUES (1), (3), (7), (14), (30)) AS d(n))
        SELECT cohort AS t, day AS k, count(*) AS n, count(*) FILTER (WHERE due) AS a, count(*) FILTER (WHERE due AND came) AS b
        FROM c GROUP BY 1, 2 ORDER BY 1 DESC, 2
        """, StepsOf(group));

    /// <summary>People by active days in this span, or visits in a single day. k 1 one day, 2 two, 3 three or
    /// four, 4 five to seven, 5 eight to fourteen, 6 more; n people.</summary>
    public Task<List<Cut>> DaysPlayed(KartDb db) => Cuts(db, $"""
        SELECT CASE WHEN pp.days <= 1 THEN 1 WHEN pp.days = 2 THEN 2 WHEN pp.days <= 4 THEN 3 WHEN pp.days <= 7 THEN 4 WHEN pp.days <= 14 THEN 5 ELSE 6 END AS k, count(*) AS n
        FROM (SELECT v.person_id, CASE WHEN @to - @from <= interval '24 hours' THEN count(*)
                      ELSE count(DISTINCT width_bucket(v.started_at, @days)) END AS days
              FROM analytics_visits v WHERE {VisitWhere} GROUP BY 1) pp
        GROUP BY 1 ORDER BY 1
        """, DaysOf());

    /// <summary>Gaps between this person's visits within the slice. k 1 within the hour, 2 the same day, 3 the
    /// next day, 4 within a week, 5 within a month, 6 longer; n visits.</summary>
    public Task<List<Cut>> Gaps(KartDb db) => Cuts(db, $"""
        SELECT CASE WHEN h < 1 THEN 1 WHEN h < 24 THEN 2 WHEN h < 48 THEN 3 WHEN h < 168 THEN 4 WHEN h < 720 THEN 5 ELSE 6 END AS k, count(*) AS n
        FROM (SELECT extract(epoch FROM v.started_at - lag(v.last_seen_at) OVER (PARTITION BY v.person_id ORDER BY v.started_at, v.id)) / 3600 AS h
              FROM analytics_visits v WHERE {VisitWhere}) x
        WHERE h IS NOT NULL GROUP BY 1 ORDER BY 1
        """);

    /// <summary>People by the day of the week (k, 1 Monday) and hour (k2) they began, on the visitor's own clock: by the
    /// minutes from UTC the game reported, else by its time zone where this Postgres knows the name, else UTC.</summary>
    public Task<List<Cut>> Hours(KartDb db) => Cuts(db, $"""
        SELECT extract(isodow FROM t)::int AS k, extract(hour FROM t)::int AS k2, count(DISTINCT person_id) AS n
        FROM (SELECT v.person_id, CASE WHEN analytics_num(v.context->'tzo') BETWEEN -840 AND 840
                          THEN (v.started_at AT TIME ZONE 'UTC') + make_interval(mins => analytics_num(v.context->'tzo')::int)
                          ELSE v.started_at AT TIME ZONE coalesce(z.tz, 'UTC') END AS t
              FROM analytics_visits v LEFT JOIN analytics_zones z ON z.tz = v.context->>'tz' AND z.known WHERE {VisitWhere}) x
        GROUP BY 1, 2
        """);

    /// <summary>How many visits lasted at least k seconds (n), of a visits.</summary>
    public Task<List<Cut>> Staying(KartDb db) => Cuts(db, $"""
        SELECT t.s AS k, count(*) FILTER (WHERE v.active_seconds >= t.s) AS n, count(*) AS a
        FROM analytics_visits v CROSS JOIN (VALUES (10), (60), (180), (300), (600), (1800)) AS t(s) WHERE {VisitWhere}
        GROUP BY t.s ORDER BY t.s
        """);

    /// <summary>Visits by how many races they started. k 0 none, 1 one, 2 two, 3 three to five, 4 six to ten, 5 more; n visits.</summary>
    public Task<List<Cut>> RacesPerVisit(KartDb db) => Cuts(db, $"""
        SELECT CASE WHEN c = 0 THEN 0 WHEN c = 1 THEN 1 WHEN c = 2 THEN 2 WHEN c <= 5 THEN 3 WHEN c <= 10 THEN 4 ELSE 5 END AS k, count(*) AS n
        FROM (SELECT (SELECT count(*) FROM analytics_events e WHERE e.visit_id = v.id AND e.at >= @from AND e.at < @to AND e.name = 'race_start') AS c FROM analytics_visits v WHERE {VisitWhere}) x
        GROUP BY 1 ORDER BY 1
        """);

    // ---- Sharing ----

    string WithEvents => $"""
        WITH vs AS (SELECT v.id, v.person_id, v.channel, v.back, v.standalone, v.browser, v.started_at FROM analytics_visits v WHERE {VisitWhere}),
             ev AS (SELECT v.person_id, e.visit_id, e.at, e.name, e.props FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
                    WHERE {EventWhere} AND e.name IN ('share', 'invite', 'race_end', 'race_start', 'room_enter', 'install_open', 'install_prompt', 'installed'))
        """;
    const string Shared = "name = 'share' AND props->>'how' IN ('shared', 'copied', 'saved')";
    /// <summary>What each person did, in one pass over the events. Asked for one person at a time, the time grows with the square of the visits.
    /// A new person who came by a link has done something since when their last time is not before their first such visit.</summary>
    const string Did = $"""
        did AS (SELECT person_id, bool_or(name = 'race_end' AND props->>'outcome' = 'finished') AS finished, bool_or(name = 'share') AS tapped, bool_or({Shared}) AS sent,
                       max(at) FILTER (WHERE name = 'race_start') AS raced, max(at) FILTER (WHERE name = 'room_enter') AS entered,
                       min(at) FILTER (WHERE came = 'share') AS by_share, min(at) FILTER (WHERE came = 'invite') AS by_invite
                FROM (SELECT person_id, at, name, props, NULL AS came FROM ev
                      UNION ALL SELECT person_id, started_at, NULL, NULL, channel FROM vs WHERE channel IN ('share', 'invite') AND NOT back) x GROUP BY 1)
        """;

    /// <summary>A shared result's way to a new player. n people who finished a race, a those of them who tapped Share, b those who
    /// sent one, h results sent by anybody; c people who opened one, d new people among them, e of those who raced.</summary>
    public Task<Cut> ShareSteps(KartDb db) => One(db, $"""
        {WithEvents}, {Did}
        SELECT (SELECT count(*) FROM did WHERE finished) AS n,
               (SELECT count(*) FROM did WHERE finished AND tapped) AS a,
               (SELECT count(*) FROM did WHERE finished AND sent) AS b,
               (SELECT count(*) FROM ev WHERE {Shared}) AS h,
               (SELECT count(DISTINCT person_id) FROM vs WHERE channel IN ('share', 'invite')) AS f,
               (SELECT count(DISTINCT person_id) FROM vs WHERE channel IN ('share', 'invite') AND NOT back) AS g,
               (SELECT count(DISTINCT person_id) FROM vs WHERE channel = 'share') AS c,
               (SELECT count(DISTINCT person_id) FROM vs WHERE channel = 'share' AND NOT back) AS d,
               (SELECT count(*) FROM did WHERE raced >= by_share) AS e
        """);

    /// <summary>A room link's way to a new player. n people who were in a private room, a who sent its link, h links
    /// sent; b people who opened one, c new people among them, d of those who got into a room, e who raced.</summary>
    public Task<Cut> InviteSteps(KartDb db) => One(db, $"""
        {WithEvents}, {Did}
        SELECT (SELECT count(DISTINCT person_id) FROM ev WHERE name = 'room_enter' AND props->>'public' = 'false') AS n,
               (SELECT count(DISTINCT person_id) FROM ev WHERE name = 'invite' AND props->>'how' <> 'cancelled') AS a,
               (SELECT count(*) FROM ev WHERE name = 'invite' AND props->>'how' <> 'cancelled') AS h,
               (SELECT count(DISTINCT person_id) FROM vs WHERE channel = 'invite') AS b,
               (SELECT count(DISTINCT person_id) FROM vs WHERE channel = 'invite' AND NOT back) AS c,
               (SELECT count(*) FROM did WHERE entered >= by_invite) AS d,
               (SELECT count(*) FROM did WHERE raced >= by_invite) AS e
        """);

    /// <summary>Getting the game onto the Home Screen. n people, a of them played it from there, e played in one of our apps, b people who
    /// opened the get-the-app sheet, c who said yes to the browser's prompt, d whose browser reported an install.</summary>
    public Task<Cut> Installs(KartDb db) => One(db, $"""
        {WithEvents}
        SELECT (SELECT count(DISTINCT person_id) FROM vs) AS n, (SELECT count(DISTINCT person_id) FROM vs WHERE standalone AND browser IS DISTINCT FROM 'app') AS a, (SELECT count(DISTINCT person_id) FROM vs WHERE browser = 'app') AS e,
               (SELECT count(DISTINCT person_id) FROM ev WHERE name = 'install_open') AS b,
               (SELECT count(DISTINCT person_id) FROM ev WHERE name = 'install_prompt' AND props->>'outcome' = 'accepted') AS c,
               (SELECT count(DISTINCT person_id) FROM ev WHERE name = 'installed') AS d
        """);

    /// <summary>The span's shared results by how many people opened them. k id, k2 its title, k3 its track or cup,
    /// t when it was made, n people, a new people, b people who then raced. Requires a matching share event.</summary>
    public Task<List<Cut>> TopShares(KartDb db) => Cuts(db, $"""
        SELECT s.id AS k, s.title AS k2, coalesce(s.track_id, s.cup_id, '') AS k3, s.created_at AS t,
               count(DISTINCT v.person_id) AS n, count(DISTINCT v.person_id) FILTER (WHERE NOT v.back) AS a,
               count(DISTINCT v.person_id) FILTER (WHERE {Raced}) AS b
        FROM shares s LEFT JOIN analytics_visits v ON v.context->>'share' = s.id AND {VisitWhere}
        WHERE s.created_at >= @from AND s.created_at < @to
          AND EXISTS (SELECT 1 FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
                      WHERE {EventWhere} AND e.name = 'share' AND e.props->>'id' = s.id)
        GROUP BY s.id, s.title, s.track_id, s.cup_id, s.created_at ORDER BY 5 DESC, 4 DESC LIMIT {MostShares}
        """);
    public const int MostShares = 12;

    /// <summary>Finished races by the place taken (k): n races, a of them followed by a tap on Share before the next race.</summary>
    public Task<List<Cut>> SharesByPlace(KartDb db) => Cuts(db, $"""
        SELECT r.place AS k, count(*) AS n,
               count(*) FILTER (WHERE EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = r.visit_id AND e.at >= @from AND e.at < @to AND e.name = 'share' AND e.seq > r.seq
                 AND e.seq < coalesce((SELECT min(x.seq) FROM analytics_events x WHERE x.visit_id = r.visit_id AND x.at >= @from AND x.at < @to AND x.name = 'race_start' AND x.seq > r.seq), 2147483647))) AS a
        FROM {RaceFrom} WHERE {RaceWhere} AND r.outcome = 'finished' AND r.mode <> 'timetrial' AND r.place BETWEEN 1 AND 8
        GROUP BY 1 ORDER BY 1
        """);

    // ---- Fun and balance ----

    const string Next = "LEFT JOIN LATERAL (SELECT e.props->>'track' AS track FROM analytics_events e WHERE e.visit_id = r.visit_id AND e.at >= @from AND e.at < @to AND e.name = 'race_start' AND e.seq > r.seq ORDER BY e.seq LIMIT 1) nx ON true";
    /// <summary>A single race on this device: the only kind where racing again is the player's own choice (a cup and a room carry on by themselves).</summary>
    const string OwnChoice = "r.mode = 'race' AND r.online = 'no'";

    /// <summary>e races that are over; n single races finished, a of them followed by another race in the same visit; b finished races
    /// whose margin is known, c of them decided by a second or less; g quit, f restarted, d quit while in the back half
    /// of the field; h whose result never came.</summary>
    public Task<Cut> FunTotals(KartDb db) => One(db, $"""
        SELECT count(*) FILTER (WHERE {Done}) AS e,
               count(*) FILTER (WHERE r.outcome = 'finished' AND {OwnChoice}) AS n,
               count(*) FILTER (WHERE r.outcome = 'finished' AND {OwnChoice} AND nx.track IS NOT NULL) AS a,
               count(*) FILTER (WHERE r.outcome = 'finished' AND r.gap IS NOT NULL) AS b,
               count(*) FILTER (WHERE r.outcome = 'finished' AND abs(r.gap) <= 1) AS c,
               count(*) FILTER (WHERE r.outcome = 'quit') AS g, count(*) FILTER (WHERE r.outcome = 'restart') AS f,
               count(*) FILTER (WHERE r.outcome = 'quit' AND r.progress > 0.1 AND r.place > coalesce(r.field, 8) / 2) AS d,
               count(*) FILTER (WHERE r.outcome = 'closed') AS h
        FROM {RaceFrom} {Next} WHERE {RaceWhere}
        """);

    /// <summary>Single races finished, by the place taken (k): n races, a followed by another race, b by the same track again.</summary>
    public Task<List<Cut>> AfterRace(KartDb db) => Cuts(db, $"""
        SELECT r.place AS k, count(*) AS n, count(*) FILTER (WHERE nx.track IS NOT NULL) AS a, count(*) FILTER (WHERE nx.track = r.track) AS b
        FROM {RaceFrom} {Next} WHERE {RaceWhere} AND r.outcome = 'finished' AND {OwnChoice} AND r.place BETWEEN 1 AND 8
        GROUP BY 1 ORDER BY 1
        """);

    /// <summary>A player's very first race beside all later ones. k 'first' or 'later'; n races, a share finished, b won,
    /// c average place, d share quit, e share followed by another race.</summary>
    public Task<List<Cut>> FirstRace(KartDb db) => Cuts(db, $"""
        SELECT CASE WHEN (r.career = 0 OR (r.career IS NULL AND r.race_no = 1 AND NOT v.back))
                    AND NOT EXISTS (SELECT 1 FROM analytics_races prior JOIN analytics_visits w ON w.id = prior.visit_id
                                    WHERE w.person_id = v.person_id AND NOT w.automated
                                      AND (prior.at, prior.visit_id, prior.seq) < (r.at, r.visit_id, r.seq)) THEN 'first' ELSE 'later' END AS k, count(*) AS n,
               {Finished} AS a, {Won} AS b, {AvgPlace} AS c, {QuitShare} AS d, avg((nx.track IS NOT NULL)::int) AS e
        FROM {RaceFrom} {Next} WHERE {RaceWhere} AND r.online = 'no' AND {Dimension.WithAi} GROUP BY 1
        """);

    /// <summary>Races against the computer by engine class (k) and CPU skill (k2): n races, a share won, b average place, c share
    /// quit, d restarted, e how many were won, f quit.</summary>
    public Task<List<Cut>> Difficulty(KartDb db) => Cuts(db, $"""
        SELECT coalesce(r.cc, '') AS k, coalesce(r.level, '') AS k2, count(*) FILTER (WHERE {Done}) AS n, {Won} AS a, {AvgPlace} AS b, {QuitShare} AS c, {Restarted} AS d,
               count(*) FILTER (WHERE r.outcome = 'finished' AND r.place = 1) AS e, count(*) FILTER (WHERE r.outcome = 'quit') AS f
        FROM {RaceFrom} WHERE {RaceWhere} AND r.online = 'no' AND {Dimension.WithAi} GROUP BY 1, 2
        """);

    /// <summary>Per track (k): n races, a share finished, b quit, c restarted, d median and h fastest-tenth finishing
    /// seconds, e falls and f wall hits a race, g share won.</summary>
    public Task<List<Cut>> TrackBalance(KartDb db) => Cuts(db, $"""
        SELECT coalesce(r.track, '') AS k, count(*) AS n, {Finished} AS a, {QuitShare} AS b, {Restarted} AS c,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY r.seconds) FILTER (WHERE r.outcome = 'finished') AS d,
               percentile_cont(0.1) WITHIN GROUP (ORDER BY r.seconds) FILTER (WHERE r.outcome = 'finished') AS h,
               avg(r.rescues) AS e, avg(r.walls) AS f, {Won} AS g
        FROM {RaceFrom} WHERE {RaceWhere} GROUP BY 1 ORDER BY 2 DESC LIMIT 40
        """);

    /// <summary>Per racer (k): n races, a people, b share won, c average place, d share quit.</summary>
    public Task<List<Cut>> RacerBalance(KartDb db) => Cuts(db, $"""
        SELECT coalesce(r.racer, '') AS k, count(*) AS n, count(DISTINCT v.person_id) AS a, {Won} AS b, {AvgPlace} AS c, {QuitShare} AS d
        FROM {RaceFrom} WHERE {RaceWhere} GROUP BY 1 ORDER BY 2 DESC LIMIT 40
        """);

    /// <summary>Per item (k): n times players used it, a hits players landed with it, b hits players took from it.</summary>
    public Task<List<Cut>> Items(KartDb db)
    {
        static string Each(string field) => $"jsonb_each(CASE WHEN jsonb_typeof(p->'{field}') = 'object' THEN p->'{field}' ELSE jsonb_build_object() END) u";   // no braces: the query text is a format string to EF
        return Cuts(db, $"""
            WITH ps AS (SELECT p FROM {RaceFrom} CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.detail) = 'array' THEN r.detail ELSE '[]'::jsonb END) AS p WHERE {RaceWhere})
            SELECT k, sum(used) AS n, sum(landed) AS a, sum(taken) AS b FROM (
              SELECT u.key AS k, analytics_num(u.value) AS used, 0 AS landed, 0 AS taken FROM ps, {Each("used")}
              UNION ALL SELECT u.key, 0, analytics_num(u.value), 0 FROM ps, {Each("hit_with")}
              UNION ALL SELECT u.key, 0, 0, analytics_num(u.value) FROM ps, {Each("hit_by")}) x
            WHERE k <> '' GROUP BY 1 ORDER BY 2 DESC, 3 DESC LIMIT 30
            """);
    }

    // One local driver per screen, so a result and a person refer to the same driver.
    // Use only observed, single-profile races. A default counts as a last pick
    // only when that person also drove another profile in the selected slice.
    public Task<List<Cut>> Steering(KartDb db) => Cuts(db, $"""
        WITH drives AS (
          SELECT v.person_id, r.at, r.visit_id, r.seq, r.detail->0->>'steering' AS profile,
                 r.outcome, r.mode, r.place, r.walls, r.rescues, analytics_num(r.detail->0->'best_lap') AS lap,
                 r.detail->0->>'finished' = 'true' AS finished
          FROM {RaceFrom} WHERE {RaceWhere} AND r.players = '1'
            AND r.detail->0->>'steering' IN ('classic','smooth','linear','fixed','instant','grip')
        ), choices AS (
          SELECT person_id, (array_agg(profile ORDER BY at DESC, visit_id DESC, seq DESC))[1] AS latest
          FROM drives GROUP BY person_id HAVING count(DISTINCT profile) > 1
        )
        SELECT d.profile AS k, count(*) AS n, count(DISTINCT d.person_id) AS a,
               count(DISTINCT d.person_id) FILTER (WHERE c.latest = d.profile) AS b,
               avg((d.finished AND d.outcome = 'finished')::int) AS c,
               avg(d.place) FILTER (WHERE d.finished AND d.outcome = 'finished' AND d.mode <> 'timetrial') AS d,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY d.lap) FILTER (WHERE d.finished AND d.outcome = 'finished') AS e,
               avg(d.walls) FILTER (WHERE d.finished AND d.outcome = 'finished') AS f,
               avg(d.rescues) FILTER (WHERE d.finished AND d.outcome = 'finished') AS g
        FROM drives d LEFT JOIN choices c USING (person_id) GROUP BY 1 ORDER BY b DESC, n DESC, k
        """);

    /// <summary>What the player holds (k) on what (k2): n races, a share won, b average place, c share quit, d falls and e wall hits a race.</summary>
    public Task<List<Cut>> Controls(KartDb db) => Cuts(db, $"""
        SELECT coalesce(r.controls, '') AS k, coalesce(v.device, '') AS k2, count(*) AS n, {Won} AS a, {AvgPlace} AS b,
               {QuitShare} AS c, avg(r.rescues) AS d, avg(r.walls) AS e
        FROM {RaceFrom} WHERE {RaceWhere} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 12
        """);

    /// <summary>The last thing each finished visit was doing. k 'none' (never loaded), 'loaded', 'racing', 'results', or
    /// 'screen:' and the menu screen's name; n visits.</summary>
    public Task<List<Cut>> LastThing(KartDb db) => Cuts(db, $"""
        SELECT coalesce(k, 'none') AS k, count(*) AS n FROM (
          SELECT (SELECT CASE WHEN e.name = 'screen' THEN 'screen:' || coalesce(e.props->>'name', '') WHEN e.name IN ('race_start', 'lap') THEN 'racing'
                              WHEN e.name = 'race_end' THEN 'results' ELSE 'loaded' END
                  FROM analytics_events e WHERE e.visit_id = v.id AND e.at >= @from AND e.at < @to AND e.name IN ('boot', 'screen', 'race_start', 'lap', 'race_end') ORDER BY e.seq DESC LIMIT 1) AS k
          FROM analytics_visits v WHERE {VisitWhere} AND v.last_seen_at < @to - interval '5 minutes') x
        GROUP BY 1 ORDER BY 2 DESC
        """);

    // ---- Online ----

    /// <summary>The online races as games: each once, though every player's device tells of it. A game is the starts in one room on
    /// one track that came within a minute of each other. humans is the most that any of them counted.</summary>
    string Games => $"""
        starts AS (SELECT v.person_id, r.at, r.track, r.humans, coalesce(nullif(r.room, ''), r.visit_id::text) AS room FROM {RaceFrom} WHERE {RaceWhere} AND r.online = 'yes'),
        numbered AS (SELECT *, count(*) FILTER (WHERE another) OVER (PARTITION BY room, track ORDER BY at) AS nth
                     FROM (SELECT *, coalesce(at - lag(at) OVER (PARTITION BY room, track ORDER BY at) > interval '1 minute', true) AS another FROM starts) s),
        games AS (SELECT room, track, nth, max(humans) AS humans FROM numbered GROUP BY 1, 2, 3)
        """;

    /// <summary>g people; n who opened the online screens, e who raced online; a connections made, b lost or refused,
    /// f median milliseconds to connect; c rooms entered, d online races.</summary>
    public Task<Cut> OnlineTotals(KartDb db) => One(db, $"""
        WITH vs AS (SELECT v.person_id FROM analytics_visits v WHERE {VisitWhere}), {Games},
             ev AS (SELECT v.person_id, e.name, e.props FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name IN ('online_connect', 'room_enter', 'screen'))
        SELECT (SELECT count(*) FROM (SELECT person_id FROM vs UNION SELECT person_id FROM ev UNION SELECT person_id FROM starts) people) AS g,   /* a visit from before the period can go on in it */
               (SELECT count(DISTINCT person_id) FROM ev WHERE name = 'screen' AND props->>'name' LIKE 'online%') AS n,
               (SELECT count(DISTINCT person_id) FROM starts) AS e,
               (SELECT count(*) FROM ev WHERE name = 'online_connect' AND props->>'ok' = 'true') AS a,
               (SELECT count(*) FROM ev WHERE name = 'online_connect' AND props->>'ok' = 'false') AS b,
               (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY analytics_num(props->'ms')) FROM ev WHERE name = 'online_connect' AND props->>'ok' = 'true') AS f,
               (SELECT count(*) FROM ev WHERE name = 'room_enter') AS c,
               (SELECT count(*) FROM games) AS d
        """);

    /// <summary>n visible race disconnects and a that reconnected. Count the loss in its own window.
    /// A recovery can arrive later. As in Problems, a new loss or connection ends the search.</summary>
    public Task<Cut> RaceDisconnects(KartDb db) => One(db, $"""
        SELECT count(*) AS n, count(*) FILTER (WHERE (
            SELECT next.name FROM analytics_events next
            WHERE next.visit_id = e.visit_id AND next.seq > e.seq
              AND next.name IN ('online_back', 'online_lost', 'online_connect')
            ORDER BY next.seq LIMIT 1) = 'online_back') AS a
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
        WHERE {EventWhere} AND e.name = 'online_lost'{InRace}
        """);

    /// <summary>Rooms entered, by kind (k 'public' or 'private') and how (k2 'create', 'join', 'find'): n times, a people.</summary>
    public Task<List<Cut>> Rooms(KartDb db) => Cuts(db, $"""
        SELECT CASE WHEN e.props->>'public' = 'true' THEN 'public' ELSE 'private' END AS k, coalesce(e.props->>'by', '') AS k2, count(*) AS n, count(DISTINCT v.person_id) AS a
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name = 'room_enter'
        GROUP BY 1, 2 ORDER BY 3 DESC
        """);

    /// <summary>Online races by how many people were in them (k): n races.</summary>
    public Task<List<Cut>> HumansPerRace(KartDb db) => Cuts(db, $"WITH {Games} SELECT humans AS k, count(*) AS n FROM games WHERE humans BETWEEN 1 AND 8 GROUP BY 1 ORDER BY 1");

    /// <summary>Pairs of players who raced each other most. k and k2 their player ids, n races together, t the latest.</summary>
    public Task<List<Cut>> Pairs(KartDb db) => Cuts(db, $"""
        WITH players AS (SELECT DISTINCT v.player_id::text AS id,
                             first_value(v.player_id::text) OVER (PARTITION BY v.person_id ORDER BY v.started_at DESC, v.id) AS representative
                         FROM analytics_visits v WHERE {VisitMatch} AND v.player_id IS NOT NULL
                           AND v.started_at < @to AND v.last_seen_at >= @from),
             s AS (SELECT a.representative AS me, b.representative AS other, e.at, coalesce(e.props->>'room', '') AS room
                   FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
                   CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.props->'with') = 'array' THEN e.props->'with' ELSE '[]'::jsonb END) AS o(id)
                   JOIN players a ON a.id = v.player_id::text JOIN players b ON b.id = o.id
                   WHERE {EventWhere} AND e.name = 'race_start' AND v.player_id IS NOT NULL)
        SELECT least(me, other) AS k, greatest(me, other) AS k2, count(DISTINCT (room, date_trunc('minute', at))) AS n, max(at) AS t
        FROM s WHERE other <> me GROUP BY 1, 2 ORDER BY 3 DESC, 4 DESC LIMIT 15
        """);

    /// <summary>People by online participation (k), and the share with multiple visits (a).</summary>
    public Task<List<Cut>> OnlineAndReturning(KartDb db) => Cuts(db, $"""
        WITH play AS (SELECT v.person_id, count(*) AS visits FROM analytics_visits v WHERE {VisitWhere} GROUP BY 1),
             online AS (SELECT DISTINCT v.person_id FROM {RaceFrom} WHERE {RaceWhere} AND r.online = 'yes')
        SELECT (online.person_id IS NOT NULL)::int AS k, count(*) AS n, avg((play.visits > 1)::int) AS a
        FROM play LEFT JOIN online USING (person_id) GROUP BY 1
        """);

    /// <summary>Only rated races with a matching, non-test participant and race start.</summary>
    public async Task<int> RatedRaces(KartDb db) => (await One(db, $"""
        SELECT count(DISTINCT game.id) AS n FROM {RaceFrom}
        JOIN race_results rr ON rr.player_id = v.player_id
        JOIN races game ON game.id = rr.race_id AND game.room_code = r.room AND game.track_id = r.track
        WHERE {RaceWhere} AND r.online = 'yes' AND game.voided_at IS NULL
          AND game.started_at >= @from AND game.started_at < @to AND r.at BETWEEN game.started_at AND game.ended_at
        """)).Count;

    /// <summary>Connections lost or refused, by what the player was doing: k 'racing', 'room', or 'menus'; n times, a people.</summary>
    public Task<List<Cut>> Drops(KartDb db) => Cuts(db, $"""
        SELECT CASE WHEN e.props->>'racing' = 'true' THEN 'racing' WHEN e.props->>'in_room' = 'true' THEN 'room' ELSE 'menus' END AS k, count(*) AS n, count(DISTINCT v.person_id) AS a
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name = 'online_connect' AND e.props->>'ok' = 'false'
        GROUP BY 1 ORDER BY 2 DESC
        """);

    // ---- Health ----

    /// <summary>n people, a of them with a script error, b script errors; c times the drawing surface was lost, d files
    /// that failed to load, e automatic quality drops.</summary>
    public Task<Cut> HealthTotals(KartDb db) => One(db, $"""
        WITH vs AS (SELECT v.person_id FROM analytics_visits v WHERE {VisitWhere}),
             ev AS (SELECT v.person_id, e.visit_id, e.name FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name IN ('error', 'gl_lost', 'load_fail', 'quality_drop'){InRace})
        SELECT (SELECT count(*) FROM (SELECT person_id FROM vs UNION SELECT person_id FROM ev) people) AS n, (SELECT count(DISTINCT person_id) FROM ev WHERE name = 'error') AS a, (SELECT count(*) FROM ev WHERE name = 'error') AS b,
               (SELECT count(*) FROM ev WHERE name = 'gl_lost') AS c, (SELECT count(*) FROM ev WHERE name = 'load_fail') AS d, (SELECT count(*) FROM ev WHERE name = 'quality_drop') AS e
        """);

    /// <summary>n races that reported a frame rate, a their median, b the share averaging under 30, c the average share of slow frames.</summary>
    public Task<Cut> FrameTotals(KartDb db) => One(db, $"""
        SELECT count(*) AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY r.fps) AS a, avg((r.fps < 30)::int) AS b, avg(r.slow) AS c
        FROM {RaceFrom} WHERE {RaceWhere} AND r.fps IS NOT NULL
        """);

    /// <summary>Frame rate by device (k) and picture quality (k2): n races, a average frames a second, b share of races
    /// under 30, c share of slow frames, d people.</summary>
    public Task<List<Cut>> Frames(KartDb db) => Cuts(db, $"""
        SELECT coalesce(v.device, '') AS k, coalesce(r.quality, '') AS k2, count(*) AS n, avg(r.fps) AS a, avg((r.fps < 30)::int) AS b, avg(r.slow) AS c, count(DISTINCT v.person_id) AS d
        FROM {RaceFrom} WHERE {RaceWhere} AND r.fps IS NOT NULL GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 16
        """);

    /// <summary>The graphics chips that run the game slowest (three races or more each). k chip, k2 device, n races, a average frames a second, b people.</summary>
    public Task<List<Cut>> Chips(KartDb db) => Cuts(db, $"""
        SELECT left(coalesce(v.context->>'gpu', ''), 70) AS k, coalesce(v.device, '') AS k2, count(*) AS n, avg(r.fps) AS a, count(DISTINCT v.person_id) AS b
        FROM {RaceFrom} WHERE {RaceWhere} AND r.fps IS NOT NULL GROUP BY 1, 2 HAVING count(*) >= 3 ORDER BY 4 LIMIT 10
        """);

    /// <summary>How the game runs on each model (k): n races, a average frames a second, b share of races under 30, c median
    /// milliseconds to the title screen, d share finished, e average place, h people.</summary>
    public Task<List<Cut>> ModelSpeed(KartDb db) => Cuts(db, $"""
        SELECT coalesce(v.model, '') AS k, count(*) AS n, avg(r.fps) AS a, avg((r.fps < 30)::int) AS b, {Finished} AS d, {AvgPlace} AS e, count(DISTINCT v.person_id) AS h,
               (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY analytics_num(e.props->'ms')) FROM analytics_events e JOIN (SELECT v.* FROM analytics_visits v WHERE {VisitMatch}) w ON w.id = e.visit_id
                WHERE e.name = 'boot' AND {EventTime} AND coalesce(w.model, '') = coalesce(v.model, '')) AS c
        FROM {RaceFrom} WHERE {RaceWhere} GROUP BY v.model ORDER BY 2 DESC LIMIT 30
        """);

    /// <summary>The apps by kind (k), where they came from (k2), and version (k3): n visits, a people, b median milliseconds the app took to open.</summary>
    public Task<List<Cut>> AppVersions(KartDb db) => Cuts(db, $"""
        SELECT v.context->>'app' AS k, {Dimension.ByKey["via"].Sql} AS k2, {Dimension.ByKey["appversion"].Sql} AS k3, count(*) AS n, count(DISTINCT v.person_id) AS a,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY analytics_num(v.context#>'{Braces("hw,launchMs")}')) AS b
        FROM analytics_visits v WHERE {VisitWhere} AND v.context->>'app' <> '' GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 60
        """);

    /// <summary>How the apps' runs ended, where the device says at the next opening: k 'crash', 'anr', 'memory', 'web_process', or
    /// 'normal'; n runs, a people. One opening can be several visits, which all carry the same answer: it counts once.</summary>
    public Task<List<Cut>> AppEnds(KartDb db) => Cuts(db, $"""
        SELECT left(v.context#>>'{Braces("hw,lastExit,reason")}', 20) AS k, count(DISTINCT (v.person_id, coalesce(v.context#>>'{Braces("hw,lastExit,at")}', v.id::text))) AS n, count(DISTINCT v.person_id) AS a
        FROM analytics_visits v WHERE {VisitWhere} AND v.context#>>'{Braces("hw,lastExit,reason")}' <> ''
          AND analytics_num(v.context#>'{Braces("hw,lastExit,at")}') >= extract(epoch FROM @from) * 1000
          AND analytics_num(v.context#>'{Braces("hw,lastExit,at")}') < extract(epoch FROM @to) * 1000
        GROUP BY 1 ORDER BY 2 DESC
        """);
    /// <summary>A jsonb path. Its braces are doubled because the query text is a format string to EF.</summary>
    static string Braces(string path) => "{{" + path + "}}";

    /// <summary>Loading, per device (k): n loads, a median and b slowest-tenth milliseconds to the title screen, c median kilobytes fetched.</summary>
    public Task<List<Cut>> Loading(KartDb db) => Cuts(db, $"""
        SELECT coalesce(v.device, '') AS k, count(*) AS n,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY analytics_num(e.props->'ms')) AS a, percentile_cont(0.9) WITHIN GROUP (ORDER BY analytics_num(e.props->'ms')) AS b,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY analytics_num(e.props->'kb')) AS c
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name = 'boot'
        GROUP BY 1 ORDER BY 2 DESC
        """);

    /// <summary>Automatic quality drops: k the step ('high → medium'), k2 the track, n times.</summary>
    public Task<List<Cut>> QualityDrops(KartDb db) => Cuts(db, $"""
        SELECT coalesce(e.props->>'from', '') || ' → ' || coalesce(e.props->>'to', '') AS k, coalesce(e.props->>'track', '') AS k2, count(*) AS n
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name = 'quality_drop'{InRace}
        GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 10
        """);

    /// <summary>The versions of the game in play, newest first. k the build, t first seen, n visits, a people, b share of people with a script error.</summary>
    public Task<List<Cut>> Versions(KartDb db) => Cuts(db, $"""
        SELECT left(coalesce(v.build, ''), 7) AS k, count(*) AS n, count(DISTINCT v.person_id) AS a, min(v.started_at) AS t,
               count(DISTINCT v.person_id) FILTER (WHERE EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = v.id AND {EventTime} AND e.name = 'error'{InRace}))::float8 / count(DISTINCT v.person_id) AS b
        FROM analytics_visits v WHERE {VisitWhere} GROUP BY 1 ORDER BY 4 DESC LIMIT 10
        """);

    /// <summary>Per browser (k) and system (k2): n visits, a share with a script error, b people.</summary>
    public Task<List<Cut>> Browsers(KartDb db) => Cuts(db, $"""
        SELECT coalesce(v.browser, '') AS k, coalesce(v.platform, '') AS k2, count(*) AS n,
               count(DISTINCT v.person_id) FILTER (WHERE EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = v.id AND {EventTime} AND e.name = 'error'{InRace}))::float8 / count(DISTINCT v.person_id) AS a, count(DISTINCT v.person_id) AS b
        FROM analytics_visits v WHERE {VisitWhere} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 12
        """);

    /// <summary>Files the game asked for and did not get. k the file, n times, a people, t the latest.</summary>
    public Task<List<Cut>> LoadFails(KartDb db) => Cuts(db, $"""
        SELECT left(coalesce(e.props->>'src', ''), 120) AS k, count(*) AS n, count(DISTINCT v.person_id) AS a, max(e.at) AS t
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name = 'load_fail'{InRace}
        GROUP BY 1 ORDER BY 2 DESC LIMIT 10
        """);

#pragma warning restore EF1002
}
