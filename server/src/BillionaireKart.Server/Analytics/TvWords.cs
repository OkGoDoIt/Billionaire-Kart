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
    public static string Offer(string on) => on switch { "results" => "After a race", "sheet" => "Get the App", "menu" => "Main menu", "howto" => "How to Play", "options" => "Options", _ => Names.Words(on) };
    /// <summary>What was pressed there (its <c>kind</c>).</summary>
    public static string Offered(string? kind) => kind switch { "download" => "The download", "testflight" => "TestFlight", "homescreen" => "Add to Home Screen", "install" => "Install web app", _ => "The offer of the app" };

    public static string Page(string page) => page switch { "tv" => "TV guide", "linux" => "Linux", "windows" => "Windows", "android" => "Android", "ios" => "iPhone and iPad", "mac" => "Mac", "steam" => "Steam Deck", _ => Names.Words(page) };

    /// <summary>A choice in a guide on the website, by what its page calls it. The rest read well as they are.</summary>
    public static string Choice(string page, string choice) => (page, choice) switch
    {
        ("android", "primary") => "Download APK", ("ios", "primary") => "Install with TestFlight", ("ios", "webApp") => "Add to Home Screen",
        ("mac", "direct") => "Download for Mac", ("mac", "apple") => "Get it from Apple", ("windows", "direct") => "Download EXE", ("mac" or "steam", "webapp") or ("windows" or "linux", "web") => "Install web app", ("steam", "linux") => "Download for Linux",
        ("tv", "app-controller") => "The app as controller", ("tv", "phone-controller") => "A phone as controller", ("linux", "deb") => ".deb", ("linux", "folder") => "Portable folder", _ => Names.Words(choice),
    };
    /// <summary>How far they got in it, or for which device.</summary>
    public static string Step(string step) => step switch
    {
        "x64" => "Downloaded for x64", "arm64" => "Downloaded for ARM", "universal" => "Downloaded for both", "download" or "apkFile" => "Downloaded",
        "ios" => "iPhone and iPad", "android" => "Android", "mac" => "Mac", "chrome" => "Chrome", "computer" => "Computer",
        "permission" => "Got to the permission", "install" => "Got to the installation", "settings" => "Asked for the settings", "manual" => "Can’t find the switch", "consent" => "Saw a question to agree to",
        "blocked" => "Blocked by Samsung", "scan" => "Saw a scan", "send" => "Saw a question to send it", "identity" => "Unverified developer", "harmful" => "App blocked", "managed" => "Managed device", _ => Names.Words(step),
    };
}
