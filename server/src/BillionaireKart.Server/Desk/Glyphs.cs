using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>One small picture for each value that has one, the same everywhere: a flag, a track, a racer, a device, a system, or where somebody came from.
/// What has no picture of its own (a step, a day, a release) gets none, so a picture always tells something.</summary>
public static class Glyphs
{
    static readonly Dictionary<string, string> Lines = new()
    {
        ["chrome"] = "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><circle cx=\"12\" cy=\"12\" r=\"3.5\"/><path d=\"M12 8.5h7.7M9 13.7 5.2 7M15 13.7 11.2 20.4\"/>",
        ["safari"] = "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"m15.8 8.2-2.3 5.3-5.3 2.3 2.3-5.3z\"/>",
        ["firefox"] = "<path d=\"M12 20.5a7.6 7.6 0 0 1-7.6-7.6c0-3 1.3-4.6 2-6.9.9.6 1.4 1.3 1.7 2.2C9 5.5 11 4 13 3.5c-.4 2.4 1 3.4 2.6 4.7 2 1.6 4 3 4 5.6a7.6 7.6 0 0 1-7.6 6.7z\"/><path d=\"M9 14.5a3.2 3.2 0 0 0 6.3 0\"/>",
        ["edge"] = "<path d=\"M20.5 12.5A8.5 8.5 0 1 0 14 20.3c-3.6.3-5.6-2-5.6-4.7 0-2.4 1.6-4.1 3.9-4.1 2 0 3 1.3 3 2.5h4.7c.4 0 .5-.6.5-1.5z\"/>",
        ["home"] = "<rect x=\"6.5\" y=\"3\" width=\"11\" height=\"18\" rx=\"2\"/><path d=\"M12 9v6M9 12h6\"/>",
        ["globe"] = "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17\"/>",
        ["mail"] = "<rect x=\"3.5\" y=\"5.5\" width=\"17\" height=\"13\" rx=\"2\"/><path d=\"m4 7 8 6 8-6\"/>", ["share"] = "<path d=\"M12 14.5V4M8 7.5 12 3.5l4 4M6 11.5H5v8.5h14v-8.5h-1\"/>", ["door"] = "<path d=\"M6 20.5v-17h9v17M4 20.5h16M12 12v.1\"/>", ["unknown"] = "<circle cx=\"12\" cy=\"12\" r=\"8.5\" stroke-dasharray=\"2.5 3\"/>",
        ["chat"] = "<path d=\"M4 5.5h16v11H11l-4 3.5v-3.5H4z\"/>",
        ["touch"] = "<path d=\"M9 13V5.5a1.5 1.5 0 0 1 3 0V11l5 1c1.3.3 2 1.2 2 2.5 0 2-.5 4-1.5 6h-6.5c-1.5-1.5-3-3.5-4.5-6 .8-1.2 1.8-1.2 2.5-.5z\"/>", ["keyboard"] = "<rect x=\"2.5\" y=\"6.5\" width=\"19\" height=\"11\" rx=\"2\"/><path d=\"M6 10h.1M9 10h.1M12 10h.1M15 10h.1M18 10h.1M8 14h8\"/>", ["pad"] = "<path d=\"M8 7.5h8c3 0 4.5 3 5 7 .3 2.5-2.5 3.3-4 1.5L15.5 14h-7L7 16c-1.5 1.8-4.3 1-4-1.5.5-4 2-7 5-7zM8 9.7v2.6M6.7 11h2.6M15.5 10.2v.1M17 11.7v.1\"/>",
        ["bot"] = "<rect x=\"5\" y=\"8\" width=\"14\" height=\"10.5\" rx=\"2.5\"/><path d=\"M12 8V4.5M9.5 12.5v.5M14.5 12.5v.5M9.5 15.8h5\"/>",
        ["wifi"] = "<path d=\"M3.5 10a12 12 0 0 1 17 0M6.5 13.3a7.8 7.8 0 0 1 11 0M9.5 16.5a3.6 3.6 0 0 1 5 0M12 19.5v.1\"/>", ["mast"] = "<path d=\"M12 13v7.5M8.5 9.5a5 5 0 0 0 0 6M15.5 9.5a5 5 0 0 1 0 6M5.8 6.8a9 9 0 0 0 0 11.4M18.2 6.8a9 9 0 0 1 0 11.4M12 12.4v.1\"/>",
    };
    static readonly Dictionary<string, string> Systems = new()
    {
        ["apple"] = "<path d=\"M12.15 6.9c-.95 0-2.42-1.08-3.96-1.04-2.04.03-3.91 1.18-4.96 3.01-2.12 3.68-.55 9.1 1.52 12.09 1.01 1.45 2.21 3.09 3.79 3.04 1.52-.07 2.09-.99 3.94-.99 1.83 0 2.35.99 3.96.95 1.64-.03 2.68-1.48 3.68-2.95 1.15-1.69 1.63-3.33 1.66-3.41-.04-.01-3.18-1.22-3.22-4.86-.03-3.04 2.48-4.49 2.6-4.56-1.43-2.09-3.62-2.32-4.39-2.38-2-.16-3.68 1.09-4.61 1.09zM15.53 3.83c.84-1.01 1.4-2.43 1.25-3.83-1.21.05-2.66.8-3.53 1.82-.78.9-1.45 2.34-1.27 3.71 1.34.1 2.71-.69 3.55-1.7\"/>",
        ["android"] = "<path d=\"M7.2 4.2 8.9 7.1A9.6 9.6 0 0 1 12 6.5c1.1 0 2.2.2 3.1.6l1.7-2.9.9.5-1.7 3A9.5 9.5 0 0 1 21.5 16.5h-19A9.5 9.5 0 0 1 8 7.7l-1.7-3zM7.8 11.8a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm8.4 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z\" fill-rule=\"evenodd\"/>",
        ["windows"] = "<path d=\"M3.5 5.5 11 4.4v7.1H3.5zM12 4.3 20.5 3v8.5H12zM3.5 12.5H11v7.1l-7.5-1.1zM12 12.5h8.5V21L12 19.7z\"/>",
        ["linux"] = "<path d=\"M12 2.5c-2.6 0-3.9 1.8-3.9 4.4 0 2.3-.1 3.3-1.5 5.3-1.3 1.9-2.1 3.7-1.9 5.8l-1.5 1.6c.8 1.5 3 2 4.6 1.7.9.6 2.5.9 4.2.9s3.3-.3 4.2-.9c1.6.3 3.8-.2 4.6-1.7L19.3 18c.2-2.1-.6-3.9-1.9-5.8-1.4-2-1.5-3-1.5-5.3 0-2.6-1.3-4.4-3.9-4.4zM10.4 6a.9.9 0 1 1 0 1.9.9.9 0 0 1 0-1.9zm3.2 0a.9.9 0 1 1 0 1.9.9.9 0 0 1 0-1.9zM12 8.6l1.7 1L12 10.8l-1.7-1.2zM12 12c2.4 0 4 2.6 4 5.2 0 1.7-1.8 2.6-4 2.6s-4-.9-4-2.6C8 14.6 9.6 12 12 12z\" fill-rule=\"evenodd\"/>",
    };
    static Markup Line(string n) => Markup.Of($"<svg class=\"i gl\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">{Markup.Raw(Lines[n])}</svg>");
    static Markup Filled(string n) => Markup.Of($"<svg class=\"gl full\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">{Markup.Raw(Systems[n])}</svg>");
    static Markup Own(string n) => Draw.Icon(n, "gl");
    static Markup Picture(string src, string cls) => Markup.Of($"<img class=\"gp {cls}\" src=\"{src}\" alt=\"\" loading=\"lazy\">");
    static Markup Dot(string color) => Markup.Of($"<i class=\"d gd\" style=\"--c:{color}\"></i>");
    static readonly Markup Game = Picture("/assets/icons/icon-192.png", "sq");

    /// <summary>A tile in the site's color with its letter: quicker to know than any drawing of a speech bubble.</summary>
    static readonly Dictionary<string, (string Color, string Letter)> Sites = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Reddit"] = ("#ff4500", "r"), ["Hacker News"] = ("#f0652f", "Y"), ["Google"] = ("#4285f4", "G"), ["Bing"] = ("#0c8484", "b"), ["DuckDuckGo"] = ("#de5833", "D"), ["Discord"] = ("#5865f2", "D"), ["YouTube"] = ("#e62117", "▶"), ["X"] = ("#111111", "X"), ["Twitter"] = ("#111111", "X"), ["TikTok"] = ("#111111", "♪"), ["Instagram"] = ("#c13584", "◎"), ["ChatGPT"] = ("#10815f", "C"),
        ["Bluesky"] = ("#0a6fe0", "B"), ["itch.io"] = ("#dd4a4a", "i"), ["Facebook"] = ("#0866ff", "f"), ["LinkedIn"] = ("#0a66c2", "in"), ["Threads"] = ("#111111", "@"), ["Product Hunt"] = ("#da552f", "P"), ["GitHub"] = ("#24292f", "G"), ["Yahoo"] = ("#5f01d1", "Y"), ["Claude"] = ("#c96442", "C"), ["Perplexity"] = ("#1f6f78", "P"), ["WhatsApp"] = ("#1a9e4b", "W"), ["Telegram"] = ("#2292cc", "T"),
    };
    static Markup Way(string k) => k switch
    {
        "Our app" => Game, "Not known" => Line("unknown"), "A friend’s room" => Line("door"), "A friend’s link" => Own("link"), "A friend’s shared result" => Line("share"), "A friend’s screen" => Own("tv"),
        _ when Sites.TryGetValue(k, out var s) || Sites.TryGetValue(k.Split(',')[0], out s) => Markup.Of($"<i class=\"gt\" style=\"background:{s.Color}\" aria-hidden=\"true\">{s.Letter}</i>"),
        _ when k.StartsWith("Newsletter", StringComparison.OrdinalIgnoreCase) || k.Contains("mail", StringComparison.OrdinalIgnoreCase) => Line("mail"), _ when k.Contains("chat", StringComparison.OrdinalIgnoreCase) || k.Contains("messag", StringComparison.OrdinalIgnoreCase) => Line("chat"), _ => Line("globe"),
    };
    static Markup KindIcon(string? kind) => Own(kind is "phone" or "tablet" or "tv" ? kind : "computer");
    static string? SystemOf(string k) => k.StartsWith("iOS", StringComparison.Ordinal) || k.StartsWith("iP", StringComparison.Ordinal) || k.StartsWith("Mac", StringComparison.OrdinalIgnoreCase) || k.StartsWith("Apple", StringComparison.Ordinal) || k.StartsWith("tvOS", StringComparison.Ordinal) ? "apple" : k.StartsWith("Android", StringComparison.Ordinal) ? "android" : k.StartsWith("Windows", StringComparison.Ordinal) ? "windows" : k.StartsWith("Linux", StringComparison.Ordinal) || k.StartsWith("SteamOS", StringComparison.Ordinal) || k.StartsWith("Ubuntu", StringComparison.Ordinal) ? "linux" : null;

    /// <summary>What kind of thing a device is, from the visits themselves.</summary>
    static string KindOfModel(DeskBook b, string model) => b.Keep("kinds", () => b.Visits.GroupBy(v => v.Model).ToDictionary(g => g.Key, g => g.First().Kind)).GetValueOrDefault(model) ?? KindAlone(b, model);
    /// <summary>For a device that no visit is known of, only reports.</summary>
    static string KindAlone(DeskBook b, string model) => b.Keep("kinds:" + model, () => model.StartsWith("iPad", StringComparison.Ordinal) || model.Contains(" Tab ", StringComparison.Ordinal) ? "tablet" : model.StartsWith("iPhone", StringComparison.Ordinal) || b.Reports.Exists(r => r.Model == model && (r.System?.StartsWith("Android", StringComparison.Ordinal) == true || r.System?.StartsWith("iOS", StringComparison.Ordinal) == true)) ? "phone" : "computer");

    public static Markup Of(DeskBook b, string dim, string? v) => v is null or Counted.Others or Counted.Without ? Markup.Empty : dim switch
    {
        "where" => Draw.FlagGlyph(v), "city" => Draw.FlagGlyph(b.CityCountry.GetValueOrDefault(v)), "region" => Draw.FlagGlyph(v[(v.LastIndexOf('|') + 1)..]), "came" => Way(b.LinkSites.GetValueOrDefault(v, v)),
        "track" => Names.IsTrack(v) ? Picture($"/assets/tracks/{v}.webp", "tr") : Markup.Empty, "racer" => Names.IsRacer(v) ? Picture($"/assets/portraits/{v}.webp", "sq") : Markup.Empty,
        "on" => KindIcon(v), "model" => v.StartsWith("Steam Deck", StringComparison.Ordinal) ? Line("pad") : KindIcon(KindOfModel(b, v)), "system" => SystemOf(v) is { } s ? Filled(s) : Line("unknown"), "version" => SystemOf(v) is { } s ? Filled(s) : Markup.Empty,
        "app" => v switch { "our app" => Game, "Chrome" => Line("chrome"), "Safari" => Line("safari"), "Firefox" => Line("firefox"), "Edge" => Line("edge"), "Home Screen" => Line("home"), _ => Line("globe") },
        "connection" => v == "wifi" ? Line("wifi") : v.StartsWith("cellular", StringComparison.Ordinal) ? Line("mast") : Markup.Empty,
        "controls" => v switch { "touch" => Line("touch"), "keyboard" => Line("keyboard"), "pad" => Line("pad"), "phone" => Own("phone"), _ => Markup.Empty },
        "place" => Markup.Of($"<span class=\"gf\" aria-hidden=\"true\">{v switch { "1" => "🥇", "2" => "🥈", "3" => "🥉", _ => "" }}</span>"), "online" => v == "online" ? Own("people") : Line("bot"),
        "end" => v is "finished" or "going" ? Markup.Raw("<i class=\"d gd\"></i>") : Markup.Raw(Draw.Ending(v).ToString().Replace("class=\"d ", "class=\"d gd ")),
        "kind" => Dot(Colors.Of("kind", v, 0)), "problem" => Dot(Colors.Of("kind", b.Problems.FirstOrDefault(p => p.Id.ToString(System.Globalization.CultureInfo.InvariantCulture) == v)?.Group ?? "", 0)),
        "back" => Markup.Of($"<i class=\"d gd {(v == "new" ? "o" : "")}\"></i>"), _ => Markup.Empty,
    };
}

/// <summary>One color for one value, everywhere. What means something keeps its own color, a racer has the one from the game, and the rest take the series in order.</summary>
public static class Colors
{
    static readonly Dictionary<string, Dictionary<string, string>> Own = new()
    {
        ["kind"] = new() { ["crash"] = "var(--bad)", ["gone"] = "var(--q1)", ["error"] = "var(--s4)", ["freeze"] = "var(--s2)", ["start"] = "var(--s5)", ["picture"] = "var(--s1)", ["online"] = "var(--s3)", ["tv"] = "var(--q3)", ["file"] = "var(--s6)", ["app"] = "var(--other)" },
        ["far"] = new() { ["found"] = "var(--other)", ["opened"] = "var(--q1)", ["started"] = "var(--q2)", ["finished"] = "var(--q3)", ["again"] = "var(--accent)" },
        ["back"] = new() { ["back"] = "var(--accent)", ["new"] = "var(--soft)" }, ["end"] = new() { ["finished"] = "var(--accent)", ["restarted"] = "var(--again)", ["quit"] = "var(--ink)", ["crashed"] = "var(--bad)", ["closed"] = "var(--edge)", ["going"] = "var(--soft)" },
        ["on"] = new() { ["phone"] = "var(--s1)", ["computer"] = "var(--s2)", ["tablet"] = "var(--s3)", ["tv"] = "var(--s4)" }, ["online"] = new() { ["online"] = "var(--s1)", ["alone"] = "var(--other)" }, ["skill"] = new() { ["easy"] = "var(--q1)", ["normal"] = "var(--q2)", ["hard"] = "var(--q3)" },
        ["beta"] = new() { ["yes"] = "var(--s1)", ["no"] = "var(--other)" }, ["tv"] = new() { ["yes"] = "var(--s1)", ["no"] = "var(--other)" },
    };
    public static string Of(string dim, string v, int i) => v is Counted.Without ? "var(--base)" : v is Counted.Others ? "var(--other)" : Own.TryGetValue(dim, out var own) && own.TryGetValue(v, out var c) ? c : dim == "racer" && Names.Paint(v) is { } paint ? paint : i < 6 ? $"var(--s{i + 1})" : "var(--other)";
}
