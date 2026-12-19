using System.Text.Json;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Web;

/// <summary>
/// The real numbers the website's front page shows (GET /api/stats), counted from what the game reported and from rated
/// races. Each is counted per player, so a race between four people is four finishes and nothing is counted twice for
/// one person. Worked out at most once every few minutes, however many people are looking.
/// </summary>
public sealed class StatsService(IServiceScopeFactory scopes, SettingsService settings)
{
    static readonly TimeSpan Keep = TimeSpan.FromMinutes(5);
    readonly SemaphoreSlim _gate = new(1, 1);
    (DateTimeOffset At, string Json)? _last;
    int _forgotten;

    sealed record Totals(int Finishes, int Laps, int Hits);
    sealed record Favorite(string Id);
    sealed record Best(string Track, int Cc, double Seconds, int Title, int Number, string Racer);

    /// <summary>Counted afresh next time: someone deleted their data, and their name must not linger on the front page.</summary>
    public void Forget()
    {
        Interlocked.Increment(ref _forgotten);   // a count under way began before the deletion: it is not kept either
        _last = null;
    }

    public async Task<string> GetAsync()
    {
        if (_last is { } fresh && DateTimeOffset.UtcNow - fresh.At < Keep) return fresh.Json;
        await _gate.WaitAsync();
        try
        {
            if (_last is { } made && DateTimeOffset.UtcNow - made.At < Keep) return made.Json;
            while (true)
            {
                int at = Volatile.Read(ref _forgotten);
                var json = await CountAsync();
                _last = (DateTimeOffset.UtcNow, json);
                if (at == Volatile.Read(ref _forgotten)) return json;
                _last = null;   // someone deleted their data meanwhile: count again
            }
        }
        finally { _gate.Release(); }
    }

    async Task<string> CountAsync()
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        string[] tracks = [.. settings.Current.Tracks.Union(SettingDef.AllTracks)], racers = [.. settings.Current.Racers];
        // the game reports its own hits, so one race can only add a believable number of them
        var totals = await db.Database.SqlQuery<Totals>($"""
            SELECT (SELECT count(*) FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id WHERE NOT v.automated AND r.outcome = 'finished')::int AS "Finishes",
                   (SELECT count(*) FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id WHERE NOT v.automated AND e.name = 'lap')::int AS "Laps",
                   (SELECT coalesce(sum(least(greatest(r.hits_given, 0), 100)), 0) FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id WHERE NOT v.automated)::int AS "Hits"
            """).SingleAsync();
        var track = await db.Database.SqlQuery<Favorite>($"""
            SELECT r.track AS "Id" FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id
            WHERE NOT v.automated AND r.outcome = 'finished' AND r.track = ANY({tracks}) GROUP BY r.track ORDER BY count(*) DESC, r.track LIMIT 1
            """).SingleOrDefaultAsync();
        var racer = await db.Database.SqlQuery<Favorite>($"""
            SELECT r.racer AS "Id" FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id
            WHERE NOT v.automated AND r.outcome = 'finished' AND r.racer = ANY({racers}) GROUP BY r.racer ORDER BY count(*) DESC, r.racer LIMIT 1
            """).SingleOrDefaultAsync();
        // the fastest rated finish on each track, at the engine class public races use
        var best = await db.Database.SqlQuery<Best>($"""
            SELECT DISTINCT ON (r.track_id) r.track_id AS "Track", r.cc AS "Cc", x.time_seconds AS "Seconds", p.handle_title AS "Title", p.handle_number AS "Number", x.racer AS "Racer"
            FROM race_results x JOIN races r ON r.id = x.race_id JOIN players p ON p.id = x.player_id
            WHERE x.time_seconds IS NOT NULL AND NOT x.estimated AND NOT x.voided AND r.voided_at IS NULL AND p.banned_at IS NULL AND r.cc = {settings.Current.PublicCc}
            ORDER BY r.track_id, x.time_seconds
            """).ToListAsync();
        // small totals make the game look empty: the page leaves out what it is not given, until there is something to show
        if (totals.Finishes < settings.Current.FrontPageTotalsFrom) (totals, track, racer) = (new(0, 0, 0), null, null);
        return JsonSerializer.Serialize(new
        {
            finishes = totals.Finishes, laps = totals.Laps, hits = totals.Hits, track = track?.Id, racer = racer?.Id,
            records = best.OrderBy(b => b.Track).Select(b => new { track = b.Track, cc = b.Cc, seconds = b.Seconds, racer = b.Racer, handle = new { title = b.Title, number = b.Number } }),
        });
    }
}

public static class StatsApi
{
    public static void Map(WebApplication app) =>
        app.MapGet("/api/stats", async (StatsService stats) => Results.Content(await stats.GetAsync(), "application/json"));
}
