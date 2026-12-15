using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Rooms;

/// <summary>
/// The race version the site serves now (docs/native/offline-updates.md): everyone in an online race must run it. Read
/// from race.txt in the folder the site is served from, so a deploy of the site alone and a rollback count at once,
/// and the server can never disagree with the site. Null when the site names none (a site from before race versions,
/// or a working tree in development): then only the protocol number is checked.
/// </summary>
public sealed partial class RaceVersion(IConfiguration config, IHostEnvironment env, ILogger<RaceVersion> log)
{
    /// <summary>How often the file is looked at (the tests look more often).</summary>
    internal static TimeSpan Every = TimeSpan.FromSeconds(2);

    readonly string? _file = (config["Kart:SiteRoot"] is { Length: > 0 } own ? own : config["Kart:StaticRoot"]) is { Length: > 0 } root
        ? Path.Combine(Path.GetFullPath(root, env.ContentRootPath), "race.txt") : null;
    volatile string? _current;
    long _readAt = long.MinValue;

    [GeneratedRegex("^[0-9a-f]{8,64}$")]
    private static partial Regex Pattern();

    public string? Current => _current;

    /// <summary>A device reporting <paramref name="version"/> may race now.</summary>
    public bool Fits(string version) => _current is not { } now || now == version;

    /// <summary>Looks at the file again if it is time. Returns true when the version changed. Called by the room ticker.</summary>
    public bool Refresh(bool force = false)
    {
        if (_file == null) return false;
        long now = Clock.Now;
        if (!force && _readAt != long.MinValue && now - _readAt < Every.TotalMilliseconds) return false;
        _readAt = now;
        string? next;
        try { next = File.ReadAllText(_file).Trim() is var text && Pattern().IsMatch(text) ? text : null; }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException) { next = null; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            log.LogWarning("Could not read {File}: {Why}", _file, e.Message);
            return false;   // keep what is known: a hiccup must not change the rule
        }
        if (next == _current) return false;
        log.LogInformation("Race version {Now} (was {Before})", next ?? "none", _current ?? "none");
        _current = next;
        return true;
    }
}
