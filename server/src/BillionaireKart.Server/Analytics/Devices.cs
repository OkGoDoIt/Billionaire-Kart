using System.Text.Json;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// What a visit was played on, in words: the model, the system and its version, and Wi-Fi or mobile data. Best effort,
/// from whatever says most: the app (which knows), then what Chrome and its relatives tell a page that asks, then the
/// user agent, then the screen. Names come from devices.tsv, which tools/gen-devices.mjs writes from Apple's and
/// Google's own lists; a device newer than the table shows as its own id.
/// </summary>
public static partial class Devices
{
    public sealed record Facts(string? Model, string? System, string? Connection);

    static readonly Lazy<(Dictionary<string, string> Ids, Dictionary<string, string> Screens, Dictionary<string, string> Models)> Table = new(Load);

    static (Dictionary<string, string>, Dictionary<string, string>, Dictionary<string, string>) Load()
    {
        Dictionary<string, string> ids = new(StringComparer.OrdinalIgnoreCase), screens = [], models = new(StringComparer.OrdinalIgnoreCase);
        using var stream = typeof(Devices).Assembly.GetManifestResourceStream("devices.tsv");
        if (stream == null) return (ids, screens, models);
        using var reader = new StreamReader(stream);
        while (reader.ReadLine() is { } line)
            if (line.Split('\t') is [var kind, var key, var name]) (kind switch { "id" => ids, "screen" => screens, _ => models })[key] = name;
        return (ids, screens, models);
    }

    [GeneratedRegex(@"Android [\d.]+; (?:[a-z]{2}[-_][A-Za-z]{2}; )?([^;)]+?)(?: Build/[^;)]*)?(?:; wv)?\)")]
    private static partial Regex AndroidModel();
    [GeneratedRegex(@"Android (\d+)(?:\.(\d+))?")]
    private static partial Regex AndroidVersion();
    [GeneratedRegex(@"(?:iPhone )?OS (\d+)_(\d+)")]
    private static partial Regex AppleVersion();
    [GeneratedRegex(@"Version/(\d+\.\d+)[\d.]* .*Safari/")]
    private static partial Regex SafariVersion();

    /// <param name="visit">What the game said about the visit (its context).</param>
    /// <param name="mobileNetwork">Whether the visit's address belongs to a network that is mainly a phone carrier's.</param>
    /// <summary>The screen whichever way it is held, "402x874@3". Safari's protection against fingerprinting gives every iPhone the
    /// same made-up screen (414 by 896); the page is still as wide as the real one, and only one kind of iPhone is.</summary>
    public static string? Screen(JsonElement visit)
    {
        static double[]? Pair(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Array && p.GetArrayLength() == 2 && p.EnumerateArray().All(x => x.ValueKind == JsonValueKind.Number) ? [.. p.EnumerateArray().Select(x => x.GetDouble()).Order()] : null;
        if (Pair(visit, "screen") is not { } s) return null;
        double dpr = visit.TryGetProperty("dpr", out var d) && d.ValueKind == JsonValueKind.Number ? Math.Round(d.GetDouble()) : 1;
        if (s is [414, 896] && Pair(visit, "view") is { } v && v[0] != 414)
        {
            var like = Table.Value.Screens.Keys.Where(k => k.StartsWith($"{v[0]}x", StringComparison.Ordinal) && k.EndsWith($"@{dpr}", StringComparison.Ordinal)).ToList();
            if (like.Count == 1) return like[0];
        }
        return $"{s[0]}x{s[1]}@{dpr}";
    }

    public static Facts Read(JsonElement visit, string userAgent, bool mobileNetwork)
    {
        var app = Object(visit, "hw");
        var hints = Object(visit, "ua");
        string platform = Text(visit, "platform") ?? "", device = Text(visit, "device") ?? "", os = Text(visit, "app") ?? "";
        bool handheld = device is "phone" or "tablet";
        var system = SystemOf(app, hints, userAgent, platform, device, os);
        // a browser on a computer names no model: which kind of computer is as far as it goes
        var model = Model(visit, app, hints, userAgent, platform, device)
            ?? (device != "desktop" ? null : system?.Split(' ')[0] switch { "macOS" => "Mac", "Windows" => "Windows PC", "ChromeOS" => "Chromebook", "Linux" => "Linux PC", _ => null });
        return new Facts(Cut(model), Cut(system), ConnectionOf(visit, app, handheld && mobileNetwork));
    }

    static string? Model(JsonElement visit, JsonElement? app, JsonElement? hints, string userAgent, string platform, string device)
    {
        if (Text(app, "model") is { } id) return Named(id, Text(app, "maker"));
        if (Text(hints, "model") is { } told) return Named(told, null);
        if (platform == "ios" && visit.TryGetProperty("screen", out var s) && s.ValueKind == JsonValueKind.Array && s.GetArrayLength() == 2
            && s[0].TryGetInt32(out int w) && s[1].TryGetInt32(out int h) && visit.TryGetProperty("dpr", out var d) && d.TryGetDouble(out double dpr))
            return Screen(visit) is { } real && Table.Value.Screens.GetValueOrDefault(real) is { } byPage ? byPage : Table.Value.Screens.GetValueOrDefault($"{Math.Min(w, h)}x{Math.Max(w, h)}@{Math.Round(dpr):0}") ?? (device == "tablet" ? "iPad" : "iPhone");
        // Firefox, Samsung's browser, and others still name an Android phone in the user agent; Chrome says "K" for all of them
        if (AndroidModel().Match(userAgent) is { Success: true } m && m.Groups[1].Value is { Length: > 1 } name && name is not ("Mobile" or "Tablet")) return Named(name.Trim(), null);
        return null;
    }

    static string Named(string id, string? maker)
    {
        var t = Table.Value;
        if (t.Ids.TryGetValue(id, out var apple)) return apple;
        if (t.Models.TryGetValue(id, out var name)) return name;
        return maker is { Length: > 0 } && !id.StartsWith(maker, StringComparison.OrdinalIgnoreCase) ? $"{char.ToUpperInvariant(maker[0])}{maker[1..]} {id}" : id;
    }

    static string? SystemOf(JsonElement? app, JsonElement? hints, string userAgent, string platform, string device, string os)
    {
        if (Text(app, "osVersion") is { } version)
            return $"{os switch { "ios" => "iOS", "ipados" => "iPadOS", "tvos" => "tvOS", "android" => "Android", "macos" => "macOS", "windows" => "Windows", "linux" => "Linux", _ => os }} {Short(version)}".Trim();
        if (Text(hints, "platform") is { } name)
        {
            var v = Text(hints, "version") ?? "";
            int major = int.TryParse(v.Split('.')[0], out int n) ? n : 0;
            if (name == "Windows") return major >= 13 ? "Windows 11" : major > 0 ? "Windows 10" : "Windows";   // Chrome counts Windows 11 from 13
            return name is "Android" or "macOS" && major > 0 ? $"{name} {Short(v)}" : name is "Chrome OS" or "Chromium OS" ? "ChromeOS" : name;
        }
        if (platform == "ios")
        {
            string family = device == "tablet" ? "iPadOS" : "iOS";
            // Safari's own version is the system's; the version the user agent gives for the system stopped at 18
            if (SafariVersion().Match(userAgent) is { Success: true } s) return $"{family} {Short(s.Groups[1].Value)}";
            return AppleVersion().Match(userAgent) is { Success: true } a && a.Groups[1].Value != "18" ? $"{family} {a.Groups[1].Value}.{a.Groups[2].Value}" : family;
        }
        if (AndroidVersion().Match(userAgent) is { Success: true } droid) return $"Android {droid.Groups[1].Value}";
        return userAgent.Contains("Windows NT", StringComparison.Ordinal) ? "Windows" : userAgent.Contains("Macintosh", StringComparison.Ordinal) ? "macOS" : userAgent.Contains("CrOS", StringComparison.Ordinal) ? "ChromeOS" : userAgent.Contains("Linux", StringComparison.Ordinal) ? "Linux" : null;
    }

    /// <summary>"wifi", "cellular", or "wired" where the app or the browser says; "cellular?" for a phone whose address is a phone carrier's.</summary>
    static string? ConnectionOf(JsonElement visit, JsonElement? app, bool carrier) => (Text(app, "network") ?? Text(visit, "net_type")) switch
    {
        "wifi" => "wifi",
        "cellular" => "cellular",
        "wired" or "ethernet" => "wired",
        _ => carrier ? "cellular?" : null,
    };

    /// <summary>"18.6.2" as "18.6", "16.0.0" as "16".</summary>
    static string Short(string version)
    {
        var p = version.Split('.');
        return p.Length > 1 && p[1] != "0" ? $"{p[0]}.{p[1]}" : p[0];
    }

    /// <summary>The browser by its user agent, in the game's own words for them (src/ui/install.js).</summary>
    public static string? Browser(string userAgent) =>
        userAgent.Contains("Edg/", StringComparison.Ordinal) || userAgent.Contains("EdgA/", StringComparison.Ordinal) ? "edge"
        : userAgent.Contains("Firefox/", StringComparison.Ordinal) || userAgent.Contains("FxiOS/", StringComparison.Ordinal) ? "firefox"
        : userAgent.Contains("Chrome/", StringComparison.Ordinal) || userAgent.Contains("CriOS/", StringComparison.Ordinal) ? "chrome"
        : userAgent.Contains("Safari/", StringComparison.Ordinal) ? "safari" : null;

    static string? Cut(string? s) => s is { Length: > 100 } ? s[..100] : string.IsNullOrWhiteSpace(s) ? null : s;
    static JsonElement? Object(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Object ? p : null;
    static string? Text(JsonElement? o, string name) => o is { } e && e.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String && p.GetString() is { } s && s.Trim() is { Length: > 0 and <= 120 } t && !t.Contains('\0') ? t : null;
}
