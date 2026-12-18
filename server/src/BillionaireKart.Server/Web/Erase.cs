using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Web;

/// <summary>
/// Deletes a person's online data, for good: "Delete my online data" in the game's Options, and the admin's Players
/// page for someone who wrote in without the device. Everything goes in one transaction or nothing does.
///
/// Gone: the player (name, rating, dates), their shared results and pictures, who they were in rooms with, a name the admin gave them, and every visit and event of theirs.
/// Their player id also comes out of other people's race statistics ("with").
/// Kept, because the other people in a race need it: the race itself, and that some racer took some place in it. The
/// row stops saying who that was and loses its time and rating (player_id and cpu_level are then both null). A race
/// with nobody else in it goes altogether. Other people's ratings do not change.
/// </summary>
public sealed class PlayerEraser(KartDb db, RoomManager rooms, StatsService stats, Analytics.Networks networks, ILogger<PlayerEraser> log)
{
    /// <param name="player">The player, proven by their cookie or token (or picked by the admin). Null for someone who never played online.</param>
    /// <param name="visitor">The random id the game keeps on this device for its statistics. Nobody else ever sees it, so holding it is the proof.</param>
    /// <param name="browser">This browser's cookie: what it sent under an earlier visitor id, before its storage was cleared, goes too.</param>
    public async Task EraseAsync(Guid? player, Guid? visitor, Guid? browser = null, CancellationToken ct = default)
    {
        if (player == null && visitor == null && browser == null) return;
        Guid pid = player ?? Guid.Empty, vid = visitor ?? Guid.Empty, bid = browser ?? Guid.Empty;
        var text = pid.ToString();
        await using (var tx = await db.Database.BeginTransactionAsync(ct))
        {
            // A race being rated right now holds this row; wait for it, so its results are here to be cleared
            // (RatingService locks the same way, and finds the player gone if it comes second).
            await db.Database.ExecuteSqlAsync($"SELECT 1 FROM players WHERE id = {pid} FOR UPDATE", ct);

            // before the visits go, as they say which browsers were the player's
            await db.Database.ExecuteSqlAsync($"""
                WITH gone AS (SELECT {vid} AS id UNION SELECT visitor_id FROM analytics_visits WHERE player_id = {pid} OR browser_id = {bid})
                DELETE FROM person_links WHERE a IN (SELECT id FROM gone) OR b IN (SELECT id FROM gone)
                """, ct);
            await db.Database.ExecuteSqlAsync($"DELETE FROM known_people WHERE visitor_id = {vid} OR player_id = {pid} OR visitor_id IN (SELECT visitor_id FROM analytics_visits WHERE player_id = {pid} OR browser_id = {bid})", ct);
            // (reports of problems go with the visit they belong to: problem_reports.visit_id)
            // This device's visits, the player's on any device, and the ones those devices made before the player first went online.
            await db.Database.ExecuteSqlAsync($"""
                DELETE FROM analytics_visits
                WHERE visitor_id = {vid} OR player_id = {pid} OR browser_id = {bid}
                   OR (player_id IS NULL AND visitor_id IN (SELECT visitor_id FROM analytics_visits WHERE player_id = {pid}))
                """, ct);
            await db.Database.ExecuteSqlAsync($"""
                UPDATE analytics_events SET props = jsonb_set(props, array['with'], (props->'with') - {text})
                WHERE name = 'race_start' AND jsonb_typeof(props->'with') = 'array' AND jsonb_exists(props->'with', {text})
                """, ct);

            await db.Database.ExecuteSqlAsync($"""
                DELETE FROM races r
                WHERE EXISTS (SELECT 1 FROM race_results x WHERE x.race_id = r.id AND x.player_id = {pid})
                  AND NOT EXISTS (SELECT 1 FROM race_results x WHERE x.race_id = r.id AND x.player_id <> {pid})
                """, ct);
            await db.Database.ExecuteSqlAsync($"""
                UPDATE race_results SET player_id = NULL, time_seconds = NULL, mu_before = NULL, sigma_before = NULL,
                  mu_after = NULL, sigma_after = NULL, valuation_before = NULL, valuation_after = NULL
                WHERE player_id = {pid}
                """, ct);
            await db.RoomStays.Where(s => s.PlayerId == pid).ExecuteDeleteAsync(ct);
            await db.LinkViews.Where(x => db.Shares.Any(s => s.Id == x.ShareId && s.PlayerId == pid)).ExecuteDeleteAsync(ct);
            await db.Players.Where(p => p.Id == pid).ExecuteDeleteAsync(ct);   // and their shares, which hang off it
            await tx.CommitAsync(ct);
        }
        stats.Forget();
        networks.Forget();
        if (player != null) await rooms.ForgetAsync(pid);
        log.LogInformation("Deleted someone's online data at their request");   // not whose: the log outlives the data
    }
}

public static class EraseApi
{
    public sealed record EraseRequest(Guid? Visitor);

    public static void Map(WebApplication app) =>
        app.MapPost("/api/player/delete", async (HttpContext ctx, EraseRequest? body, PlayerCookie cookie, PlayerEraser eraser, RoomHandoff handoff, InstalledApp installed) =>
        {
            // not tied to the request: once asked for, it finishes even if the device goes away
            await eraser.EraseAsync(cookie.Read(ctx.Request), body?.Visitor, BrowserCookie.Read(ctx.Request));
            BrowserCookie.Clear(ctx);
            var device = RoomHandoff.Key(ctx);
            handoff.Forget(device);
            installed.Forget(device);
            PlayerCookie.Clear(ctx);
            return Results.NoContent();
        });
}
