using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>One row per first destination. A visit can leave the website and come back several times.</summary>
public sealed class Entrance
{
    public string Route { get; set; } = "";
    public int Visits { get; set; }
    public int Browsed { get; set; }
    public int Pressed { get; set; }
    public int Opened { get; set; }
    public int Started { get; set; }
    public int Finished { get; set; }
    public int Again { get; set; }
    public bool Website => Route is "front" or "directory" or "guide" or "quiz" or "license" or "support" or "bench" or "tvguide" or "download";
    /// <summary>The website's pages, by the names that src/site/visits.js gives them.</summary>
    public const string Pages = "'front','directory','guide','quiz','license','support','bench','tvguide','download'";
    public static string Name(string route) => route switch
    {
        "front" => "Front page", "directory" => "Track directory", "guide" => "Track guide",
        "quiz" => "Driver quiz", "license" => "Driver’s license", "support" => "How to play", "bench" => "KartBench",
        "tvguide" => "TV guide", "download" => "Download guide",
        "room" => "Room link", "roomqr" => "Room QR link", "challenge" => "Shared result", "resultqr" => "Result QR link",
        "tracklink" => "Track or racer link", "quick" => "Direct quick race", "shortcut" => "Game shortcut",
        "app" => "Native app", "installed" => "Home Screen", "play" => "Game page", "resume" => "Resumed game",
        "pad" => "Phone controller", "frompad" => "From phone controller", _ => "Other or unknown",
    };

    // Use the existing code on an invitation or shared result. Only call it a QR
    // link if the sender recorded that exact code. A pasted link can open it too.
    // The earliest recorded page provides a fallback for visits from older builds.
    public const string FirstStop = $"""
        CASE
          WHEN v.landing = 'pad' OR v.context->>'first_page' = 'pad' THEN CASE WHEN v.opened THEN 'frompad' ELSE 'pad' END
          WHEN v.context->>'first_page' IN ({Pages}) THEN v.context->>'first_page'
          WHEN coalesce(v.context->>'launch_code', v.context->>'via') IS NOT NULL AND (coalesce(v.context->>'first_page', v.landing), coalesce(v.context->>'launch_code', v.context->>'via')) IN
            (SELECT CASE q.name WHEN 'qr' THEN 'room' ELSE 'challenge' END, q.props->>'code' FROM analytics_events q JOIN analytics_visits sender ON sender.id = q.visit_id
             WHERE NOT sender.automated AND (q.name = 'qr' OR (q.name = 'share' AND q.props->>'how' = 'qr')) AND q.props->>'code' <> '')
            THEN CASE WHEN coalesce(v.context->>'first_page', v.landing) = 'room' THEN 'roomqr' ELSE 'resultqr' END
          WHEN v.landing IN ('room','challenge','resume') THEN v.landing
          WHEN v.context->>'first_page' IN ('room','challenge','tracklink','quick','shortcut','app','installed','play','resume') THEN v.context->>'first_page'
          ELSE coalesce((SELECT CASE WHEN first.name = 'page' AND first.props->>'name' IN ({Pages}) THEN first.props->>'name' END FROM analytics_events first
            WHERE first.visit_id = v.id AND first.name IN ('page','boot','race_start','screen') ORDER BY first.seq LIMIT 1),
            CASE WHEN v.browser = 'app' THEN 'app' WHEN v.standalone THEN 'installed' WHEN v.landing = 'track-page' THEN 'tracklink' ELSE 'unknown' END)
        END
        """;
}

public sealed partial class Slice
{
    // One scan of the steps per eligible visit. Only count browsing and Play
    // before the first game activity. A replay here starts after a finish.
#pragma warning disable EF1002 // FirstStop, ArrivalWhere, and EventTime are constant SQL with parameterized filters
    public Task<List<Entrance>> Entrances(KartDb db) => db.Database.SqlQueryRaw<Entrance>($"""
        WITH visits AS (
            SELECT v.id, v.opened, {Entrance.FirstStop} AS route FROM analytics_visits v WHERE {ArrivalWhere}
        ), events AS (
            SELECT e.visit_id, e.seq, e.name, e.props FROM analytics_events e JOIN visits v ON v.id = e.visit_id
            WHERE {EventTime} AND e.name IN ('page','press','game_open','boot','screen','race_start','race_end')
        ), counts AS (
            SELECT visit_id, min(seq) FILTER (WHERE name IN ('game_open','boot','screen','race_start')) AS opening,
                   min(seq) FILTER (WHERE name = 'press' AND props->>'play' = 'true') AS play,
                   min(seq) FILTER (WHERE name = 'race_start') AS first_start, max(seq) FILTER (WHERE name = 'race_start') AS last_start,
                   min(seq) FILTER (WHERE name = 'race_end' AND props->>'outcome' = 'finished') AS finish
            FROM events GROUP BY visit_id
        ), pages AS (
            SELECT e.visit_id, count(*) AS n FROM events e JOIN counts c USING (visit_id)
            WHERE e.name = 'page' AND (c.opening IS NULL OR e.seq < c.opening) GROUP BY e.visit_id
        )
        SELECT v.route AS "Route", count(*)::int AS "Visits",
               count(*) FILTER (WHERE p.n > 1)::int AS "Browsed",
               count(*) FILTER (WHERE c.play IS NOT NULL AND (c.opening IS NULL OR c.play < c.opening))::int AS "Pressed",
               count(*) FILTER (WHERE v.opened)::int AS "Opened",
               count(*) FILTER (WHERE v.opened AND c.first_start IS NOT NULL)::int AS "Started",
               count(*) FILTER (WHERE v.opened AND c.finish > c.first_start)::int AS "Finished",
               count(*) FILTER (WHERE v.opened AND c.finish > c.first_start AND c.last_start > c.finish)::int AS "Again"
        FROM visits v LEFT JOIN counts c ON c.visit_id = v.id LEFT JOIN pages p ON p.visit_id = v.id
        GROUP BY v.route ORDER BY 2 DESC, 1
        """, Params()).ToListAsync();
#pragma warning restore EF1002
}
