using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>What the game and its apps say about a TV (docs/analytics.md): fixed codes and sizes, never a TV's name. In words here,
/// for the reports, the problems, and a visit's story. A code from an app that sends none is never guessed.</summary>
public static class TvWords
{
    public const string Unknown = "Not reported";
    static HashSet<string> Codes(string codes) => new(codes.Split(' '), StringComparer.Ordinal);

    public static readonly HashSet<string> Links = Codes("cable airplay miracast cast other");
    public static readonly HashSet<string> Reasons = Codes("no_scene no_window no_move controller gone not_ready unknown play_here game lost closed background page_ended");
    public static readonly HashSet<string> Choices = Codes("handset pad friends here keep help controllers");
    public static readonly HashSet<string> Steps = Codes("found gone resized asked auto ready opening open moved home front behind timeout refused controller page_ended");

    public static string Link(string? v) => v switch { "cable" => "Cable", "airplay" => "AirPlay", "miracast" => "Miracast", "cast" => "Google Cast", "other" => "Other connection", _ => Unknown };

    /// <summary>The apps wait at most this long for the phone's controller (Android: 12 seconds to get ready, 20 for its first buttons).
    /// One that fails later had worked: the move was fine, and the game was thrown off the TV.</summary>
    public const int ControllerMs = 35_000;
    public static bool Broke(string? why, double? ms) => why == "controller" && ms > ControllerMs;

    public static string Device(string? app) => app switch { null => "device", "ipados" => "iPad", _ => "phone" };

    /// <summary>Why the game did not get onto the TV, to follow a colon.</summary>
    public static string Failure(string? why, string? app = null)
    {
        string device = Device(app);
        return why switch
        {
            "no_scene" => $"the {device} offered no second screen in time",
            "no_window" => $"the {device} refused to show the game there",
            "no_move" => "the game could not be put there",
            "controller" => $"the {device}’s controller did not work",
            "gone" => "the TV went away",
            "not_ready" => "no TV was ready, or the game was still loading",
            _ => "the app gave no reason",
        };
    }

    /// <summary>How a time on the TV ended.</summary>
    public static string Ending(string? why) => why switch
    {
        "play_here" => "Brought back with Play here", "game" => "The game brought it back", "lost" => "The TV was disconnected", "closed" => "The system took the game off the TV", "controller" => "The controller stopped working",
        "background" => "The app was put away", "page_ended" => "The game was closed or loaded again", _ => Unknown,
    };

    /// <summary>One step of the app's way to the TV and back.</summary>
    public static string Step(string code) => code switch
    {
        "found" => "A TV was there", "gone" => "The TV went away", "resized" => "The TV changed its size",
        "asked" => "The player asked for the TV", "auto" => "The app began to move the game by itself",
        "ready" => "The controller was up", "opening" => "Asked the system for the TV’s screen", "open" => "The TV’s screen was open",
        "moved" => "The game was on the TV", "home" => "The game was back on the device",
        "front" => "The app came to the front", "behind" => "The app went behind another one",
        "timeout" => "The time to wait was over", "refused" => "The system refused", "controller" => "The controller failed", "page_ended" => "The page ended",
        _ => code,
    };

    /// <summary>"1920 × 1080 · 60 Hz · AirPlay", with only what is known; empty when nothing is.</summary>
    public static string Screen(double? w, double? h, double? hz, string? link) => string.Join(" · ", new[]
    {
        w > 0 && h > 0 ? $"{w:0} × {h:0}" : null, hz > 0 ? $"{hz:0} Hz" : null, link is { Length: > 0 } ? Link(link) : null,
    }.Where(x => x != null));

    /// <summary>What a guide's reader did there (guide_close's <c>did</c>).</summary>
    public static string Did(string v) => v switch
    {
        "moved" => "Moved the game to the TV", "add_players" => "Added players", "join" => "Went to join a race", "pair" => "Went to pair a phone", "controllers" => "Went to the controllers",
        "none" or "" => "Closed it", _ => v.Replace('_', ' '),
    };

    /// <summary>A choice in the guide's "TV connected" panel (tv_choice's <c>to</c>).</summary>
    public static string Choice(string v) => v switch
    {
        "handset" => "Phone as controller", "pad" => "Gamepad", "friends" => "With friends or Play together", "here" => "Play here", "keep" => "Keep mirroring or Keep playing on TV",
        "help" => "Need help?", "controllers" => "Controllers", "" => Unknown, _ => v,
    };

    public static string Tab(string v) => v switch
    {
        "airplay" => "Wireless", "hdmi" => "HDMI", "help" => "Help", "disconnect" => "Disconnecting", "ready" => "TV connected",
        "friends" => "Friends", "pads" => "Gamepads", "pair" => "Phone", "" => Unknown, _ => v,
    };
}

/// <summary>The website's TV and download guides (guide_choice and command_copy), by the names on their pages.</summary>
public static class GuideWords
{
    /// <summary>Where an app was offered (app_offer's <c>on</c>).</summary>
    public static string Offer(string on) => on switch { "results" => "After a race", "sheet" => "Get the App", "menu" => "Main menu", "howto" => "How to Play", "options" => "Options", _ => Pages.Admin.AnalyticsModel.Title(on) };
    /// <summary>What was pressed there (its <c>kind</c>).</summary>
    public static string Offered(string? kind) => kind switch { "download" => "The download", "testflight" => "TestFlight", "homescreen" => "Add to Home Screen", "install" => "Install web app", _ => "The offer of the app" };

    public static string Page(string page) => page switch { "tv" => "TV guide", "linux" => "Linux", "windows" => "Windows", "android" => "Android", "ios" => "iPhone and iPad", "mac" => "Mac", "steam" => "Steam Deck", _ => Pages.Admin.AnalyticsModel.Title(page) };

    /// <summary>A choice in a guide on the website, by what its page calls it. The rest read well as they are.</summary>
    public static string Choice(string page, string choice) => (page, choice) switch
    {
        ("android", "primary") => "Download APK", ("ios", "primary") => "Install with TestFlight", ("ios", "webApp") => "Add to Home Screen",
        ("mac", "direct") => "Download for Mac", ("mac", "apple") => "Get it from Apple", ("windows", "direct") => "Download EXE", ("mac" or "steam", "webapp") or ("windows" or "linux", "web") => "Install web app", ("steam", "linux") => "Download for Linux",
        ("tv", "app-controller") => "The app as controller", ("tv", "phone-controller") => "A phone as controller", ("linux", "deb") => ".deb", ("linux", "folder") => "Portable folder", _ => Pages.Admin.AnalyticsModel.Title(choice),
    };
    /// <summary>How far they got in it, or for which device.</summary>
    public static string Step(string step) => step switch
    {
        "x64" => "Downloaded for x64", "arm64" => "Downloaded for ARM", "universal" => "Downloaded for both", "download" or "apkFile" => "Downloaded",
        "ios" => "iPhone and iPad", "android" => "Android", "mac" => "Mac", "chrome" => "Chrome", "computer" => "Computer",
        "permission" => "Got to the permission", "install" => "Got to the installation", "settings" => "Asked for the settings", "manual" => "Can’t find the switch", "consent" => "Saw a question to agree to",
        "blocked" => "Blocked by Samsung", "scan" => "Saw a scan", "send" => "Saw a question to send it", "identity" => "Unverified developer", "harmful" => "App blocked", "managed" => "Managed device", _ => Pages.Admin.AnalyticsModel.Title(step),
    };
}

/// <summary>Something that went wrong with or on a TV: one reason in one app.</summary>
public sealed class TvTrouble
{
    /// <summary>"fail" (the game did not get there), "off" (it was thrown off the TV), "drops" (disconnected three times), or "other" (any other problem while on the TV).</summary>
    public string Kind { get; set; } = "";
    /// <summary>The reason's code; for "other", the problem's own title.</summary>
    public string Why { get; set; } = "";
    public string App { get; set; } = "";
    public int Times { get; set; }
    public int People { get; set; }
    /// <summary>The connection of each time, empty where none was reported.</summary>
    public string[] Links { get; set; } = [];
    /// <summary>The latest times it happened, and their visits.</summary>
    public Guid[] Visits { get; set; } = [];
    public DateTimeOffset[] Ats { get; set; } = [];
    public long? ProblemId { get; set; }
    public string? Status { get; set; }
}

/// <summary>A sign that people are confused: how often, of how many chances, and the latest times it was seen.</summary>
public sealed class TvSign
{
    /// <summary>Empty for all signs together.</summary>
    public string Key { get; set; } = "";
    public int Times { get; set; }
    public int Of { get; set; }
    public int People { get; set; }
    public double? Seconds { get; set; }
    /// <summary>Where it was seen most: the screen that waited, or how the TV was connected.</summary>
    public string? Mostly { get; set; }
    public Guid[] Visits { get; set; } = [];
    public DateTimeOffset[] Ats { get; set; } = [];
}

/// <summary>One time the game was on a TV, from its arrival there to its way back.</summary>
public sealed class TvStay
{
    public Guid VisitId { get; set; }
    public DateTimeOffset At { get; set; }
    public string? App { get; set; }
    public string? Model { get; set; }
    public string? System { get; set; }
    public string? Link { get; set; }
    public double? W { get; set; }
    public double? H { get; set; }
    public double Seconds { get; set; }
    public int Races { get; set; }
    /// <summary>The way back was recorded. Without it, the last batch never came.</summary>
    public bool Ended { get; set; }
    public string? Why { get; set; }
    /// <summary>A race was under way when it ended.</summary>
    public bool Racing { get; set; }
    /// <summary>The visit was heard of in the last minutes and has not ended: the game is on the TV now.</summary>
    public bool Live { get; set; }
}

public sealed partial class Slice
{
#pragma warning disable EF1002 // every interpolated piece is a constant of this project's; values travel as parameters

    /// <summary>The game in our own apps on a phone or tablet, which can move it to a TV.</summary>
    const string HandApp = "v.browser = 'app' AND v.context->>'app' IN ('ios', 'ipados', 'android') AND coalesce(v.device, 'phone') IN ('phone', 'tablet')";

    /// <summary>The way back can still come while the visit is heard of (the game says it is open once a minute).</summary>
    const string StillOpen = "last_seen_at > @to - interval '150 seconds'";

    /// <summary>The TV's events of the slice, each with what it amounts to.
    /// <list type="bullet">
    /// <item><c>worked</c>, <c>failed</c>: one try at a move. A page loaded while the game is on the TV says so with a tv_on (<c>again</c>), which is no
    /// move. A controller that never came up once the game was there sends a tv_fail with the number of that tv_on: one try, and it failed.</item>
    /// <item><c>thrown</c>: a time on the TV that ended by a fault. Disconnecting is how people stop, too, so a TV that went away counts only
    /// in the middle of a race, or when it was back within two minutes. A controller's tv_off says the same as the tv_fail right after it.</item>
    /// <item><c>why</c>: Play here in the guide reaches us as the page's own wish, or without a reason from an older app. The choice just before it tells.</item>
    /// </list></summary>
    string TvEvents => $"""
        ev AS MATERIALIZED (SELECT v.person_id, v.last_seen_at, v.model, v.system, v.context->>'app' AS app, {Dimension.AppVersion} AS version, {HandApp} AS hand, v.context->>'tv' = 'true' AS was_on, e.visit_id, e.seq, e.at, e.name, e.props,
              e.name = 'tv_on' AND coalesce(e.props->>'again', 'false') <> 'true' AND NOT EXISTS (SELECT 1 FROM analytics_events f WHERE f.visit_id = e.visit_id AND f.name = 'tv_fail' AND f.props->'nth' = e.props->'nth' AND NOT {Broke("f")}) AS worked,
              e.name = 'tv_fail' AND NOT {Broke("e")} AS failed,
              CASE WHEN e.name = 'tv_fail' THEN {Broke("e")}
                   WHEN e.name = 'tv_off' AND e.props->>'why' = 'closed' THEN true
                   WHEN e.name = 'tv_off' AND e.props->>'why' = 'controller' THEN NOT EXISTS (SELECT 1 FROM analytics_events f WHERE f.visit_id = e.visit_id AND f.name = 'tv_fail' AND f.seq = e.seq + 1)
                   WHEN e.name = 'tv_off' AND e.props->>'why' = 'lost' THEN coalesce(e.props->>'racing', 'false') = 'true' OR EXISTS (SELECT 1 FROM analytics_events f WHERE f.visit_id = e.visit_id AND f.name IN ('tv_found', 'tv_on') AND f.seq > e.seq AND f.at < e.at + interval '2 minutes')
                   ELSE false END AS thrown,
              CASE WHEN e.name = 'tv_off' AND coalesce(e.props->>'why', 'game') = 'game' AND EXISTS (SELECT 1 FROM analytics_events f WHERE f.visit_id = e.visit_id AND f.name = 'tv_choice' AND f.props->>'to' = 'here' AND f.seq < e.seq AND f.at > e.at - interval '10 seconds')
                   THEN 'play_here' ELSE e.props->>'why' END AS why
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
            WHERE {EventWhere} AND e.name IN ('tv_found', 'tv_on', 'tv_fail', 'tv_off', 'tv_idle', 'tv_drops', 'tv_choice', 'guide_close'))
        """;
    static string Broke(string e) => $"(coalesce({e}.props->>'why', '') = 'controller' AND coalesce(analytics_num({e}.props->'ms'), 0) > {TvWords.ControllerMs})";

    // A tv_on ends with the next tv_off of its visit. Where none came, the last batch was lost, or the game is still there:
    // the time then runs to the last sign of the visit, or to the next arrival. The connection may only have been known at the end.
    const string TvStays = """
        stays AS (SELECT person_id, last_seen_at, model, system, app, version, hand, visit_id, seq, at, props AS went, worked, until, coalesce(next = 'tv_off', false) AS ended,
                CASE WHEN next = 'tv_off' THEN next_props END AS back, CASE WHEN next = 'tv_off' THEN next_why END AS why, coalesce(props->>'link', CASE WHEN next = 'tv_off' THEN next_props->>'link' END) AS link,
                greatest(0, coalesce(CASE WHEN next = 'tv_off' THEN analytics_num(next_props->'seconds') END, extract(epoch FROM coalesce(next_at, least(last_seen_at, @to)) - at)))::float8 AS seconds
            FROM (SELECT *, lead(name) OVER v AS next, lead(seq) OVER v AS until, lead(at) OVER v AS next_at, lead(props) OVER v AS next_props, lead(why) OVER v AS next_why
                  FROM ev WHERE name IN ('tv_on', 'tv_off') WINDOW v AS (PARTITION BY visit_id ORDER BY seq)) x
            WHERE name = 'tv_on')
        """;

    string TvRaces => $"tv AS MATERIALIZED (SELECT v.person_id, v.system, v.context->>'app' AS app, {Dimension.AppVersion} AS version, r.visit_id, r.seq, r.at, r.outcome, r.fps FROM {RaceFrom} WHERE {RaceWhere} AND {Dimension.OnTv})";

    /// <summary>n people who had the game on a TV, also where it got there before the period began, a moves that worked, b moves that failed, c median seconds there, d people who raced
    /// in our phone and tablet apps, e of those on a TV, f races on a TV, g times it was thrown off, h people who came back to a TV 12 hours later or more.</summary>
    /// <remarks>Who raced is read from the starts alone where it can be: the view of the races looks up how each one ended. Which app
    /// it was in is asked last (HAVING): Postgres takes such visits for a handful, and would look into each of them in turn.</remarks>
    public Task<Cut> TvTotals(KartDb db) => One(db, $"""
        WITH {TvEvents}, {TvStays}, {TvRaces},
             raced AS (SELECT v.person_id FROM {(HasRaceFilter ? $"{RaceFrom} WHERE {RaceWhere}" : $"analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name = 'race_start'")} GROUP BY 1 HAVING bool_or({HandApp})),
             people AS (SELECT person_id, max(at) - min(at) >= interval '12 hours' AS again FROM (SELECT person_id, at FROM ev WHERE name IN ('tv_on', 'tv_off') UNION ALL SELECT person_id, at FROM tv) x GROUP BY 1)
        SELECT (SELECT count(*) FROM people) AS n, count(*) FILTER (WHERE worked) AS a, count(*) FILTER (WHERE failed) AS b,
               (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) FROM stays) AS c,
               (SELECT count(*) FROM raced) AS d, (SELECT count(*) FROM people JOIN raced USING (person_id)) AS e,
               (SELECT count(*) FROM tv) AS f, count(*) FILTER (WHERE thrown) AS g, (SELECT count(*) FROM people WHERE again) AS h
        FROM ev
        """);

    /// <summary>The slice through time: t the step's start, n people who had the game on a TV, a moves that worked, b races there.</summary>
    public Task<List<Cut>> TvSeries(KartDb db, TimeSpan step) => Cuts(db, $"""
        WITH {TvEvents}, {TvRaces},
             steps AS (SELECT @from + make_interval(secs => n * @step) AS t FROM generate_series(0, ceil(extract(epoch FROM @to - @from) / @step)::int - 1) AS n),
             moves AS (SELECT date_bin(make_interval(secs => @step), at, @from) AS t, count(DISTINCT person_id) AS people, count(*) FILTER (WHERE worked) AS times FROM ev WHERE name = 'tv_on' GROUP BY 1),
             races AS (SELECT date_bin(make_interval(secs => @step), at, @from) AS t, count(*) AS races FROM tv GROUP BY 1)
        SELECT steps.t, coalesce(people, 0) AS n, coalesce(times, 0) AS a, coalesce(races, 0) AS b
        FROM steps LEFT JOIN moves USING (t) LEFT JOIN races USING (t) ORDER BY 1
        """, new Npgsql.NpgsqlParameter("step", step.TotalSeconds));

    /// <summary>What went wrong with a TV, and whatever else went wrong while the game was on one, by reason and app.</summary>
    public Task<List<TvTrouble>> TvTroubles(KartDb db) => db.Database.SqlQueryRaw<TvTrouble>($"""
        WITH {TvEvents}, x AS (
          SELECT CASE WHEN e.failed THEN 'fail' WHEN e.thrown THEN 'off' ELSE 'drops' END AS kind, coalesce(e.why, '') AS why, coalesce(e.app, '') AS app, e.person_id, e.visit_id, e.at, e.props->>'link' AS link, r.problem_id, p.status
          FROM ev e LEFT JOIN problem_reports r ON r.visit_id = e.visit_id AND r.seq = e.seq LEFT JOIN problems p ON p.id = r.problem_id
          WHERE e.failed OR e.thrown OR e.name = 'tv_drops'
          UNION ALL
          SELECT 'other', p.title, coalesce(v.context->>'app', ''), v.person_id, r.visit_id, r.at, r.props#>>'{Braces("tv,link")}', p.id, p.status
          FROM problem_reports r JOIN problems p ON p.id = r.problem_id JOIN analytics_visits v ON v.id = r.visit_id
          WHERE r.at >= @from AND r.at < @to AND {VisitMatch} AND p.kind <> '{nameof(Problems.ProblemKind.Tv)}' AND coalesce(r.props->>'tv', 'false') <> 'false')
        SELECT kind AS "Kind", why AS "Why", app AS "App", count(*)::int AS "Times", count(DISTINCT person_id)::int AS "People", array_agg(coalesce(link, '')) AS "Links",
               (array_agg(visit_id ORDER BY at DESC))[1:20] AS "Visits", (array_agg(at ORDER BY at DESC))[1:20] AS "Ats", max(problem_id) AS "ProblemId", max(status) AS "Status"
        FROM x GROUP BY 1, 2, 3 ORDER BY 5 DESC, 4 DESC, max(at) DESC LIMIT 40
        """, Params()).ToListAsync();

    /// <summary>Signs that people are confused. Each is counted once where it happened, and only where nothing later in the visit
    /// explains it: a guide that led to a TV is no sign, nor is a TV nobody moved to because mirroring was chosen or a move failed.
    /// Only our phone and tablet apps can tell of a TV, so a guide read in a browser says nothing about whether one was connected.</summary>
    public Task<List<TvSign>> TvSigns(KartDb db) => db.Database.SqlQueryRaw<TvSign>($"""
        WITH {TvEvents},
             marked AS (SELECT *, name = 'guide_close' AND props->>'guide' = 'tv' AS guide, coalesce(props->>'tv', 'false') = 'true' AS there, coalesce(name = 'guide_close' AND props->'tabs' @> '["help"]'::jsonb, false) AS help FROM ev),
             told AS (SELECT *, coalesce(max(seq) FILTER (WHERE name IN ('tv_found', 'tv_on')) OVER v, -1) AS last_tv, coalesce(max(seq) FILTER (WHERE guide AND help) OVER v, -1) AS last_help FROM marked WINDOW v AS (PARTITION BY visit_id)),
             guides AS (SELECT * FROM told WHERE guide),
             tries AS (SELECT DISTINCT ON (visit_id, coalesce(analytics_num(props->'nth'), -seq)) * FROM ev WHERE name = 'tv_fail' OR (name = 'tv_on' AND coalesce(props->>'again', 'false') <> 'true') ORDER BY visit_id, coalesce(analytics_num(props->'nth'), -seq), name, seq),   /* a tv_fail before the tv_on of the same try */
             found AS (SELECT visit_id, person_id, last_seen_at, min(at) AS at, (array_agg(props->>'link' ORDER BY seq))[1] AS link FROM ev WHERE name = 'tv_found' GROUP BY 1, 2, 3),
             signs AS (
               SELECT 'guide' AS k, g.person_id, g.visit_id, g.at, analytics_num(g.props->'seconds') AS secs, NULL AS mostly FROM guides g
               WHERE hand AND NOT there AND last_tv < seq AND coalesce(g.props->>'did', 'none') = 'none' AND g.last_seen_at < @to - interval '5 minutes'
               UNION ALL SELECT 'help', person_id, visit_id, at, NULL, NULL FROM guides WHERE help
               UNION ALL SELECT 'help', person_id, visit_id, at, NULL, NULL FROM told WHERE name = 'tv_choice' AND props->>'to' = 'help' AND last_help < seq
               UNION ALL SELECT 'back', person_id, visit_id, at, NULL, NULL FROM ev WHERE name = 'tv_off' AND why = 'play_here' AND analytics_num(props->'seconds') <= 30
               UNION ALL SELECT 'never', person_id, visit_id, at, NULL, link FROM found f WHERE last_seen_at < @to - interval '5 minutes'
                 AND NOT EXISTS (SELECT 1 FROM ev WHERE ev.visit_id = f.visit_id AND (ev.was_on OR ev.name IN ('tv_on', 'tv_off', 'tv_fail') OR (ev.name = 'tv_choice' AND ev.props->>'to' = 'keep')))
               UNION ALL SELECT 'idle', person_id, visit_id, at, NULL, props->>'screen' FROM ev WHERE name = 'tv_idle'
               UNION ALL SELECT 'tries', person_id, visit_id, max(at), NULL, NULL FROM (
                 SELECT person_id, visit_id, at, lag(at, 2) OVER (PARTITION BY visit_id ORDER BY seq) AS third FROM tries WHERE failed OR props->>'by' = 'player') t
                 WHERE at - third <= interval '10 minutes' GROUP BY 2, 3)
        SELECT coalesce(k, '') AS "Key", count(*)::int AS "Times", count(DISTINCT person_id)::int AS "People", percentile_cont(0.5) WITHIN GROUP (ORDER BY secs) AS "Seconds",
               mode() WITHIN GROUP (ORDER BY left(mostly, 40)) AS "Mostly", (array_agg(visit_id ORDER BY at DESC))[1:20] AS "Visits", (array_agg(at ORDER BY at DESC))[1:20] AS "Ats",
               (CASE k WHEN 'guide' THEN (SELECT count(*) FROM guides WHERE hand AND NOT there) WHEN 'help' THEN (SELECT count(*) FROM guides)
                       WHEN 'never' THEN (SELECT count(*) FROM found) WHEN 'tries' THEN (SELECT count(DISTINCT visit_id) FROM tries)
                       ELSE (SELECT count(*) FROM ev WHERE name = 'tv_on') END)::int AS "Of"
        FROM signs GROUP BY GROUPING SETS ((k), ()) HAVING count(*) > 0 ORDER BY 3 DESC, 2 DESC, 1
        """, Params()).ToListAsync();

    /// <summary>People from a connected TV to a finished race. n a TV was there, a the game moved to it, b something was pressed
    /// there, c raced on it, d finished a race there. Whoever got to a step was at those before it, also where an event of
    /// theirs is missing: a race takes a press, and the event that tells of the first press comes last of all.
    /// e the median milliseconds of a move that worked, f the median seconds to the first press.</summary>
    public Task<Cut> TvFunnel(KartDb db) => One(db, $"""
        WITH {TvEvents}, {TvRaces},
             p AS (SELECT person_id, max(step) AS step FROM (
               SELECT person_id, CASE WHEN name = 'tv_off' AND analytics_num(props->'first_input') IS NOT NULL THEN 3 WHEN name IN ('tv_on', 'tv_off') THEN 2 ELSE 1 END AS step
               FROM ev WHERE name IN ('tv_found', 'tv_on', 'tv_fail', 'tv_off')
               UNION ALL SELECT person_id, CASE WHEN outcome = 'finished' THEN 5 ELSE 4 END FROM tv) x GROUP BY 1)
        SELECT count(*) AS n, count(*) FILTER (WHERE step >= 2) AS a, count(*) FILTER (WHERE step >= 3) AS b, count(*) FILTER (WHERE step >= 4) AS c, count(*) FILTER (WHERE step >= 5) AS d,
               (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY analytics_num(props->'ms')) FROM ev WHERE worked) AS e,
               (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY analytics_num(props->'first_input')) FROM ev WHERE name = 'tv_off') AS f
        FROM p
        """);

    /// <summary>Where it works. k 'app', 'version' (k3 its app), 'link', 'size', or 'os', k2 its value; n people, a moves that worked, b that did not,
    /// c races there, d their average frames a second. A race has the connection and size of the time on the TV it was in.</summary>
    public Task<List<Cut>> TvWhere(KartDb db) => Cuts(db, $"""
        WITH {TvEvents}, {TvStays}, {TvRaces},
             x AS (SELECT person_id, system, app, version, link, went AS props, CASE WHEN worked THEN true END AS ok, false AS race, NULL::float8 AS fps FROM stays
                   UNION ALL SELECT person_id, system, app, version, props->>'link', props, false, false, NULL FROM ev WHERE failed
                   UNION ALL (SELECT DISTINCT ON (tv.visit_id, tv.seq) tv.person_id, tv.system, tv.app, tv.version, s.link, s.went, NULL, true, tv.fps
                              FROM tv LEFT JOIN stays s ON s.visit_id = tv.visit_id ORDER BY tv.visit_id, tv.seq, s.seq > tv.seq, abs(s.seq - tv.seq))),
             sized AS (SELECT *, least(analytics_num(props->'w'), analytics_num(props->'h')) AS lines FROM x),
             y AS (SELECT *, CASE WHEN lines >= 2000 THEN '4K' WHEN lines >= 1400 THEN '1440p' WHEN lines >= 1000 THEN '1080p' WHEN lines >= 700 THEN '720p' WHEN lines > 0 THEN 'Smaller' END AS size FROM sized)
        SELECT CASE WHEN GROUPING(version) = 0 THEN 'version' WHEN GROUPING(app) = 0 THEN 'app' WHEN GROUPING(link) = 0 THEN 'link' WHEN GROUPING(size) = 0 THEN 'size' ELSE 'os' END AS k,
               CASE WHEN GROUPING(version) = 0 THEN coalesce(version, '') ELSE coalesce(app, link, size, system, '') END AS k2, CASE WHEN GROUPING(version) = 0 THEN app END AS k3,
               count(DISTINCT person_id) AS n, count(*) FILTER (WHERE ok) AS a, count(*) FILTER (WHERE NOT ok) AS b, count(*) FILTER (WHERE race) AS c, avg(fps) AS d
        FROM y GROUP BY GROUPING SETS ((app), (app, version), (link), (size), (system)) ORDER BY 4 DESC, 5 DESC, 2
        """);

    /// <summary>The times on a TV, n of each. k 'end': how they ended, k2 the reason's code, 'none' where it was not recorded, or 'live' while the game is there.
    /// k 'with': what it was played with, k2 'handset' or 'pad'.</summary>
    public Task<List<Cut>> TvEndings(KartDb db) => Cuts(db, $"""
        WITH {TvEvents}, {TvStays}, x AS (SELECT CASE WHEN ended THEN coalesce(why, '') WHEN until IS NULL AND {StillOpen} THEN 'live' ELSE 'none' END AS ending, coalesce(went->>'controls', '') AS played FROM stays)
        SELECT CASE WHEN GROUPING(ending) = 0 THEN 'end' ELSE 'with' END AS k, coalesce(ending, left(played, 20)) AS k2, count(*) AS n FROM x GROUP BY GROUPING SETS ((ending), (played)) ORDER BY 3 DESC, 2
        """);

    /// <summary>The latest times the game was on a TV. A race that began on the phone counts where it was on the TV, as in every count of races there.</summary>
    public Task<List<TvStay>> TvLatest(KartDb db, int count = 15) => db.Database.SqlQueryRaw<TvStay>($"""
        WITH {TvEvents}, {TvStays}
        SELECT s.visit_id AS "VisitId", s.at AS "At", s.app AS "App", s.model AS "Model", s.system AS "System", s.link AS "Link", analytics_num(s.went->'w') AS "W", analytics_num(s.went->'h') AS "H", s.seconds AS "Seconds",
               greatest(coalesce(analytics_num(s.back->'races'), 0), (SELECT count(DISTINCT r.props->'race') FROM analytics_events r WHERE r.visit_id = s.visit_id AND r.name IN ('race_start', 'race_progress', 'lap', 'race_end')
                 AND r.props->>'tv' = 'true' AND r.at < @to AND r.seq > s.seq AND (s.until IS NULL OR r.seq < s.until)))::int AS "Races",
               s.ended AS "Ended", s.why AS "Why", coalesce(s.back->>'racing', 'false') = 'true' AS "Racing", NOT s.ended AND s.until IS NULL AND s.{StillOpen} AS "Live"
        FROM stays s ORDER BY s.at DESC LIMIT {count}
        """, Params()).ToListAsync();

    // ---- What came with it ----

    /// <summary>The Play on TV and Play together guides (k3 'tv' or 'together'). k 'all', 'tab', 'did', or 'chose' (once a TV was connected), k2 its value; n times, a people, b median seconds.</summary>
    public Task<List<Cut>> Guides(KartDb db) => Cuts(db, $"""
        WITH g AS (SELECT e.id, v.person_id, e.props AS p, left(coalesce(e.props->>'guide', ''), 20) AS guide FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name = 'guide_close'),
             tabs AS (SELECT DISTINCT g.id, g.guide, g.person_id, left(t.tab, 20) AS tab FROM g CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'tabs') = 'array' THEN p->'tabs' ELSE '[]'::jsonb END) AS t(tab)),
             x AS (SELECT guide, person_id, 'all' AS k, '' AS k2, analytics_num(p->'seconds') AS secs FROM g
                   UNION ALL SELECT guide, person_id, 'tab', tab, NULL FROM tabs
                   UNION ALL SELECT guide, person_id, 'did', left(coalesce(p->>'did', 'none'), 20), NULL FROM g
                   UNION ALL SELECT 'tv', v.person_id, 'chose', left(coalesce(e.props->>'to', ''), 20), NULL FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name = 'tv_choice')
        SELECT guide AS k3, k, k2, count(*) AS n, count(DISTINCT person_id) AS a, percentile_cont(0.5) WITHIN GROUP (ORDER BY secs) AS b FROM x GROUP BY 1, 2, 3 ORDER BY 4 DESC, 3
        """);

    /// <summary>Game Center's own screens (k): n times asked for, a people, b times it did not open.</summary>
    public Task<List<Cut>> GameCenter(KartDb db) => Cuts(db, $"""
        SELECT left(coalesce(e.props->>'view', ''), 40) AS k, count(*) AS n, count(DISTINCT v.person_id) AS a, count(*) FILTER (WHERE e.props->>'ok' = 'false') AS b
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {EventWhere} AND e.name = 'gamecenter_open' GROUP BY 1 ORDER BY 2 DESC
        """);

    // The website's own events come from visits that may never open the game.
    string SiteWhere => $"{EventTime} AND {ArrivalMatch}";

    /// <summary>The offer of an app, by where it was made (k) and on what kind of device (k2): n visits that saw it, b of those that pressed it, k3 what
    /// was pressed. A press opens the next place on a phone, which counts its own, so the places are no sum. The row without a place counts
    /// people: n who saw an offer anywhere, b who pressed one anywhere.</summary>
    public Task<List<Cut>> AppOffers(KartDb db) => Cuts(db, $"""
        WITH x AS (SELECT v.person_id, e.visit_id, left(coalesce(e.props->>'on', ''), 40) AS place, left(coalesce(e.props->>'to', ''), 20) AS device, bool_or(e.name = 'app_offer_open') AS pressed,
                     string_agg(DISTINCT left(e.props->>'kind', 20), ',') FILTER (WHERE e.name = 'app_offer_open') AS kinds
                   FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {SiteWhere} AND e.name IN ('app_offer', 'app_offer_open') GROUP BY 1, 2, 3, 4)
        SELECT place AS k, device AS k2, string_agg(kinds, ',') AS k3, count(*) AS n, count(*) FILTER (WHERE pressed) AS b FROM x GROUP BY 1, 2
        UNION ALL SELECT NULL, NULL, NULL, count(DISTINCT person_id), count(DISTINCT person_id) FILTER (WHERE pressed) FROM x HAVING count(*) > 0
        ORDER BY 4 DESC, 5 DESC, 1, 2 LIMIT 40
        """);

    /// <summary>The website's TV and download guides (k): n people who opened one, a those who opened a choice in it. The rest read and left.</summary>
    public Task<List<Cut>> GuideReaders(KartDb db) => Cuts(db, $"""
        SELECT guide AS k, count(*) AS n, count(*) FILTER (WHERE chose) AS a FROM (
          SELECT v.person_id, left(coalesce(CASE WHEN e.name = 'guide_choice' THEN e.props->>'page' WHEN e.props->>'name' = 'tvguide' THEN 'tv' ELSE e.props->>'guide' END, ''), 20) AS guide, bool_or(e.name = 'guide_choice') AS chose
          FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
          WHERE {SiteWhere} AND (e.name = 'guide_choice' OR (e.name = 'page' AND e.props->>'name' IN ('tvguide', 'download'))) GROUP BY 1, 2) x
        GROUP BY 1 ORDER BY 2 DESC, 1
        """);

    /// <summary>What people opened in the website's TV and download guides: k the page, k2 the choice, k3 a step in it (empty for the choice itself), n times, a people, b times its command was copied.</summary>
    public Task<List<Cut>> GuideChoices(KartDb db) => Cuts(db, $"""
        SELECT left(coalesce(e.props->>'page', ''), 20) AS k, left(coalesce(e.props->>'choice', ''), 40) AS k2, left(coalesce(e.props->>'step', ''), 40) AS k3, count(*) FILTER (WHERE e.name = 'guide_choice') AS n,
               count(DISTINCT v.person_id) FILTER (WHERE e.name = 'guide_choice') AS a, count(*) FILTER (WHERE e.name = 'command_copy') AS b
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE {SiteWhere} AND e.name IN ('guide_choice', 'command_copy') GROUP BY 1, 2, 3 ORDER BY 4 DESC, 6 DESC, 1, 2, 3 LIMIT 60
        """);

#pragma warning restore EF1002
}
