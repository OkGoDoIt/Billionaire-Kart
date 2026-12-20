using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Rooms;

/// <summary>What a kept version of the game has in it: the site's newer tracks and racers are not among them.</summary>
public sealed record KeptVersion(IReadOnlySet<string> Tracks, IReadOnlySet<string> Racers, bool PrivatePlay, string? Rules);

/// <summary>
/// The race versions the site has (docs/native/offline-updates.md): the one it serves now, and the ones it keeps for the
/// store builds of the game, which cannot update themselves. Kept builds can share rules while running different files. Read from the
/// folder the site is served from (race.txt, and v/&lt;race version&gt;/), so a deploy of the site alone and a rollback
/// count at once, and the server can never disagree with the site. Current is null when the site names none (a site from
/// before race versions, or a working tree in development): then only the protocol number is checked.
/// </summary>
public sealed partial class RaceVersion(IConfiguration config, IHostEnvironment env, ILogger<RaceVersion> log)
{
    /// <summary>How often the folder is looked at (the tests look more often).</summary>
    internal static TimeSpan Every = TimeSpan.FromSeconds(2);

    readonly string? _root = (config["Kart:SiteRoot"] is { Length: > 0 } own ? own : config["Kart:StaticRoot"]) is { Length: > 0 } root
        ? Path.GetFullPath(root, env.ContentRootPath) : null;
    volatile string? _current;
    volatile IReadOnlyDictionary<string, KeptVersion> _kept = new Dictionary<string, KeptVersion>();
    long _readAt = long.MinValue;

    [GeneratedRegex("^[0-9a-f]{8,64}$")]
    private static partial Regex Pattern();

    public string? Current => _current;
    public IReadOnlyDictionary<string, KeptVersion> Kept => _kept;

    /// <summary>A device reporting <paramref name="version"/> may race now, in a room that runs it.</summary>
    public bool Runs(string version) => _current is not { } now || now == version || _kept.ContainsKey(version);

    // Only the deploy supplies these rules. Unknown, mixed and retired builds cannot
    // claim compatibility by naming a rules group in their hello.
    public bool Compatible(string a, string b)
    {
        var kept = _kept;
        return a == b || (kept.TryGetValue(a, out var x) && kept.TryGetValue(b, out var y) &&
            x.Rules != null && x.Rules == y.Rules && x.PrivatePlay == y.PrivatePlay &&
            x.Tracks.SetEquals(y.Tracks) && x.Racers.SetEquals(y.Racers));
    }

    /// <summary>Looks at the folder again if it is time. Returns true when something changed. Called by the room ticker.</summary>
    public bool Refresh(bool force = false)
    {
        if (_root == null) return false;
        long now = Clock.Now;
        if (!force && _readAt != long.MinValue && now - _readAt < Every.TotalMilliseconds) return false;
        _readAt = now;
        string? next;
        Dictionary<string, KeptVersion> kept;
        try
        {
            // in this order: a deploy between the two must never show the new version without the ones kept beside it
            next = Named(_root);
            kept = ReadKept();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            log.LogWarning("Could not read {Folder}: {Why}", _root, e.Message);
            return false;   // keep what is known: a hiccup must not change the rule
        }
        bool same = kept.Count == _kept.Count && kept.All(kv => _kept.TryGetValue(kv.Key, out var old) &&
            old.Rules == kv.Value.Rules && old.PrivatePlay == kv.Value.PrivatePlay &&
            old.Tracks.SetEquals(kv.Value.Tracks) && old.Racers.SetEquals(kv.Value.Racers));
        if (next == _current && same) return false;
        log.LogInformation("Race version {Now} (was {Before}), kept: {Kept}", next ?? "none", _current ?? "none", kept.Count == 0 ? "none" : string.Join(", ", kept.Keys));
        _kept = kept;
        _current = next;
        return true;
    }

    /// <summary>The version that a folder's race.txt names, or null.</summary>
    static string? Named(string folder, string file = "race.txt")
    {
        try { return File.ReadAllText(Path.Combine(folder, file)).Trim() is var text && Pattern().IsMatch(text) ? text : null; }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException) { return null; }
    }

    Dictionary<string, KeptVersion> ReadKept()
    {
        var kept = new Dictionary<string, KeptVersion>();
        var parent = new DirectoryInfo(Path.Combine(_root!, "v"));
        if (!parent.Exists) return kept;
        foreach (var dir in parent.EnumerateDirectories())
        {
            // one that is cut short or holds something else is no use to anyone: the store build is told to update instead
            if (Named(dir.FullName) != dir.Name || !File.Exists(Path.Combine(dir.FullName, "index.html"))) continue;
            IReadOnlySet<string> Names(string sub, string ext) => Directory.Exists(Path.Combine(dir.FullName, sub))
                ? Directory.EnumerateFiles(Path.Combine(dir.FullName, sub), "*" + ext).Select(f => Path.GetFileNameWithoutExtension(f)).ToHashSet() : new HashSet<string>();
            var has = new KeptVersion(Names("src/tracks", ".js"), Names("assets/portraits", ".webp"),
                File.Exists(Path.Combine(dir.FullName, "src", "ui", "private.js")), Named(dir.FullName, "rules.txt"));
            if (has.Tracks.Count > 0 && has.Racers.Count > 0) kept[dir.Name] = has;
        }
        return kept;
    }
}
