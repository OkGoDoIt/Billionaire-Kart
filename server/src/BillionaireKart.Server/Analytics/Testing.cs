using System.Text.Json;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// Which visits are our own testing, and nobody playing: they are kept, marked <c>automated</c>, and left out of every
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

    static bool Flag(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.True;
    static string? Text(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;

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
        // GitHub's machines try the apps on every change, from Microsoft's network. A browser there may be somebody at work.
        return app != null && provider != null && (provider.StartsWith("Microsoft Corp", StringComparison.OrdinalIgnoreCase) || provider.StartsWith("GitHub", StringComparison.OrdinalIgnoreCase));
    }
}
