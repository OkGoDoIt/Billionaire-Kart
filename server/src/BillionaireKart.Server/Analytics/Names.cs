using System.Globalization;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// What the game calls its tracks, racers, and cups, read from the game's own files (embedded at build, as the handle
/// titles are): the roster, the cups, and each track's share page. An id the build does not know is shown in words
/// made from the id, so a new track reads sensibly until the server is next built.
/// </summary>
public static partial class Names
{
    static readonly Dictionary<string, string> Tracks = LoadTracks();
    static readonly Dictionary<string, string> Racers = Load("racer-words.js", RacerPattern());
    static readonly Dictionary<string, string> Paints = Load("racers.js", PaintPattern());
    static readonly Dictionary<string, string> Cups = Load("cups.js", CupPattern());

    [GeneratedRegex(@"^  ([a-z0-9]+): \{\s*name: '((?:[^'\\]|\\.)+)'", RegexOptions.Multiline)]
    private static partial Regex RacerPattern();
    [GeneratedRegex(@"^  R\('([a-z0-9]+)', \[[^\]]*\], \[0x([0-9a-f]{6})\b", RegexOptions.Multiline)]
    private static partial Regex PaintPattern();
    [GeneratedRegex(@"id:\s*'([a-z0-9-]+)',\s*name:\s*'((?:[^'\\]|\\.)+)'")]
    private static partial Regex CupPattern();
    [GeneratedRegex(@"<title>[^<]*?—\s*([^<]+)</title>")]
    private static partial Regex TrackTitle();

    public static string Track(string id) => Tracks.GetValueOrDefault(id) ?? Words(id);
    public static string Racer(string id) => Racers.GetValueOrDefault(id) ?? Words(id);
    public static string Cup(string id) => Cups.GetValueOrDefault(id) ?? Words(id);
    public static bool IsTrack(string id) => Tracks.ContainsKey(id);
    /// <summary>Every track, by its name.</summary>
    public static IEnumerable<string> AllTracks => Tracks.OrderBy(t => t.Value, StringComparer.OrdinalIgnoreCase).Select(t => t.Key);
    /// <summary>The racer's own color, the one the game gives them: "#d8322a".</summary>
    public static string? Paint(string id) => Paints.TryGetValue(id, out var c) ? "#" + c : null;
    public static bool IsRacer(string id) => Racers.ContainsKey(id);

    /// <summary>"mars-colony" as "Mars Colony".</summary>
    public static string Words(string id) =>
        string.Join(' ', id.Split('-', '_').Where(w => w.Length > 0).Select(w => char.ToUpper(w[0], CultureInfo.InvariantCulture) + w[1..]));

    static string? Read(string name)
    {
        using var stream = typeof(Names).Assembly.GetManifestResourceStream(name);
        return stream == null ? null : new StreamReader(stream).ReadToEnd();
    }

    static Dictionary<string, string> Load(string resource, Regex pattern) =>
        pattern.Matches(Read(resource) ?? "").GroupBy(m => m.Groups[1].Value).ToDictionary(g => g.Key, g => g.First().Groups[2].Value.Replace("\\'", "'"));

    static Dictionary<string, string> LoadTracks()
    {
        var names = new Dictionary<string, string>();
        foreach (var resource in typeof(Names).Assembly.GetManifestResourceNames().Where(n => n.StartsWith("track/", StringComparison.Ordinal)))
        {
            var id = resource["track/".Length..].Split('/', '\\')[0];
            if (TrackTitle().Match(Read(resource) ?? "") is { Success: true } m) names[id] = System.Net.WebUtility.HtmlDecode(m.Groups[1].Value.Trim());
        }
        return names;
    }
}
