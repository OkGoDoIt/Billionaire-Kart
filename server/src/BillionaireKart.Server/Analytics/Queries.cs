using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace BillionaireKart.Server.Analytics;

/// <summary>One way of cutting the data. A dimension describes either a race (track, racer, controls) or the visit
/// it happened in (device, browser, how the visitor arrived). <paramref name="Sql"/> is its value in a query whose
/// visits are <c>v</c> and whose races are <c>r</c>; it is one of the constants below, never input.</summary>
public sealed record Dimension(string Key, string Label, bool OfRace, string Sql, Func<string, string>? Name = null, string Empty = "Not recorded", string? Picture = null)
{
    public string NameOf(string value) => value.Length == 0 ? Empty : Name?.Invoke(value) ?? value;

    /// <summary>The longest value a dimension has: a city with its region and country.</summary>
    public const int MaxValue = 200;

    // Older race starts have no field or human count. Only exclude races known to have no AI.
    internal const string WithAi = "r.mode <> 'timetrial' AND coalesce(r.field > r.humans, true)";

    // A race can move to a TV or back while it is driven. Any of its events that says so counts, as long as it is within the period.
    // Only a visit that says that the game has been on a TV has such events. Asking it first spares a look through all the others.
    internal const string OnTv = """
        (v.context->>'tv' = 'true' AND EXISTS (SELECT 1 FROM analytics_events t WHERE t.visit_id = r.visit_id AND t.at < @to AND t.props->>'tv' = 'true'
            AND (t.seq = r.seq OR (t.name IN ('race_progress', 'lap', 'race_end') AND analytics_num(t.props->'race') = r.race_no))))
        """;

    // "1.0.0 (3090)". The number in brackets tells one build of an app from the next. An app whose game does not say it has the version alone.
    internal const string AppVersion = "left(v.context->>'app_version' || coalesce(' (' || (v.context->>'app_build') || ')', ''), 24)";

    // Apple uses the same store identifier for TestFlight and store builds. Only the native
    // installer marker distinguishes TestFlight. Older builds have none, and the Mac app got it later than iOS.
    static string TestFlight(string alias) => $"""
        {alias}.browser = 'app' AND {alias}.context->>'app' IN ('ios', 'ipados', 'macos')
        AND {alias}.context->>'app_store' = 'appstore' AND {alias}.context->'hw'->>'installer' = 'testflight'
        """;

    static string Via(string alias) => $"""
        CASE WHEN {TestFlight(alias)} THEN 'testflight'
             WHEN {alias}.browser = 'app' THEN CASE {alias}.context->>'app_store'
                 WHEN 'appstore' THEN 'apple' WHEN 'play' THEN 'play' WHEN 'steam' THEN 'steam'
                 WHEN 'direct' THEN 'direct' WHEN 'amazon' THEN 'amazon' WHEN 'dev' THEN 'dev' ELSE 'other' END
             WHEN {alias}.standalone THEN 'webapp' ELSE 'browser' END
        """;

    // Include website-only arrivals when determining where someone was first seen.
    static string FirstVisit(string field) => $"""
        (SELECT {field} FROM analytics_visits prior
         WHERE prior.person_id = v.person_id AND NOT prior.automated AND prior.started_at < @to
         ORDER BY prior.started_at, prior.id LIMIT 1)
        """;

    static string Week(string alias) => $"to_char(date_trunc('week', {alias}.started_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD')";

    static string Route(string v) => v switch
    {
        "testflight" => "TestFlight", "apple" => "Apple app (source unknown)", "browser" => "Browser", "webapp" => "Web app",
        "play" => "Google Play", "amazon" => "Amazon Appstore", "steam" => "Steam", "direct" => "A download",
        "dev" => "A test build", "other" => "Other app", _ => v,
    };

    public static readonly IReadOnlyList<Dimension> All =
    [
        new("track", "Track", true, "r.track", Names.Track, Picture: "tracks"),
        new("racer", "Racer", true, "r.racer", Names.Racer, Picture: "portraits"),
        new("mode", "Mode", true, "r.mode", v => v switch { "race" => "Single race", "cup" => "Cup", "timetrial" => "Time Trial", _ => v }),
        new("online", "Online", true, "r.online", v => v == "yes" ? "Online" : "On this device"),
        new("cc", "Engine class", true, "r.cc", v => v + "cc"),
        new("level", "AI skill", true, $"CASE WHEN {WithAi} THEN r.level END", v => v switch { "easy" => "Relaxed", "normal" => "Competitive", "hard" => "Ruthless", _ => v }),
        new("players", "Players", true, "r.players", v => v == "1" ? "1 player" : v + " players"),
        new("controls", "Controls", true, "r.controls", v => v switch { "touch" => "Touch screen", "keyboard" => "Keyboard", "pad" => "Controller", "phone" => "Phone", _ => v }),
        new("ontv", "On a TV", true, $"CASE WHEN {OnTv} THEN 'yes' ELSE 'no' END", v => v == "yes" ? "On a TV" : "Not on a TV"),
        new("via", "Played via", false, Via("v"), Route),
        // Use the person's whole recorded history up to the end of each period, independent
        // of the other filters. A prior-period figure must not include a later beta signup.
        new("firstvia", "First seen via", false, FirstVisit(Via("prior")), Route),
        new("firstchannel", "First arrival", false, FirstVisit("prior.channel"), Channel),
        new("firstcampaign", "First campaign", false, FirstVisit("prior.utm_campaign"), Empty: "No campaign"),
        new("firstweek", "Week first seen", false, FirstVisit(Week("prior"))),
        new("week", "Visit week", false, Week("v")),
        new("tester", "TestFlight history", false, $"""
            CASE WHEN EXISTS (SELECT 1 FROM analytics_visits prior WHERE prior.person_id = v.person_id
                AND NOT prior.automated AND prior.started_at < @to AND {TestFlight("prior")})
                THEN 'yes' ELSE 'no' END
            """, v => v == "yes" ? "Used TestFlight" : "No recorded TestFlight visit"),
        new("device", "Device", false, "v.device", v => v switch { "phone" => "Phone", "tablet" => "Tablet", "desktop" => "Computer", "tv" => "TV", "handheld" => "Handheld", _ => v }),
        new("system", "System", false, "v.platform", v => v switch { "ios" => "iPhone or iPad", "android" => "Android", "desktop" => "Computer", _ => v }),
        new("model", "Model", false, "v.model"),
        new("os", "System version", false, "v.system"),
        new("connection", "Connection", false, "v.connection", v => v switch { "wifi" => "Wi-Fi", "cellular" => "Mobile data", "wired" => "Wired", "cellular?" => "Probably mobile data", _ => v }, Empty: "The browser does not say"),
        new("provider", "Internet provider", false, "v.provider", Empty: "Not known"),
        new("browser", "Browser", false, "v.browser", v => v switch { "chrome" => "Chrome", "safari" => "Safari", "firefox" => "Firefox", "edge" => "Edge", "inapp" => "Inside another app", "other" => "Another browser", "app" => "The app", _ => v }),
        new("installed", "Installed", false, "CASE WHEN v.browser = 'app' THEN 'app' WHEN v.standalone THEN 'yes' ELSE 'no' END", v => v switch { "app" => "The app", "yes" => "Installed from the browser", _ => "Browser" }),
        // what the native apps add to their visits (src/platform/, P.context()): which app, and where it came from
        new("app", "App", false, "v.context->>'app'", v => v switch { "ios" => "iPhone", "ipados" => "iPad", "android" => "Android", "windows" => "Windows", "macos" => "Mac", "linux" => "Linux", _ => v }, Empty: "Not the app"),
        new("store", "App from", false, "v.context->>'app_store'", v => v switch { "appstore" => "Apple (including TestFlight)", _ => Route(v) }, Empty: "Not the app"),
        new("appversion", "App version", false, AppVersion),
        new("visitor", "New or returning", false, "CASE WHEN v.back THEN 'back' ELSE 'new' END", v => v == "back" ? "Returning" : "New"),
        new("arrived", "Arrived by", false, "v.channel", Channel),
        new("firstpage", "First stop", false, Entrance.FirstStop, Entrance.Name),
        new("entry", "First Play link", false, "v.context->'entry'->>'kind'", v => v switch
        {
            "directory" or "quiz" or "license" or "support" or "bench" or "tvguide" or "download" => Entrance.Name(v),
            "racer" => "Racer card", "track" => "Track card", "guide" => "Track guide", "hero" => "Play at the top",
            "bar" => "Play in the bar", "end" => "Play at the bottom", "friends" => "Race with friends",
            "find" => "Find a race", "install" => "Add to Home Screen", _ => v,
        }),
        new("entrytrack", "Starting track", false, "v.context->'entry'->>'track'", Names.Track, Picture: "tracks"),
        new("entryracer", "Racer card", false, "v.context->'entry'->>'racer'", Names.Racer, Picture: "portraits"),
        new("from", "Sent by", false, "v.source", Empty: "Nothing said who"),
        new("country", "Country", false, "v.country", v => $"{Countries.Flag(v)} {Countries.Name(v)}", Empty: "Unknown"),
        new("region", "State or region", false, "CASE WHEN v.region IS NOT NULL THEN concat_ws('|', v.region, v.country) END", Countries.Place, Empty: "Not known"),
        new("city", "City", false, "CASE WHEN v.city IS NOT NULL THEN concat_ws('|', v.city, v.region, v.country) END", Countries.Place, Empty: "Not known"),
        new("campaign", "Campaign", false, "v.utm_campaign", Empty: "No campaign"),
        new("language", "Language", false, "v.language"),
        new("quality", "Picture quality", false, "v.context->>'quality'", v => v.Length > 0 ? char.ToUpperInvariant(v[0]) + v[1..] : v),
        new("version", "Version", false, "left(v.build, 7)", Empty: "Not the live site"),
    ];

    public static readonly IReadOnlyDictionary<string, Dimension> ByKey = All.ToDictionary(d => d.Key);

    /// <summary>The kinds of arrival (the database's analytics_channel function), in words.</summary>
    public static string Channel(string v) => v switch
    {
        "invite" => "A room link",
        "share" => "A shared result",
        "friend" => "A friend’s copy of the address",
        "pad" => "A phone used as a controller",
        "resume" => "Back to an open game",
        "campaign" => "A tagged link",
        "page" => "A track’s page",
        "search" => "A search engine",
        "social" => "Social media",
        "chat" => "A chat or email",
        "assistant" => "An AI assistant",
        "portal" => "A games site",
        "site" => "Another site",
        "app" => "The installed game",
        "direct" => "Typed, bookmarked, or unknown",
        _ => v,
    };
}

/// <summary>The figures for one group of visits and races: the whole slice, or one value of a dimension.</summary>
public sealed class Figures
{
    public string Value { get; set; } = "";
    public int Visits { get; set; }
    /// <summary>Distinct people who opened the game, including those who stayed in the menus.</summary>
    public int People { get; set; }
    /// <summary>Distinct people who started a matching race during the span, even on an earlier visit.</summary>
    public int PeopleRacing { get; set; }
    /// <summary>People already known on their first matching visit.</summary>
    public int Returning { get; set; }
    public double MedianSeconds { get; set; }
    public int Races { get; set; }
    public int Finished { get; set; }
    public int Quit { get; set; }
    public int Restarted { get; set; }
    /// <summary>Finished races with a place (not time trials).</summary>
    public int Placed { get; set; }
    public int Wins { get; set; }
    public double? Place { get; set; }
    public double? RaceSeconds { get; set; }
    public double? Rescues { get; set; }
    public double? Fps { get; set; }

    public double? FinishRate => Races > 0 ? (double)Finished / Races : null;
    public double? QuitRate => Races > 0 ? (double)Quit / Races : null;
    public double? WinRate => Placed > 0 ? (double)Wins / Placed : null;
}

public sealed class Bucket
{
    public DateTimeOffset At { get; set; }
    public int PeopleRacing { get; set; }
    /// <summary>People on their first visit.</summary>
    public int NewPeople { get; set; }
    public int Visits { get; set; }
    public double MedianSeconds { get; set; }
    public int Races { get; set; }
    public int Finished { get; set; }
}

public sealed record Funnel(int People = 0, int Loaded = 0, int Menu = 0, int Started = 0, int Finished = 0, int Twice = 0);
public sealed class Tally { public int Key { get; set; } public int N { get; set; } }
public sealed class ErrorRow
{
    public string Message { get; set; } = ""; public string Where { get; set; } = "";
    public int Times { get; set; } public int Visits { get; set; } public int People { get; set; }
    public DateTimeOffset First { get; set; } public DateTimeOffset Last { get; set; }
    public string Builds { get; set; } = ""; public string Browsers { get; set; } = "";
}

/// <summary>One row of a report: up to three names, a count, and whatever figures the report gives it (each report
/// says what its letters mean). One shape for every report keeps the many small questions small.</summary>
public sealed class Cut
{
    public string K { get; set; } = ""; public string K2 { get; set; } = ""; public string K3 { get; set; } = "";
    public double N { get; set; }
    public double? A { get; set; } public double? B { get; set; } public double? C { get; set; } public double? D { get; set; }
    public double? E { get; set; } public double? F { get; set; } public double? G { get; set; } public double? H { get; set; }
    public DateTimeOffset? T { get; set; }
    public int Count => (int)Math.Round(N);
}
public sealed class RacedTrack { public Guid VisitId { get; set; } public string? Track { get; set; } }

/// <summary>
/// A slice of the analytics: a span of time and a filter per chosen dimension. Everything the Analytics page shows is
/// a question asked of one slice, so its figures always agree with each other. Automated visits are never in a slice.
/// A filter on a race dimension keeps the races that match and the visits that had one.
/// </summary>
public sealed partial class Slice(DateTimeOffset from, DateTimeOffset to, IReadOnlyDictionary<string, string> filters)
{
    public DateTimeOffset From { get; } = from;
    public DateTimeOffset To { get; } = to;
    public IReadOnlyDictionary<string, string> Filters { get; } = filters;
    public bool HasRaceFilter => Filters.Keys.Any(k => Dimension.ByKey[k].OfRace);

    /// <summary>The same filters over another span.</summary>
    public Slice Over(DateTimeOffset from, DateTimeOffset to) => new(from, to, Filters);

    IEnumerable<(Dimension Dim, string Param)> Chosen(bool ofRace) =>
        Filters.Keys.Order().Select((k, i) => (Dim: Dimension.ByKey[k], Param: "@f" + i)).Where(x => x.Dim.OfRace == ofRace);

    string RaceFilters => string.Concat(Chosen(true).Select(x => $" AND coalesce({x.Dim.Sql}, '') = {x.Param}"));
    string VisitFilters => string.Concat(Chosen(false).Select(x => $" AND coalesce({x.Dim.Sql}, '') = {x.Param}"));

    // The visit is the source of identity and test status. Bound each fact by its own timestamp.
    const string EventTime = "e.at >= @from AND e.at < @to";
    const string RaceTime = "r.at >= @from AND r.at < @to";
    string ArrivalMatch => $"NOT v.automated{VisitFilters}" +
        (HasRaceFilter ? $" AND EXISTS (SELECT 1 FROM analytics_races r WHERE r.visit_id = v.id AND {RaceTime}{RaceFilters})" : "");
    string VisitMatch => $"v.opened AND {ArrivalMatch}";
    string ArrivalWhere => $"v.started_at >= @from AND v.started_at < @to AND {ArrivalMatch}";
    string EventWhere => $"{EventTime} AND {VisitMatch}";

    /// <summary>Which visits (alias v) are in the slice.</summary>
    string VisitWhere => $"v.started_at >= @from AND v.started_at < @to AND {VisitMatch}";

    /// <summary>Which races (alias r, joined to their visit v) are in the slice.</summary>
    internal string RaceWhere => $"NOT v.automated AND v.opened AND {RaceTime}{VisitFilters}{RaceFilters}";

#pragma warning disable EF1002 // every interpolated piece is one of this class's own constants; values travel as parameters
    /// <summary>The rows of any query whose columns are named k, k2, k3, n, a to h, and t (whichever it has), in its order.</summary>
    Task<List<Cut>> Cuts(KartDb db, string sql, params NpgsqlParameter[] more) => db.Database.SqlQueryRaw<Cut>($"""
        SELECT coalesce(j->>'k', '') AS "K", coalesce(j->>'k2', '') AS "K2", coalesce(j->>'k3', '') AS "K3", coalesce((j->>'n')::float8, 0) AS "N",
               (j->>'a')::float8 AS "A", (j->>'b')::float8 AS "B", (j->>'c')::float8 AS "C", (j->>'d')::float8 AS "D",
               (j->>'e')::float8 AS "E", (j->>'f')::float8 AS "F", (j->>'g')::float8 AS "G", (j->>'h')::float8 AS "H", (j->>'t')::timestamptz AS "T"
        FROM (SELECT to_jsonb(q) AS j, row_number() OVER () AS o FROM ({sql}) q) x ORDER BY o
        """, Params(more)).ToListAsync();

    async Task<Cut> One(KartDb db, string sql, params NpgsqlParameter[] more) => (await Cuts(db, sql, more)).FirstOrDefault() ?? new Cut();
#pragma warning restore EF1002

    // A start belongs to this period even when its finish is in the next. The
    // analytics_races view knows the eventual result, which must not leak back.
    const string RaceFrom = """
        (SELECT visit_id, seq, at, track, mode, online, cc, level, players, racer, controls, laps,
                race_no, career, humans, field, room,
                CASE WHEN ended_at >= @to THEN 'pending' ELSE outcome END AS outcome,
                CASE WHEN ended_at < @to THEN place END AS place,
                CASE WHEN ended_at < @to THEN seconds END AS seconds,
                CASE WHEN ended_at < @to THEN progress END AS progress,
                CASE WHEN ended_at < @to THEN rescues END AS rescues,
                CASE WHEN ended_at < @to THEN walls END AS walls,
                CASE WHEN ended_at < @to THEN fps END AS fps,
                CASE WHEN ended_at < @to THEN gap END AS gap,
                CASE WHEN ended_at < @to THEN slow END AS slow,
                CASE WHEN ended_at < @to THEN quality END AS quality,
                CASE WHEN ended_at < @to THEN detail END AS detail
         FROM analytics_races) r JOIN analytics_visits v ON v.id = r.visit_id
        """;

    /// <summary>Fresh parameters for one command (a parameter cannot be shared between commands).</summary>
    object[] Params(params NpgsqlParameter[] more) =>
    [
        new NpgsqlParameter("from", From), new NpgsqlParameter("to", To),
        .. Filters.Keys.Order().Select((k, i) => new NpgsqlParameter("f" + i, Filters[k])),
        .. more,
    ];

#pragma warning disable EF1002 // every interpolated piece is one of this file's own constants; values travel as parameters

    /// <summary>The slice's figures, as one row.</summary>
    public async Task<Figures> Totals(KartDb db) => (await Rows(db, null)).FirstOrDefault() ?? new Figures();

    /// <summary>The slice cut by one dimension: a row of figures per value.</summary>
    public Task<List<Figures>> By(KartDb db, Dimension dim) => Rows(db, dim);

    Task<List<Figures>> Rows(KartDb db, Dimension? dim)
    {
        string key = dim == null ? "''" : $"left(coalesce({dim.Sql}, ''), {Dimension.MaxValue})";
        const string back = "v.back";
        // a race dimension's visits are the visits its races happened in; a visit dimension's races are its visits' races
        string sets = dim?.OfRace == true
            ? $"""
               rs AS (SELECT {key} AS k, r.visit_id, v.person_id, r.outcome, r.mode, r.place, r.seconds, r.rescues, r.fps, v.active_seconds, {back} AS back FROM {RaceFrom} WHERE {RaceWhere}),
               vs AS (SELECT DISTINCT k, visit_id, person_id, active_seconds, back FROM rs)
               """
            : $"""
               vs AS (SELECT {key} AS k, v.id AS visit_id, v.person_id, v.active_seconds, {back} AS back FROM analytics_visits v WHERE {VisitWhere}),
               rs AS (SELECT {key} AS k, v.person_id, r.outcome, r.mode, r.place, r.seconds, r.rescues, r.fps FROM {RaceFrom} WHERE {RaceWhere})
               """;
        return db.Database.SqlQueryRaw<Figures>($"""
            WITH {sets}
            SELECT coalesce(a.k, b.k) AS "Value",
                   coalesce(a.visits, 0)::int AS "Visits", coalesce(a.people, 0)::int AS "People", coalesce(a.back, 0)::int AS "Returning", coalesce(a.median, 0)::float8 AS "MedianSeconds",
                   coalesce(b.people, 0)::int AS "PeopleRacing", coalesce(b.races, 0)::int AS "Races", coalesce(b.finished, 0)::int AS "Finished", coalesce(b.quit, 0)::int AS "Quit", coalesce(b.restarted, 0)::int AS "Restarted",
                   coalesce(b.placed, 0)::int AS "Placed", coalesce(b.wins, 0)::int AS "Wins", b.place::float8 AS "Place", b.seconds::float8 AS "RaceSeconds", b.rescues::float8 AS "Rescues", b.fps::float8 AS "Fps"
            FROM (SELECT k, count(*) AS visits, count(DISTINCT person_id) AS people, count(DISTINCT person_id) - count(DISTINCT person_id) FILTER (WHERE NOT back) AS back,
                         percentile_cont(0.5) WITHIN GROUP (ORDER BY active_seconds) AS median
                  FROM vs GROUP BY k) a
            FULL JOIN (SELECT k, count(DISTINCT person_id) AS people, count(*) AS races,
                         count(*) FILTER (WHERE outcome = 'finished') AS finished, count(*) FILTER (WHERE outcome = 'quit') AS quit, count(*) FILTER (WHERE outcome = 'restart') AS restarted,
                         count(*) FILTER (WHERE outcome = 'finished' AND mode <> 'timetrial' AND place IS NOT NULL) AS placed,
                         count(*) FILTER (WHERE outcome = 'finished' AND mode <> 'timetrial' AND place = 1) AS wins,
                         avg(place) FILTER (WHERE outcome = 'finished' AND mode <> 'timetrial') AS place,
                         percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) FILTER (WHERE outcome = 'finished') AS seconds,
                         avg(rescues) AS rescues, avg(fps) AS fps
                  FROM rs GROUP BY k) b ON a.k = b.k
            ORDER BY coalesce(b.races, 0) DESC, coalesce(a.visits, 0) DESC, 1
            LIMIT 60
            """, Params()).ToListAsync();
    }

    /// <summary>The slice through time: one row per step from its start, empty steps included. Steps are counted in
    /// seconds, so a day is always 24 hours whatever time zone the database session is in.</summary>
    public Task<List<Bucket>> Series(KartDb db, TimeSpan step) => db.Database.SqlQueryRaw<Bucket>($"""
        WITH steps AS (SELECT @from + make_interval(secs => n * @step) AS d FROM generate_series(0, ceil(extract(epoch FROM @to - @from) / @step)::int - 1) AS n),
             vs AS (SELECT date_bin(make_interval(secs => @step), v.started_at, @from) AS d, count(*) AS visits,
                           count(DISTINCT v.person_id) FILTER (WHERE NOT v.back) AS fresh,
                           percentile_cont(0.5) WITHIN GROUP (ORDER BY v.active_seconds) AS median
                    FROM analytics_visits v WHERE {VisitWhere} GROUP BY 1),
             rs AS (SELECT date_bin(make_interval(secs => @step), r.at, @from) AS d, count(DISTINCT v.person_id) AS people, count(*) AS races, count(*) FILTER (WHERE r.outcome = 'finished') AS finished
                    FROM {RaceFrom} WHERE {RaceWhere} GROUP BY 1)
        SELECT steps.d AS "At", coalesce(rs.people, 0)::int AS "PeopleRacing", coalesce(vs.fresh, 0)::int AS "NewPeople", coalesce(vs.visits, 0)::int AS "Visits",
               coalesce(vs.median, 0)::float8 AS "MedianSeconds", coalesce(rs.races, 0)::int AS "Races", coalesce(rs.finished, 0)::int AS "Finished"
        FROM steps LEFT JOIN vs ON vs.d = steps.d LEFT JOIN rs ON rs.d = steps.d
        ORDER BY 1
        """, Params(new NpgsqlParameter("step", step.TotalSeconds))).ToListAsync();

    // Use the very same ordered steps as Journeys. Overview starts with a game open,
    // while Journeys can also start from the website.
    public async Task<Funnel> Funnel(KartDb db, bool newOnly = false)
    {
        var steps = Moment.Ready[0].Steps.Split(',').Select(k => Moment.ByKey[k]).ToList();
        var rows = await FunnelSteps(db, steps, true, gameOnly: true, newOnly: newOnly);
        int N(string key) => rows.FirstOrDefault(r => r.K == key)?.Count ?? 0;
        return new(N("0"), N("1"), N("2"), N("3"), N("4"), N("5"));
    }

    /// <summary>Races the player gave up on (quit or restarted), by how far through the race they were, in <paramref name="parts"/> equal parts (1 is the first).</summary>
    public Task<List<Tally>> GaveUpAt(KartDb db, int parts) => db.Database.SqlQueryRaw<Tally>($"""
        SELECT least(@parts, width_bucket(r.progress, 0, 1, @parts))::int AS "Key", count(*)::int AS "N"
        FROM {RaceFrom} WHERE {RaceWhere} AND r.outcome IN ('quit', 'restart') AND r.progress >= 0 AND r.progress <= 1
        GROUP BY 1
        """, Params(new NpgsqlParameter("parts", parts))).ToListAsync();

    /// <summary>Finished races by the place the player took, first to eighth.</summary>
    public Task<List<Tally>> Places(KartDb db) => db.Database.SqlQueryRaw<Tally>($"""
        SELECT r.place::int AS "Key", count(*)::int AS "N"
        FROM {RaceFrom} WHERE {RaceWhere} AND r.outcome = 'finished' AND r.mode <> 'timetrial' AND r.place BETWEEN 1 AND 8
        GROUP BY 1
        """, Params()).ToListAsync();

    /// <summary>The laps of the slice's races (the most common count), for marking a race's parts.</summary>
    public async Task<int> Laps(KartDb db) => (await db.Database.SqlQueryRaw<Tally>($"""
        SELECT r.laps::int AS "Key", count(*)::int AS "N"
        FROM {RaceFrom} WHERE {RaceWhere} AND r.laps BETWEEN 1 AND 20
        GROUP BY 1 ORDER BY 2 DESC LIMIT 1
        """, Params()).ToListAsync()).FirstOrDefault()?.Key ?? 3;

    /// <summary>Script errors, the same message from the same place as one row: how many it reached, since when, and on what.</summary>
    public Task<List<ErrorRow>> Errors(KartDb db, int limit = 12) => db.Database.SqlQueryRaw<ErrorRow>($"""
        SELECT left(coalesce(e.props->>'message', ''), 200) AS "Message", left(coalesce(e.props->>'where', ''), 80) AS "Where",
               count(*)::int AS "Times", count(DISTINCT e.visit_id)::int AS "Visits", count(DISTINCT v.person_id)::int AS "People",
               min(e.at) AS "First", max(e.at) AS "Last",
               coalesce(string_agg(DISTINCT left(v.build, 7), ', '), '') AS "Builds",
               coalesce(string_agg(DISTINCT v.browser, ','), '') AS "Browsers"
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
        WHERE {EventWhere} AND e.name = 'error'
        GROUP BY 1, 2 ORDER BY 3 DESC, 7 DESC LIMIT {limit}
        """, Params()).ToListAsync();

    /// <summary>The slice's latest visits.</summary>
    public Task<List<AnalyticsVisit>> Latest(KartDb db, int count) => db.AnalyticsVisits.FromSqlRaw($"""
        SELECT v.* FROM analytics_visits v WHERE {VisitWhere} ORDER BY v.last_seen_at DESC LIMIT {count}
        """, Params()).AsNoTracking().ToListAsync();

    public IQueryable<AnalyticsVisit> MatchingVisits(KartDb db) => db.AnalyticsVisits
        .FromSqlRaw($"SELECT v.* FROM analytics_visits v WHERE {ArrivalMatch}", Params()).AsNoTracking();

    /// <summary>The tracks each of these visits raced, in order.</summary>
    public async Task<ILookup<Guid, string>> TracksRaced(KartDb db, IReadOnlyCollection<Guid> visits)
    {
        if (visits.Count == 0) return Array.Empty<RacedTrack>().ToLookup(r => r.VisitId, r => "");
        var ids = visits.ToArray();
        var rows = await db.Database.SqlQueryRaw<RacedTrack>($"""
            SELECT r.visit_id AS "VisitId", r.track AS "Track" FROM {RaceFrom} WHERE {RaceWhere} AND r.visit_id = ANY(@ids) ORDER BY r.visit_id, r.seq
            """, Params(new NpgsqlParameter("ids", ids))).ToListAsync();
        return rows.Where(r => !string.IsNullOrEmpty(r.Track)).ToLookup(r => r.VisitId, r => r.Track!);
    }
#pragma warning restore EF1002
}
