using System.Text.Json;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// Which visits are machines or our own testing, and nobody playing: they are kept, marked <c>automated</c>, and left out of every
/// figure. A test browser says it is driven; the rest is known by where it runs. The admin can mark anyone else on their
/// page ("Leave out as testing") or take a mark back ("Count them"). That word is about the person, so it is kept
/// (person_links, with <see cref="Word"/> in place of a second visitor) and outranks the rules: SamePerson.cs hands it on
/// to every device that turns out to be theirs.
/// </summary>
public static partial class Testing
{
    /// <summary>The other end of a person_links row that says whether a visitor is testing (Same) or to be counted (not Same). No visitor has this id.</summary>
    public static readonly Guid Word = new("7e571e57-0000-4000-8000-000000000000");

    /// <summary>Crawlers, page fetchers ("compatible; Shap-User/0.1.0": no browser has said that word since Internet Explorer), headless
    /// browsers, and the browser pane inside the Claude desktop app, where the game is built ("Claude/19.9"). A Cubot is a phone.</summary>
    [GeneratedRegex(@"(?<!cu)bot|\bcompatible;|crawl|spider|headless|lighthouse|preview|facebookexternalhit|playwright|puppeteer|\bClaude/\d", RegexOptions.IgnoreCase)]
    private static partial Regex Machine();
    [GeneratedRegex("headless|playwright|puppeteer|lighthouse", RegexOptions.IgnoreCase)]
    private static partial Regex Driven();

    /// <summary>A slice of a server's graphics card, as one service rents out with each of its browsers.</summary>
    [GeneratedRegex(@"\bNVIDIA L40S-\d+Q\b")]
    private static partial Regex RentedCard();

    static bool Flag(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.True;
    static double Number(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Number ? p.GetDouble() : 0;
    static string? Text(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;

    /// <summary>The page is as large as the screen, to a pixel: no tabs, no address, no taskbar.</summary>
    static bool Bare(JsonElement o)
    {
        static (double W, double H) Size(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Array && p.GetArrayLength() == 2
            && p[0].TryGetDouble(out double w) && p[1].TryGetDouble(out double h) ? (w, h) : (0, 0);
        var (screen, view) = (Size(o, "screen"), Size(o, "view"));
        return screen.W > 0 && Math.Abs(screen.W - view.W) <= 1 && Math.Abs(screen.H - view.H) <= 1;
    }

    /// <summary>The visit itself says that nobody is playing: a driven browser, a simulator, or a development build. The rest of
    /// <see cref="Is"/> is a good guess from where it runs, which the admin's "Count them" outranks.</summary>
    public static bool Surely(JsonElement visit, string userAgent) =>
        Flag(visit, "webdriver") || Driven().IsMatch(userAgent) || Text(visit, "app_store") == "dev"
        || visit.TryGetProperty("hw", out var hw) && hw.ValueKind == JsonValueKind.Object && Flag(hw, "emulator");

    /// <param name="visit">What the game said of the visit.</param>
    /// <param name="provider">Whose network its address is on.</param>
    public static bool Is(JsonElement visit, string userAgent, string? provider)
    {
        if (Surely(visit, userAgent) || userAgent.Length == 0 || Machine().IsMatch(userAgent)) return true;
        // The archive renderer sends a normal Chrome user agent. Neither its network
        // nor software rendering alone is evidence of a crawler.
        if (provider == "Internet Archive" && Text(visit, "tz") == "Etc/Unknown" &&
            Text(visit, "gpu")?.Contains("SwiftShader", StringComparison.OrdinalIgnoreCase) == true) return true;
        var app = Text(visit, "app");
        // the desktop app from before it said what it was
        if (app == null && userAgent.Contains("Electron/", StringComparison.Ordinal)) return true;
        bool From(string network) => provider?.StartsWith(network, StringComparison.OrdinalIgnoreCase) == true;
        bool Agent(string word) => userAgent.Contains(word, StringComparison.Ordinal);
        // Each rule below needs something that a person's own device never says. A network, a VPN, Private Relay, or a rented computer
        // alone is no reason: people play from offices, and through all of these.
        // App Review's iPhones and iPads hang on a cable ("wired") on Apple's own network, and TestFlight did not install the app. In
        // the hand of somebody at Apple they are on Wi-Fi or mobile data. The app says so a moment after the visit begins.
        if (app is "ios" or "ipados" && From("Apple Inc") && visit.TryGetProperty("hw", out var hw) && hw.ValueKind == JsonValueKind.Object
            && Text(hw, "network") == "wired" && Text(hw, "installer") != "testflight") return true;
        // One service opens the game in a rented browser every day and closes it after seconds: Linux on Leaseweb's network, with a slice
        // of an L40S card, and a page as large as the screen. A cloud gaming browser shares none but the kind of card.
        if (Agent("Linux") && From("Leaseweb") && RentedCard().IsMatch(Text(visit, "gpu") ?? "") && Bare(visit)) return true;
        // An iPhone tells a page of four processors at most, and nothing of its memory: with more it is a simulator, or another
        // browser that only says it is an iPhone (Facebook looks at posted links with one),
        if (app == null && Agent("iPhone") && (Number(visit, "cores") >= 8 || visit.TryGetProperty("mem", out _))) return true;
        // as is Chrome on a Mac with a touch screen: no Mac has one. (On an iPad, Chrome is called CriOS.)
        if (app == null && Agent("Macintosh") && Agent(" Chrome/") && Text(visit, "platform") == "ios") return true;
        // Facebook's other way to look at a link: Windows by name, Linux when asked. Somebody at work there has one or the other.
        if (app == null && From("Facebook") && Agent("Windows NT") && visit.TryGetProperty("ua", out var ua) && ua.ValueKind == JsonValueKind.Object && Text(ua, "platform") == "Linux") return true;
        // GitHub's machines try the apps on every change, from Microsoft's network. A browser there may be somebody at work.
        return app != null && (From("Microsoft Corp") || From("GitHub"));
    }
}
