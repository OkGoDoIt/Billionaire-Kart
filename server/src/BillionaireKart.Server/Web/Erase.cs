using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Web;

/// <summary>
/// Deletes a person's online data, for good: "Delete my online data" in the game's Options, and "Delete data" in the
/// admin for someone who wrote in without the device. Everything goes in one transaction or nothing does.
/// The game can only prove one device and one player, so its button takes those (<see cref="EraseAsync"/>). The admin's
/// takes the whole person, every device and every player of theirs (<see cref="ErasePersonAsync"/>).
///
/// Gone: the player (name, rating, dates), their shared results and pictures, who they were in rooms with, a name the admin gave them, the admin's kept pictures about them, and every visit and event of theirs.
/// Their player id also comes out of other people's race statistics ("with").
/// Kept, because the other people in a race need it: the race itself, and that some racer took some place in it. The
/// row stops saying who that was and loses its time and rating (player_id and cpu_level are then both null). A race
/// with nobody else in it goes altogether. Other people's ratings do not change.
/// </summary>
public sealed class PlayerEraser(KartDb db, RoomManager rooms, StatsService stats, Desk.DeskBooks books, ILogger<PlayerEraser> log)
{
    /// <param name="player">The player, proven by their cookie or token. Null for someone who never played online.</param>
    /// <param name="visitor">The random id the game keeps on this device for its statistics. Nobody else ever sees it, so holding it is the proof.</param>
    /// <param name="browser">This browser's cookie: what it sent under an earlier visitor id, before its storage was cleared, goes too.</param>
    public async Task EraseAsync(Guid? player, Guid? visitor, Guid? browser = null, CancellationToken ct = default)
    {
        if (player == null && visitor == null && browser == null) return;
        Guid pid = player ?? Guid.Empty, vid = visitor ?? Guid.Empty, bid = browser ?? Guid.Empty;
        Guid[] players = player is Guid one ? [one] : [];
        await using (var tx = await db.Database.BeginTransactionAsync(ct))
        {
            await LockAsync(players, ct);

            // before the visits go, as they say which browsers were the player's
            await db.Database.ExecuteSqlAsync($"""
                WITH gone AS (SELECT {vid} AS id UNION SELECT visitor_id FROM analytics_visits WHERE player_id = {pid} OR browser_id = {bid})
                DELETE FROM person_links WHERE a IN (SELECT id FROM gone) OR b IN (SELECT id FROM gone)
                """, ct);
            await db.Database.ExecuteSqlAsync($"DELETE FROM known_people WHERE visitor_id = {vid} OR player_id = {pid} OR visitor_id IN (SELECT visitor_id FROM analytics_visits WHERE player_id = {pid} OR browser_id = {bid})", ct);
            await ErasePicturesAsync([.. await db.AnalyticsVisits.Where(v => v.PlayerId == pid || v.BrowserId == bid).Select(v => v.VisitorId).Distinct().ToListAsync(ct), .. new[] { visitor, player }.OfType<Guid>()], ct);
            // (reports of problems go with the visit they belong to: problem_reports.visit_id)
            // This device's visits, the player's on any device, and the ones those devices made before the player first went online.
            await db.Database.ExecuteSqlAsync($"""
                DELETE FROM analytics_visits
                WHERE visitor_id = {vid} OR player_id = {pid} OR browser_id = {bid}
                   OR (player_id IS NULL AND visitor_id IN (SELECT visitor_id FROM analytics_visits WHERE player_id = {pid}))
                """, ct);
            await ErasePlayersAsync(players, ct);
            await tx.CommitAsync(ct);
        }
        await ForgetAsync(players);
    }

    /// <summary>What a whole deletion takes, for asking first and for telling afterwards.</summary>
    public sealed record Everything(int Devices, int Names, int Visits)
    {
        /// <summary>"3 devices, 2 online names, and 41 visits".</summary>
        public override string ToString() => Say.List(new[] { (Devices, "device"), (Names, "online name"), (Visits, "visit") }.Where(x => x.Item1 > 0).Select(x => Say.Many(x.Item1, x.Item2)));
    }

    public async Task<Everything> CountAsync(Whole whole) => new(await whole.Visits(db).Select(v => v.VisitorId).Distinct().CountAsync(), await db.Players.CountAsync(p => whole.Own.Contains(p.Id)), await whole.Visits(db).CountAsync());

    /// <summary>The whole person behind a visitor or a player: every device's visits, every online player, and what the admin wrote down about them.
    /// A player that somebody else has used since is that person's, and stays. Null when there is nobody.</summary>
    public async Task<Everything?> ErasePersonAsync(Guid? visitor, Guid? player)
    {
        await SamePerson.RefreshAsync(db);
        if (await Whole.OfAsync(db, visitor, player) is not { } whole) return null;
        var players = whole.Own;
        Everything gone;
        await using (var tx = await db.Database.BeginTransactionAsync())
        {
            await LockAsync(players); await db.Database.ExecuteSqlAsync($"SELECT 1 FROM analytics_visits WHERE person_id = {whole.Person} ORDER BY id FOR UPDATE");
            gone = await CountAsync(whole); if (gone == new Everything(0, 0, 0)) return null;   // the same was asked for twice, and the other one did it
            var devices = await whole.Visits(db).Select(v => v.VisitorId).Distinct().ToArrayAsync();
            await db.PersonLinks.Where(l => devices.Contains(l.A) || devices.Contains(l.B)).ExecuteDeleteAsync();
            await db.UnsurePairs.Where(l => devices.Contains(l.A) || devices.Contains(l.B)).ExecuteDeleteAsync();
            // a name given to a browser that is long gone hangs on the player alone
            await db.Database.ExecuteSqlAsync($"""
                DELETE FROM known_people k WHERE k.visitor_id = ANY({devices})
                   OR k.player_id = ANY({players}) AND NOT EXISTS (SELECT 1 FROM analytics_visits v WHERE v.visitor_id = k.visitor_id)
                """);
            await db.KnownPeople.Where(k => k.PlayerId != null && players.Contains(k.PlayerId.Value)).ExecuteUpdateAsync(u => u.SetProperty(k => k.PlayerId, (Guid?)null));
            await ErasePicturesAsync([.. devices, .. players, .. new[] { whole.Person }.OfType<Guid>()]);
            await whole.Visits(db).ExecuteDeleteAsync();
            await db.AnalyticsVisits.Where(v => v.PlayerId != null && players.Contains(v.PlayerId.Value)).ExecuteUpdateAsync(u => u.SetProperty(v => v.PlayerId, (Guid?)null));
            await ErasePlayersAsync(players);
            await tx.CommitAsync();
        }
        await ForgetAsync(players);
        return gone;
    }

    /// <summary>A race being rated right now holds these rows; wait for it, so its results are here to be cleared
    /// (RatingService locks the same way, and finds the player gone if it comes second).</summary>
    Task LockAsync(Guid[] players, CancellationToken ct = default) => db.Database.ExecuteSqlAsync($"SELECT 1 FROM players WHERE id = ANY({players}) ORDER BY id FOR UPDATE", ct);

    /// <summary>The pictures of Explore that the admin kept about them: the address has one of their ids, and the name may be theirs.</summary>
    async Task ErasePicturesAsync(Guid[] ids, CancellationToken ct = default)
    {
        var texts = ids.Select(i => i.ToString()).ToArray();
        await db.Database.ExecuteSqlAsync($"DELETE FROM kept_pictures k WHERE EXISTS (SELECT 1 FROM unnest({texts}) AS t(id) WHERE strpos(lower(k.address), t.id) > 0)", ct);
    }

    /// <summary>The players, and everything of theirs that is not a visit. Inside the caller's transaction.</summary>
    async Task ErasePlayersAsync(Guid[] players, CancellationToken ct = default)
    {
        var texts = players.Select(p => p.ToString()).ToArray();
        await db.Database.ExecuteSqlAsync($"""
            UPDATE analytics_events SET props = jsonb_set(props, array['with'], (props->'with') - {texts})
            WHERE name = 'race_start' AND jsonb_typeof(props->'with') = 'array' AND jsonb_exists_any(props->'with', {texts})
            """, ct);
        await db.Database.ExecuteSqlAsync($"""
            DELETE FROM races r
            WHERE EXISTS (SELECT 1 FROM race_results x WHERE x.race_id = r.id AND x.player_id = ANY({players}))
              AND NOT EXISTS (SELECT 1 FROM race_results x WHERE x.race_id = r.id AND x.player_id <> ALL({players}))
            """, ct);
        await db.Database.ExecuteSqlAsync($"""
            UPDATE race_results SET player_id = NULL, time_seconds = NULL, mu_before = NULL, sigma_before = NULL,
              mu_after = NULL, sigma_after = NULL, valuation_before = NULL, valuation_after = NULL
            WHERE player_id = ANY({players})
            """, ct);
        await db.RoomStays.Where(s => players.Contains(s.PlayerId)).ExecuteDeleteAsync(ct);
        await db.LinkViews.Where(x => db.Shares.Any(s => s.Id == x.ShareId && players.Contains(s.PlayerId))).ExecuteDeleteAsync(ct);
        await db.Players.Where(p => players.Contains(p.Id)).ExecuteDeleteAsync(ct);   // and their shares, which hang off them
    }

    async Task ForgetAsync(Guid[] players)
    {
        stats.Forget();
        books.Forget();
        foreach (var p in players) await rooms.ForgetAsync(p);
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
            ctx.Response.Cookies.Delete(TallyApi.SteeringCookie, new CookieOptions { Path = "/" });
            var device = RoomHandoff.Key(ctx);
            handoff.Forget(device);
            installed.Forget(device);
            PlayerCookie.Clear(ctx);
            return Results.NoContent();
        });
}
