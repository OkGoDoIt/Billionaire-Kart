using System.Globalization;
using System.Text;
using BillionaireKart.Server.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>
/// What the game's own analytics say (Web/Tally.cs): who came, whether they got to a race, what they raced, and how
/// it went. Every figure leaves out automated visits (test browsers and crawlers). The numbers are worked out in
/// Postgres from the stored events; docs/analytics.md lists the events for anything this page does not ask.
/// </summary>
public sealed class AnalyticsModel(KartDb db) : PageModel
{
    public static readonly (int Days, string Label)[] Ranges = [(1, "24 hours"), (7, "7 days"), (30, "30 days"), (90, "90 days"), (365, "1 year")];

    public sealed class VisitTotals { public int Visitors { get; set; } public int NewVisitors { get; set; } public int Visits { get; set; } public double MedianSeconds { get; set; } }
    public sealed class RaceTotals { public int Started { get; set; } public int Finished { get; set; } }
    public sealed class FunnelRow { public int Visits { get; set; } public int Menu { get; set; } public int Started { get; set; } public int Finished { get; set; } public int Twice { get; set; } }
    public sealed class Point { public DateTimeOffset At { get; set; } public int Visitors { get; set; } public int Races { get; set; } }
    public sealed class Count { public string Label { get; set; } = ""; public int N { get; set; } }
    public sealed class TrackRow
    {
        public string Track { get; set; } = "";
        public int Starts { get; set; }
        public int Finished { get; set; }
        public int Quits { get; set; }
        public int Restarts { get; set; }
        /// <summary>Finished races with a place (not time trials).</summary>
        public int Placed { get; set; }
        public int Wins { get; set; }
        public double? AvgRank { get; set; }
        public double? MedianTime { get; set; }
        public double? Rescues { get; set; }
        public double? Walls { get; set; }
    }
    public sealed class ErrorRow { public string Message { get; set; } = ""; public string Where { get; set; } = ""; public int Times { get; set; } public int Visits { get; set; } public DateTimeOffset Last { get; set; } }
    /// <summary>One detail's values and how often each appears. <paramref name="Whole"/> is what the shares are of (the rows' own total when not given);
    /// <paramref name="Ids"/> marks values that are the game's own ids (racers, cups, screens), shown as the Races page shows them.</summary>
    public sealed record Breakdown(string Title, IReadOnlyList<Count> Rows, Func<string, string>? Name = null, string Empty = "Not recorded", int? Whole = null, bool Ids = false);

    public int Days { get; private set; } = 7;
    public int PlayingNow { get; private set; }
    public VisitTotals Visits { get; private set; } = new();
    public RaceTotals Races { get; private set; } = new();
    public FunnelRow Funnel { get; private set; } = new();
    public List<Point> Series { get; private set; } = [];
    public bool Hourly { get; private set; }
    public bool Weekly { get; private set; }
    public List<TrackRow> Tracks { get; private set; } = [];
    public List<Breakdown> Play { get; } = [];
    public List<Breakdown> People { get; } = [];
    public List<Breakdown> Sources { get; } = [];
    public Breakdown Screens { get; private set; } = new("", []);
    public List<ErrorRow> Errors { get; private set; } = [];
    public List<AnalyticsVisit> Latest { get; private set; } = [];
    public Dictionary<Guid, int> LatestRaces { get; private set; } = [];

    public async Task OnGetAsync(int days = 7)
    {
        Days = Ranges.Any(r => r.Days == days) ? days : 7;
        var now = DateTimeOffset.UtcNow;
        var since = now.AddDays(-Days);
        Hourly = Days <= 2; Weekly = Days > 90;
        string unit = Hourly ? "hour" : Weekly ? "week" : "day";
        var step = Hourly ? TimeSpan.FromHours(1) : TimeSpan.FromDays(Weekly ? 7 : 1);

        // the game says it is still open once a minute while it is on screen
        var lately = now.AddSeconds(-150);
        PlayingNow = await db.AnalyticsVisits.CountAsync(v => !v.Automated && v.LastSeenAt > lately);

        Visits = (await db.Database.SqlQuery<VisitTotals>($"""
            SELECT count(DISTINCT v.visitor_id)::int AS "Visitors",
                   (count(DISTINCT v.visitor_id) FILTER (WHERE NOT EXISTS (
                       SELECT 1 FROM analytics_visits o WHERE o.visitor_id = v.visitor_id AND o.started_at < {since} AND NOT o.automated)))::int AS "NewVisitors",
                   count(*)::int AS "Visits",
                   coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY v.active_seconds), 0)::float8 AS "MedianSeconds"
            FROM analytics_visits v
            WHERE NOT v.automated AND v.started_at >= {since}
            """).ToListAsync()).Single();

        Races = (await db.Database.SqlQuery<RaceTotals>($"""
            SELECT (count(*) FILTER (WHERE e.name = 'race_start'))::int AS "Started",
                   (count(*) FILTER (WHERE e.name = 'race_end' AND e.props->>'outcome' = 'finished'))::int AS "Finished"
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
            WHERE NOT v.automated AND e.at >= {since} AND e.name IN ('race_start', 'race_end')
            """).ToListAsync()).Single();

        Funnel = (await db.Database.SqlQuery<FunnelRow>($"""
            SELECT count(*)::int AS "Visits",
                   (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = v.id AND e.name = 'screen' AND e.props->>'name' = 'main')))::int AS "Menu",
                   (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = v.id AND e.name = 'race_start')))::int AS "Started",
                   (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = v.id AND e.name = 'race_end' AND e.props->>'outcome' = 'finished')))::int AS "Finished",
                   (count(*) FILTER (WHERE (SELECT count(*) FROM analytics_events e WHERE e.visit_id = v.id AND e.name = 'race_end' AND e.props->>'outcome' = 'finished') >= 2))::int AS "Twice"
            FROM analytics_visits v
            WHERE NOT v.automated AND v.started_at >= {since}
            """).ToListAsync()).Single();

        Series = await db.Database.SqlQuery<Point>($"""
            SELECT d AS "At",
                   (SELECT count(DISTINCT v.visitor_id) FROM analytics_visits v
                     WHERE NOT v.automated AND v.started_at >= d AND v.started_at < d + {step})::int AS "Visitors",
                   (SELECT count(*) FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
                     WHERE NOT v.automated AND e.name = 'race_start' AND e.at >= d AND e.at < d + {step})::int AS "Races"
            FROM generate_series(date_trunc({unit}, {since}, 'UTC'), {now}, {step}) AS d
            ORDER BY d
            """).ToListAsync();

        Tracks = await db.Database.SqlQuery<TrackRow>($"""
            WITH r AS (
              SELECT e.name, e.props, e.props->>'track' AS track,
                     (e.name = 'race_end' AND e.props->>'outcome' = 'finished') AS fin,
                     (e.props->>'mode' IS DISTINCT FROM 'timetrial') AS placed
              FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
              WHERE NOT v.automated AND e.at >= {since} AND e.name IN ('race_start', 'race_end') AND e.props->>'track' IS NOT NULL
            )
            SELECT track AS "Track",
                   (count(*) FILTER (WHERE name = 'race_start'))::int AS "Starts",
                   (count(*) FILTER (WHERE fin))::int AS "Finished",
                   (count(*) FILTER (WHERE name = 'race_end' AND props->>'outcome' = 'quit'))::int AS "Quits",
                   (count(*) FILTER (WHERE name = 'race_end' AND props->>'outcome' = 'restart'))::int AS "Restarts",
                   (count(*) FILTER (WHERE fin AND placed AND analytics_num(props->'rank') IS NOT NULL))::int AS "Placed",
                   (count(*) FILTER (WHERE fin AND placed AND analytics_num(props->'rank') = 1))::int AS "Wins",
                   (avg(analytics_num(props->'rank')) FILTER (WHERE fin AND placed))::float8 AS "AvgRank",
                   (percentile_cont(0.5) WITHIN GROUP (ORDER BY analytics_num(props->'time')) FILTER (WHERE fin))::float8 AS "MedianTime",
                   (avg(analytics_num(props->'rescues')) FILTER (WHERE name = 'race_end'))::float8 AS "Rescues",
                   (avg(analytics_num(props->'walls')) FILTER (WHERE name = 'race_end'))::float8 AS "Walls"
            FROM r GROUP BY track ORDER BY 2 DESC, 1 LIMIT 40
            """).ToListAsync();

        Play.Add(new("Mode", await ByProp(since, "race_start", "mode"), ModeName));
        Play.Add(new("Online or on this device", await ByProp(since, "race_start", "online"), v => v == "true" ? "Online" : "On this device"));
        Play.Add(new("Engine class", await ByProp(since, "race_start", "cc"), v => v + "cc"));
        Play.Add(new("CPU skill", await ByProp(since, "race_start", "level"), LevelName));
        Play.Add(new("Players on one screen", await ByProp(since, "race_start", "players"), v => v == "1" ? "1 player" : v + " players"));
        Play.Add(new("Controls", await db.Database.SqlQuery<Count>($"""
            SELECT coalesce(c.value, '') AS "Label", count(*)::int AS "N"
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
            CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.props->'controls') = 'array' THEN e.props->'controls' ELSE '[]'::jsonb END) AS c(value)
            WHERE NOT v.automated AND e.at >= {since} AND e.name = 'race_start'
            GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8
            """).ToListAsync(), ControlName));
        Play.Add(new("Racers", await db.Database.SqlQuery<Count>($"""
            SELECT coalesce(c.value, '') AS "Label", count(*)::int AS "N"
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
            CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(e.props->'racers') = 'array' THEN e.props->'racers' ELSE '[]'::jsonb END) AS c(value)
            WHERE NOT v.automated AND e.at >= {since} AND e.name = 'race_start'
            GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 20
            """).ToListAsync(), Ids: true));
        Play.Add(new("Cups finished", await ByProp(since, "cup_end", "cup"), Ids: true));
        Play.Add(new("Shares", await ByProp(since, "share", "how"), ShareName));

        People.Add(new("Device", await ByColumn(since, "device"), DeviceName));
        People.Add(new("System", await ByColumn(since, "platform"), PlatformName));
        People.Add(new("Browser", await ByColumn(since, "browser"), BrowserName));
        People.Add(new("Installed or in a browser", await ByColumn(since, "standalone::text"), v => v == "true" ? "Installed game" : "Browser"));
        People.Add(new("Language", await ByColumn(since, "language")));
        People.Add(new("Picture quality", await ByColumn(since, "context->>'quality'")));

        Sources.Add(new("Arrived by", await ByColumn(since, "landing"), LandingName));
        Sources.Add(new("Linked from", await ByColumn(since, "referrer_host"), Empty: "Typed, bookmarked, or from an app"));
        Sources.Add(new("Campaign", await ByColumn(since, "utm_source"), Empty: "No campaign"));

        Screens = new("Screens opened", await db.Database.SqlQuery<Count>($"""
            SELECT coalesce(e.props->>'name', '') AS "Label", count(DISTINCT e.visit_id)::int AS "N"
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
            WHERE NOT v.automated AND e.at >= {since} AND e.name = 'screen'
            GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 40
            """).ToListAsync(), Whole: Visits.Visits, Ids: true);

        Errors = await db.Database.SqlQuery<ErrorRow>($"""
            SELECT left(coalesce(e.props->>'message', ''), 200) AS "Message", left(coalesce(e.props->>'where', ''), 80) AS "Where",
                   count(*)::int AS "Times", count(DISTINCT e.visit_id)::int AS "Visits", max(e.at) AS "Last"
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
            WHERE NOT v.automated AND e.at >= {since} AND e.name = 'error'
            GROUP BY 1, 2 ORDER BY 3 DESC, 5 DESC LIMIT 20
            """).ToListAsync();

        Latest = await db.AnalyticsVisits.AsNoTracking().Where(v => !v.Automated).OrderByDescending(v => v.LastSeenAt).Take(30).ToListAsync();
        var ids = Latest.Select(v => v.Id).ToList();
        LatestRaces = await db.AnalyticsEvents.Where(e => ids.Contains(e.VisitId) && e.Name == "race_start")
            .GroupBy(e => e.VisitId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.N);
    }

    /// <summary>How often each value of one detail appears on one kind of event.</summary>
    Task<List<Count>> ByProp(DateTimeOffset since, string name, string key) => db.Database.SqlQuery<Count>($"""
        SELECT coalesce(e.props->>{key}, '') AS "Label", count(*)::int AS "N"
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
        WHERE NOT v.automated AND e.at >= {since} AND e.name = {name}
        GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 16
        """).ToListAsync();

    /// <summary>Visits by one of their own columns. <paramref name="column"/> is always one of the expressions written above, never input.</summary>
#pragma warning disable EF1002 // the column is one of this file's own constants
    Task<List<Count>> ByColumn(DateTimeOffset since, string column) => db.Database.SqlQueryRaw<Count>($"""
        SELECT coalesce(v.{column}, '') AS "Label", count(*)::int AS "N"
        FROM analytics_visits v
        WHERE NOT v.automated AND v.started_at >= @since
        GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 12
        """, new Npgsql.NpgsqlParameter("since", since)).ToListAsync();
#pragma warning restore EF1002

    /// <summary>Every stored event in the range with its visit, as CSV, for analysis elsewhere. Automated visits are included and marked.</summary>
    public async Task<IActionResult> OnGetExportAsync(int days = 7)
    {
        days = Ranges.Any(r => r.Days == days) ? days : 7;
        var since = DateTimeOffset.UtcNow.AddDays(-days);
        Response.ContentType = "text/csv; charset=utf-8";
        Response.Headers.ContentDisposition = $"attachment; filename=\"billionaire-kart-events-{days}d-{DateTimeOffset.UtcNow:yyyyMMdd}.csv\"";
        await using var writer = new StreamWriter(Response.Body, new UTF8Encoding(false));
        await writer.WriteLineAsync("at,visit_id,visitor_id,player_id,seq,name,props,automated,installed,device,platform,browser,language,landing,referrer_host,utm_source,build");
        var rows = from e in db.AnalyticsEvents.AsNoTracking()
                   join v in db.AnalyticsVisits.AsNoTracking() on e.VisitId equals v.Id
                   where e.At >= since
                   orderby e.At, e.Id
                   select new { e.At, e.VisitId, e.VisitorId, v.PlayerId, e.Seq, e.Name, e.Props, v.Automated, v.Standalone, v.Device, v.Platform, v.Browser, v.Language, v.Landing, v.ReferrerHost, v.UtmSource, v.Build };
        await foreach (var r in rows.AsAsyncEnumerable().WithCancellation(HttpContext.RequestAborted))
        {
            await writer.WriteLineAsync(string.Join(',', new[]
            {
                r.At.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture), r.VisitId.ToString(), r.VisitorId.ToString(), r.PlayerId?.ToString() ?? "",
                r.Seq.ToString(CultureInfo.InvariantCulture), r.Name, r.Props, r.Automated ? "true" : "false", r.Standalone ? "true" : "false",
                r.Device ?? "", r.Platform ?? "", r.Browser ?? "", r.Language ?? "", r.Landing ?? "", r.ReferrerHost ?? "", r.UtmSource ?? "", r.Build ?? "",
            }.Select(Csv)));
        }
        await writer.FlushAsync();
        return new EmptyResult();
    }

    /// <summary>A CSV field. A value a spreadsheet would run as a formula is kept as text.</summary>
    static string Csv(string s)
    {
        if (s.Length > 0 && s[0] is '=' or '+' or '-' or '@') s = "'" + s;
        return s.IndexOfAny([',', '"', '\n', '\r']) < 0 ? s : "\"" + s.Replace("\"", "\"\"") + "\"";
    }

    public static string ModeName(string v) => v switch { "race" => "Single race", "cup" => "Cup", "timetrial" => "Time Trial", _ => v };
    public static string LevelName(string v) => v switch { "easy" => "Relaxed", "normal" => "Competitive", "hard" => "Ruthless", _ => v };
    public static string ControlName(string v) => v switch { "touch" => "Touch screen", "keyboard" => "Keyboard", "pad" => "Controller", _ => v };
    public static string DeviceName(string v) => v switch { "phone" => "Phone", "tablet" => "Tablet", "desktop" => "Computer", _ => v };
    public static string BrowserName(string v) => v switch { "chrome" => "Chrome", "safari" => "Safari", "firefox" => "Firefox", "edge" => "Edge", "inapp" => "Inside another app", "other" => "Another browser", _ => v };
    public static string PlatformName(string v) => v switch { "ios" => "iPhone or iPad", "android" => "Android", "desktop" => "Computer", _ => v };
    public static string LandingName(string v) => v switch { "home" => "The game’s address", "room" => "A room link", "challenge" => "A shared result", "track-page" => "A track’s page", _ => v };
    public static string ShareName(string v) => v switch { "shared" => "Share sheet", "copied" => "Link copied", "saved" => "Picture saved", "failed" => "Failed", "preparing" => "Tapped before it was ready", "again" => "Needed a second tap", _ => v };
}
