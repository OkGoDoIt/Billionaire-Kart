namespace BillionaireKart.Server.Analytics;

/// <summary>Where a visit began: a page of the website, a link, or the game itself.</summary>
public static class Entrance
{
    /// <summary>The website's pages, by the names that src/site/visits.js gives them.</summary>
    const string Pages = "'front','directory','guide','quiz','license','support','bench','tvguide','download'";
    public static bool IsWebsite(string route) => Pages.Contains($"'{route}'", StringComparison.Ordinal);
    public static string Name(string route) => route switch
    {
        "front" => "Front page", "directory" => "Track directory", "guide" => "Track guide",
        "quiz" => "Driver quiz", "license" => "Driver’s license", "support" => "How to play", "bench" => "KartBench",
        "tvguide" => "TV guide", "download" => "Download guide",
        "room" => "Room link", "roomqr" => "Room QR link", "challenge" => "Shared result", "resultqr" => "Result QR link",
        "tracklink" => "Track or racer link", "quick" => "Quick race link", "shortcut" => "Game shortcut",
        "app" => "Our app", "installed" => "Home Screen", "play" => "Game page", "resume" => "Resumed game",
        "pad" => "Phone controller", "frompad" => "From phone controller", _ => "Not known",
    };
    /// <summary>After "began": "on the front page".</summary>
    public static string Began(string route) => route switch
    {
        "front" => "on the front page", "directory" => "in the track directory", "guide" => "on a track guide", "quiz" => "with the driver quiz", "license" => "on a driver’s license", "support" => "on How to play", "bench" => "on KartBench", "tvguide" => "on the TV guide", "download" => "on a download guide",
        "room" => "with a room link", "roomqr" => "with a room’s QR link", "challenge" => "with a shared result", "resultqr" => "with a result’s QR link", "tracklink" => "with a track or racer link", "quick" => "with a quick race link", "shortcut" => "with a game shortcut",
        "app" => "in our app", "installed" => "from the Home Screen", "play" => "on the game page", "resume" => "where they had left off", "pad" => "with their phone as a controller", "frompad" => "from the phone controller", _ => "somewhere unknown",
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
