using System.Text.Json;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// Which visits are machines or our own testing, and nobody playing, and why: they are kept, marked <c>automated</c> with the
/// reason in <c>left_out</c>, and left out of every figure. A test browser says it is driven; the rest is known by what it
/// says of itself. The admin can mark anyone else on their page ("Leave out as testing") or take a mark back ("Count
/// them"). That word is about the person, so it is kept (person_links, with <see cref="Word"/> in place of a second
/// visitor) and outranks the rules: SamePerson.cs hands it on to every device that turns out to be theirs.
///
/// A rule needs something that no person's device says. A network, a VPN, Private Relay, or a rented computer alone is no
/// reason: people play from offices, and through all of these. Nor is what devices "never" do: check it against the
/// browser's source and this year's hardware, note where it was checked, and ask for two signs that do not depend on each
/// other. (No Mac had a touchscreen, until November 2026.)
/// </summary>
public static partial class Testing
{
    /// <summary>The other end of a person_links row that says whether a visitor is testing (Same) or to be counted (not Same). No visitor has this id.</summary>
    public static readonly Guid Word = new("7e571e57-0000-4000-8000-000000000000");

    public const string Driven = "driven", Simulator = "simulator", Development = "dev", Claude = "claude", Crawler = "crawler", Review = "review", Rented = "rented", GitHub = "github", You = "you";

    /// <summary>Each reason in words, and how such a visit is known.</summary>
    public static readonly IReadOnlyDictionary<string, (string Name, string Known)> Reasons = new Dictionary<string, (string, string)>
    {
        [Review] = ("Apple’s App Review", "Our app on Apple’s own network, on wired iPhones and iPads"),
        [Rented] = ("Rented cloud browser", "One service that opens the game for a few seconds a day"),
        [Crawler] = ("Crawlers and link previews", "Facebook and others looking at a page"),
        [Simulator] = ("Simulators", "iPhone and Android simulators on a computer"),
        [Driven] = ("Automated browsers", "A browser that a script drives"),
        [Development] = ("Development builds", "Our apps before they are released"),
        [Claude] = ("The browser in Claude", "Where the game is built and tried"),
        [GitHub] = ("GitHub’s machines", "Our apps tried after a change"),
        [You] = ("Left out by you", "Marked on their page"),
        [""] = ("Other", "Left out before reasons were kept"),
    };

    [GeneratedRegex("headless|playwright|puppeteer|lighthouse", RegexOptions.IgnoreCase)]
    private static partial Regex DrivenAgent();
    /// <summary>The browser pane inside the Claude desktop app ("Claude/19.9").</summary>
    [GeneratedRegex(@"\bClaude/\d", RegexOptions.IgnoreCase)]
    private static partial Regex ClaudeAgent();
    /// <summary>Crawlers and page fetchers ("compatible; Shap-User/0.1.0": no browser has said that word since Internet Explorer). A Cubot is a phone.</summary>
    [GeneratedRegex(@"(?<!cu)bot|\bcompatible;|crawl|spider|preview|facebookexternalhit", RegexOptions.IgnoreCase)]
    private static partial Regex CrawlerAgent();
    /// <summary>A slice of a server's graphics card, as one service rents out with each of its browsers.</summary>
    [GeneratedRegex(@"\bNVIDIA L40S-\d+Q\b")]
    private static partial Regex RentedCard();

    /// <summary>An iPhone or iPad before iOS 10, which knows no modules, and all our scripts are modules.</summary>
    [GeneratedRegex(@"\b(?:iPhone )?OS [3-9]_\d+(?:_\d+)* like Mac OS X")]
    private static partial Regex OldPhone();

    static bool Flag(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.True;
    static double Number(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Number ? p.GetDouble() : 0;
    static string? Text(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;
    static JsonElement? Inner(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Object ? p : null;

    /// <summary>The page is as large as the screen, to a pixel: no tabs, no address, no taskbar.</summary>
    static bool Bare(JsonElement o)
    {
        static (double W, double H) Size(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Array && p.GetArrayLength() == 2
            && p[0].TryGetDouble(out double w) && p[1].TryGetDouble(out double h) ? (w, h) : (0, 0);
        var (screen, view) = (Size(o, "screen"), Size(o, "view"));
        return screen.W > 0 && Math.Abs(screen.W - view.W) <= 1 && Math.Abs(screen.H - view.H) <= 1;
    }

    /// <summary>The visit itself says that nobody is playing: a driven browser, a simulator, or a development build. The rest of
    /// <see cref="Why"/> is a good guess, which the admin's "Count them" outranks.</summary>
    public static string? Sure(JsonElement visit, string userAgent) =>
        Flag(visit, "webdriver") || DrivenAgent().IsMatch(userAgent) ? Driven
        : Inner(visit, "hw") is { } hw && Flag(hw, "emulator") ? Simulator
        : Text(visit, "app_store") == "dev" ? Development : null;
    public static bool Surely(JsonElement visit, string userAgent) => Sure(visit, userAgent) != null;

    /// <summary>Why nobody is playing on this visit, or null when somebody is.</summary>
    /// <param name="visit">What the game said of the visit.</param>
    /// <param name="provider">Whose network its address is on.</param>
    public static string? Why(JsonElement visit, string userAgent, string? provider)
    {
        if (Sure(visit, userAgent) is { } sure) return sure;
        if (ClaudeAgent().IsMatch(userAgent)) return Claude;
        if (userAgent.Length == 0 || CrawlerAgent().IsMatch(userAgent)) return Crawler;
        // The archive renderer sends a normal Chrome user agent. Neither its network
        // nor software rendering alone is evidence of a crawler.
        if (provider == "Internet Archive" && Text(visit, "tz") == "Etc/Unknown" &&
            Text(visit, "gpu")?.Contains("SwiftShader", StringComparison.OrdinalIgnoreCase) == true) return Crawler;
        var app = Text(visit, "app");
        // the desktop app from before it said what it was
        if (app == null && userAgent.Contains("Electron/", StringComparison.Ordinal)) return Development;
        bool From(string network) => provider?.StartsWith(network, StringComparison.OrdinalIgnoreCase) == true;
        bool Agent(string word) => userAgent.Contains(word, StringComparison.Ordinal);
        // App Review's iPhones and iPads hang on a cable ("wired") on Apple's own network, and TestFlight did not install the app. In
        // the hand of somebody at Apple they are on Wi-Fi or mobile data. (Private Relay leaves through Akamai, Cloudflare, and Fastly,
        // and carries no app.) The app says so a moment after the visit begins.
        if (app is "ios" or "ipados" && From("Apple Inc") && Inner(visit, "hw") is { } hw && Text(hw, "network") == "wired" && Text(hw, "installer") != "testflight") return Review;
        // One service opens the game in a rented browser every day and closes it after seconds: Linux on Leaseweb's network, with a slice
        // of an L40S card, and a page as large as the screen. A cloud gaming browser shares none but the kind of card.
        if (Agent("Linux") && From("Leaseweb") && RentedCard().IsMatch(Text(visit, "gpu") ?? "") && Bare(visit)) return Rented;
        // Safari in a simulator has the Mac's 8 processor cores, and a screen without HDR. An iPhone reports 4: WebKit says 8 only from 8 cores
        // up (NavigatorBase.cpp), and iPhones have 6, the 18 Pro and Duo included (December 2026). Brave makes the number up.
        if (app == null && Agent("iPhone") && !Agent("Brave") && !visit.TryGetProperty("mem", out _) && Number(visit, "cores") >= 8
            && Inner(visit, "prefs") is { } screen && !Flag(screen, "hdr")) return Simulator;
        // Facebook looks at posted links with browsers that contradict themselves: an iPhone that tells its memory, which no Safari does (27.2),
        // or Windows by name and Linux when asked. Its members, and the people who work there, have one or the other.
        if (app == null && From("Facebook") && (Agent("iPhone") && visit.TryGetProperty("mem", out _) || Agent("Windows NT") && Inner(visit, "ua") is { } ua && Text(ua, "platform") == "Linux")) return Crawler;
        // Tencent looks at links shared in WeChat with an iPhone of 2013 (iOS 6), which could not run a module and so could not send a visit.
        // Members have WeChat on phones that can, and may be on the same network.
        if (app == null && From("Shenzhen Tencent") && OldPhone().IsMatch(userAgent)) return Crawler;
        // GitHub's machines try the apps on every change, from Microsoft's network. A browser there may be somebody at work.
        return app != null && (From("Microsoft Corp") || From("GitHub")) ? GitHub : null;
    }
    public static bool Is(JsonElement visit, string userAgent, string? provider) => Why(visit, userAgent, provider) != null;
}
