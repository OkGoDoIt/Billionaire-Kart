using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Problems;

/// <summary>
/// Notices each version of the site as it goes live, whichever way it was deployed: writes down since when, so that "fixed
/// in" has an order to go by, and puts its source maps away. Looks at the folder the site is served from, as RaceVersion does.
/// </summary>
public sealed class ReleaseWatch(IConfiguration config, IHostEnvironment env, IServiceScopeFactory scopes, SourceMaps maps, SettingsService settings, ILogger<ReleaseWatch> log) : BackgroundService
{
    internal static TimeSpan Every = TimeSpan.FromSeconds(15);
    readonly string? _root = (config["Kart:SiteRoot"] is { Length: > 0 } own ? own : config["Kart:StaticRoot"]) is { Length: > 0 } root ? Path.GetFullPath(root, env.ContentRootPath) : null;
    volatile string? _current;

    /// <summary>The version the site serves now; null when it names none (a working tree).</summary>
    public string? Current => _current;

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        if (_root == null) return;
        bool first = true;
        var pruned = DateTimeOffset.MinValue;
        while (!stop.IsCancellationRequested)
        {
            try
            {
                // Pin the directory before reading its stamp and maps. A deploy can swap the link mid-scan.
                var target = new DirectoryInfo(_root).ResolveLinkTarget(true) as DirectoryInfo;
                string folder = target?.FullName ?? _root;
                if (Named(folder) is { } sha && sha != _current)
                {
                    using (var scope = scopes.CreateScope())
                    {
                        var now = DateTimeOffset.UtcNow;
                        await scope.ServiceProvider.GetRequiredService<KartDb>().Database.ExecuteSqlAsync($"INSERT INTO site_releases (sha, seen_at) VALUES ({sha}, {now}) ON CONFLICT (sha) DO NOTHING", stop);
                    }
                    await maps.KeepAsync(sha, folder, stop);
                    _current = sha;
                }
                // the versions that are still on the host from before this was here, each in its folder beside the live one
                if (first && target is { Parent: { Name: "releases" } parent })
                    foreach (var dir in parent.EnumerateDirectories()) if (Named(dir.FullName) is { } old) await maps.KeepAsync(old, dir.FullName, stop);
                first = false;
                if (DateTimeOffset.UtcNow - pruned > TimeSpan.FromDays(1)) { pruned = DateTimeOffset.UtcNow; maps.Prune(pruned.AddDays(-settings.Current.ProblemKeepDays)); }
            }
            catch (Exception e) when (e is not OperationCanceledException) { log.LogWarning("Could not look at the site's version: {Why}", e.Message); }
            await Task.Delay(Every, stop).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
        }
    }

    static string? Named(string folder)
    {
        try { return File.ReadAllText(Path.Combine(folder, "version.txt")).Trim() is { Length: >= 7 and <= 64 } s && s.All(char.IsAsciiHexDigitLower) ? s : null; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }
}
