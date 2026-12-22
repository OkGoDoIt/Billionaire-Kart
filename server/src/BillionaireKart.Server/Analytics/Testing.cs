using System.Text.Json;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// Which visits are our own testing, and nobody playing: they are kept, marked <c>automated</c>, and left out of every
/// figure. A test browser says it is driven; the rest is known by where it runs. The admin can mark anyone else on their
/// page ("This is testing"), and that browser or app stays marked.
/// </summary>
public static partial class Testing
{
    /// <summary>Crawlers, page fetchers ("compatible; Shap-User/0.1.0": no browser has said that word since Internet Explorer), headless
    /// browsers, and the browser pane inside the Claude desktop app, where the game is built ("Claude/19.9").</summary>
    [GeneratedRegex(@"bot|\bcompatible;|crawl|spider|headless|lighthouse|preview|facebookexternalhit|playwright|puppeteer|\bClaude/\d", RegexOptions.IgnoreCase)]
    private static partial Regex Machine();

    /// <param name="visit">What the game said of the visit.</param>
    /// <param name="provider">Whose network its address is on.</param>
    public static bool Is(JsonElement visit, string userAgent, string? provider)
    {
        static bool Flag(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.True;
        static string? Text(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String ? p.GetString() : null;
        if (userAgent.Length == 0 || Machine().IsMatch(userAgent) || Flag(visit, "webdriver")) return true;
        if (visit.TryGetProperty("hw", out var hw) && hw.ValueKind == JsonValueKind.Object && Flag(hw, "emulator")) return true;
        // The archive renderer sends a normal Chrome user agent. Neither its network
        // nor software rendering alone is evidence of a crawler.
        if (provider == "Internet Archive" && Text(visit, "tz") == "Etc/Unknown" &&
            Text(visit, "gpu")?.Contains("SwiftShader", StringComparison.OrdinalIgnoreCase) == true) return true;
        var app = Text(visit, "app");
        // a development build of an app, and the desktop app from before it said what it was
        if (Text(visit, "app_store") == "dev" || app == null && userAgent.Contains("Electron/", StringComparison.Ordinal)) return true;
        // GitHub's machines try the apps on every change, from Microsoft's network. A browser there may be somebody at work.
        return app != null && provider != null && (provider.StartsWith("Microsoft Corp", StringComparison.OrdinalIgnoreCase) || provider.StartsWith("GitHub", StringComparison.OrdinalIgnoreCase));
    }
}
