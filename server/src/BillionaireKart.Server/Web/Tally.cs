using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Web;

/// <summary>
/// The game's own analytics. The game (src/core/tally.js) posts batches of events with a description of the visit;
/// this stores them as they are, for the admin and for whatever is asked of them later
/// (docs/analytics.md lists the events and has queries to start from). Best effort on both sides: the game never
/// waits on this, and a batch sent twice is stored once.
///
/// The address says "tally" because content blockers drop requests whose address says "analytics".
/// </summary>
public static partial class TallyApi
{
    /// <summary>nginx allows /api 64 KB (ops/nginx/billionaire-kart.conf); the game keeps its batches under that.</summary>
    public const int MaxBodyBytes = 64 * 1024;
    public const int MaxEventsPerBatch = 100;
    const int MaxPropsChars = 12_000, MaxContextChars = 8192;
    /// <summary>An event older than this when it arrives is stored as this old: the game keeps unsent events between visits.</summary>
    static readonly TimeSpan MaxAge = TimeSpan.FromDays(30);
    static readonly TimeSpan PruneEvery = TimeSpan.FromHours(1);
    static long _prunedAt;

    [GeneratedRegex("^[a-z][a-z0-9_]{0,47}$")]
    private static partial Regex NamePattern();

    /// <summary>The touch steering that a new player was given at random (src/game/steering-test.js), for the page to read when the browser has forgotten the save:
    /// Safari does after a week away, and whoever comes back then should find the same steering.</summary>
    public const string SteeringCookie = "bk_steering";
    [GeneratedRegex("^[a-z]{1,16}$")]
    private static partial Regex SteeringPattern();

    public static void Map(WebApplication app) => app.MapPost("/api/tally", Post);

    static async Task<IResult> Post(HttpContext ctx, KartDb db, PlayerCookie cookie, SettingsService settings, TallyLimit limit, Cities cities, IHostEnvironment env, Problems.Intake problems)
    {
        var s = settings.Current;
        if (!limit.TryCount(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown", s.AnalyticsBatchesPerAddress))
            return Results.StatusCode(StatusCodes.Status429TooManyRequests);
        if (ctx.Request.ContentLength > MaxBodyBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);

        using var body = new MemoryStream();
        var buffer = new byte[8192];
        int read;
        while ((read = await ctx.Request.Body.ReadAsync(buffer, ctx.RequestAborted)) > 0)
        {
            if (body.Length + read > MaxBodyBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            body.Write(buffer, 0, read);
        }

        JsonDocument doc;
        try { doc = JsonDocument.Parse(body.GetBuffer().AsMemory(0, (int)body.Length)); }
        catch (JsonException) { return Bad("Send one JSON object."); }
        using var _ = doc;
        var root = doc.RootElement;
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("v", out var v) || v.ValueKind != JsonValueKind.Object)
            return Bad("The visit is missing.");
        if (!Guid.TryParse(Text(v, "visitor", 36), out var visitorId) || !Guid.TryParse(Text(v, "visit", 36), out var visitId))
            return Bad("The visit needs its ids.");

        var now = DateTimeOffset.UtcNow;
        double sent = Number(root, "sent") ?? 0;
        // The game's clock may be wrong, but it is wrong by the same amount for every time in the batch: each one is
        // placed by how long before the sending it happened.
        DateTimeOffset At(double? clientMs)
        {
            var ago = clientMs is double t && sent > 0 ? TimeSpan.FromMilliseconds(Math.Clamp(sent - t, 0, MaxAge.TotalMilliseconds)) : TimeSpan.Zero;
            return now - ago;
        }

        var events = new List<(int Seq, DateTimeOffset At, string Name, string Props)>();
        if (root.TryGetProperty("e", out var list) && list.ValueKind == JsonValueKind.Array)
        {
            foreach (var e in list.EnumerateArray())
            {
                if (events.Count >= MaxEventsPerBatch) break;
                if (e.ValueKind != JsonValueKind.Object) continue;
                var name = Text(e, "n", 48);
                if (name == null || !NamePattern().IsMatch(name)) continue;
                if (Number(e, "s") is not double seq || seq < 0 || seq > int.MaxValue) continue;
                var props = e.TryGetProperty("p", out var p) && p.ValueKind == JsonValueKind.Object ? Json(p, MaxPropsChars) : "{}";
                if (Problems.Intake.Reported.Contains(name)) props = Problems.ReportData.Clean(name, props);
                events.Add(((int)seq, At(Number(e, "t")), name, props));
            }
        }
        // one batch never names a number twice; the table's unique index would refuse the whole insert
        events = events.DistinctBy(e => e.Seq).ToList();

        bool live = root.TryGetProperty("live", out var l) && l.ValueKind == JsonValueKind.True;
        var seen = live || events.Count == 0 ? now : events.Max(e => e.At);
        int active = (int)Math.Clamp(Number(root, "active") ?? 0, 0, 7 * 86400);
        var userAgent = ctx.Request.Headers.UserAgent.ToString();
        Uri.TryCreate(Text(v, "ref", 300), UriKind.Absolute, out var referrer);

        // A page's last beacon and the game's first batch can arrive together, even before a row exists
        // to lock. Serialize that visit from the first read through its reports, events and count. A dropped
        // request rolls them back together and releases the lock for the next batch.
        await using var batch = await db.Database.BeginTransactionAsync(ctx.RequestAborted);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({visitId}::text, 0))", ctx.RequestAborted);
        var visit = await db.AnalyticsVisits.FindAsync([visitId], ctx.RequestAborted);
        // the admin's "Count them": what only looks like testing is not, and one visit that surely is says nothing about the others
        bool counted = await db.PersonLinks.AnyAsync(l => l.A == visitorId && l.B == Testing.Word && !l.Same, ctx.RequestAborted);
        if (visit == null)
        {
            // whoever this browser was last time, and a test if it was one; a new one is a person of its own until something says otherwise
            var known = await db.AnalyticsVisits.Where(x => x.VisitorId == visitorId).OrderByDescending(x => x.StartedAt).Select(x => new { x.PersonId, x.Automated, x.LeftOut }).FirstOrDefaultAsync(ctx.RequestAborted);
            visit = new AnalyticsVisit { Id = visitId, VisitorId = visitorId, PersonId = known?.PersonId ?? visitorId, Automated = !counted && known?.Automated == true, LeftOut = !counted && known?.Automated == true ? known.LeftOut : null, StartedAt = At(Number(v, "started")), LastSeenAt = seen, Opened = false };
            db.AnalyticsVisits.Add(visit);
        }
        else if (visit.VisitorId != visitorId) return Results.NoContent();   // not this browser's visit: nothing to say, nothing stored
        if (seen > visit.LastSeenAt) visit.LastSeenAt = seen;
        if (active > visit.ActiveSeconds) visit.ActiveSeconds = active;
        // An app launched as a controller boots the game behind the controller.
        // It sets game only on switching back to playing. Older games omit both flags.
        var landing = Text(v, "landing", 16);
        bool siteOnly = Flag(v, "site") || landing == "pad" && !Flag(v, "game");
        bool latePage = visit.Opened && siteOnly;
        visit.Opened |= !siteOnly;
        // An app's page names its player in the body: a header would need a preflight, which a closing page cannot wait for.
        // Either can outlive its player: another of their devices still has it after they deleted their data.
        if ((cookie.Read(ctx.Request) ?? cookie.ReadToken(Text(root, "player", 1000))) is Guid pid && pid != visit.PlayerId && await db.Players.AnyAsync(p => p.Id == pid, ctx.RequestAborted)) visit.PlayerId = pid;
        visit.BrowserId = BrowserCookie.Of(ctx, secure: !env.IsDevelopment() || ctx.Request.IsHttps) ?? visit.BrowserId;
        if (Text(v, "steering_given", 16) is { } mode && SteeringPattern().IsMatch(mode) && !OriginPolicy.IsApp(ctx.Request.Headers.Origin) && ctx.Request.Cookies[SteeringCookie] == null)
            ctx.Response.Cookies.Append(SteeringCookie, mode, new CookieOptions { Secure = !env.IsDevelopment() || ctx.Request.IsHttps, SameSite = SameSiteMode.Lax, MaxAge = TimeSpan.FromDays(400), Path = "/", IsEssential = true });
        visit.Standalone = Flag(v, "standalone");
        visit.Build = Text(v, "build", 64) ?? visit.Build;
        visit.Platform = Text(v, "platform", 16) ?? visit.Platform;
        visit.Browser = Text(v, "browser", 24) ?? visit.Browser;
        visit.Device = Text(v, "device", 16) ?? visit.Device;
        visit.Language = Text(v, "lang", 16) ?? visit.Language;
        if (!latePage) visit.Landing = landing ?? visit.Landing;
        visit.Referrer = referrer?.AbsoluteUri is { Length: <= 300 } r ? r : visit.Referrer;
        // a referrer on the game's own address is a page of the game (a track page), not where the visitor came from
        visit.ReferrerHost = referrer != null && !string.Equals(referrer.Host, ctx.Request.Host.Host, StringComparison.OrdinalIgnoreCase) && referrer.Host.Length is > 0 and <= 120
            ? referrer.Host.ToLowerInvariant() : visit.ReferrerHost;
        if (visit.ReferrerHost == null && referrer == null) visit.ReferrerHost = WayOut.Sender(Text(v, "out", 24), Text(v, "click", 24));
        visit.UtmSource = Text(v, "utm_source", 80) ?? visit.UtmSource;
        visit.UtmMedium = Text(v, "utm_medium", 80) ?? visit.UtmMedium;
        visit.UtmCampaign = Text(v, "utm_campaign", 80) ?? visit.UtmCampaign;
        visit.UserAgent = userAgent.Length > 300 ? userAgent[..300] : userAgent;
        // A recovered trail deliberately omits link data. Do not remove the existing visit’s attribution.
        // A website beacon arriving after the game must not erase the first Play link or game details.
        if (!latePage && (visit.Context == "{}" || events.Count == 0 || events.Any(e => e.Name is not ("crash" or "vanished"))))
            visit.Context = Json(v, MaxContextChars);
        visit.Browser ??= Devices.Browser(userAgent);   // the front page does not say
        var provider = cities.Network(ctx.Connection.RemoteIpAddress);
        visit.Provider ??= provider?.Name;
        if ((counted ? Testing.Sure(v, userAgent) : Testing.Why(v, userAgent, visit.Provider)) is { } why) (visit.Automated, visit.LeftOut) = (true, why);
        (visit.Model, visit.System, visit.Connection) = Devices.Read(v, userAgent, provider?.Mobile == true) is var d ? (d.Model ?? visit.Model, d.System ?? visit.System, d.Connection ?? visit.Connection) : default;
        // The city its network address is in. Only the place is kept, and the first answer stands: a phone that moves
        // from Wi-Fi to its carrier mid-visit has not moved. Asked again until there is one (a database just starting).
        if (visit.Latitude == null && cities.Find(ctx.Connection.RemoteIpAddress) is { } place)
            (visit.Country, visit.Region, visit.City, visit.Latitude, visit.Longitude) = (place.Country ?? visit.Country, place.Region, place.City, place.Latitude, place.Longitude);
        try { await db.SaveChangesAsync(ctx.RequestAborted); }
        catch (DbUpdateException)
        {
            // A failed save still needs a retry from the game.
            return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }

        // Where it came from and whether it had been before, by the same functions the admin's queries use, so
        // history can be read again whenever those functions learn a new site.
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE analytics_visits v SET
              country = coalesce(v.country, (SELECT z.country FROM analytics_zones z WHERE z.tz = v.context->>'tz')),
              source = analytics_source(v.referrer_host, v.utm_source, v.user_agent),
              channel = CASE WHEN v.landing = 'pad' THEN 'pad' WHEN coalesce(v.context->>'via', '') <> '' AND v.landing IN ('home', 'track-page') THEN 'friend' ELSE analytics_channel(v.landing, v.referrer_host, v.utm_source, v.utm_medium, v.user_agent, v.standalone) END,
              back = analytics_known(v.context, v.person_id, v.visitor_id, v.started_at)
            WHERE v.id = {visitId}
            """, ctx.RequestAborted);

        if (events.Any(e => Problems.Intake.Reported.Contains(e.Name)))
        {
            // Two visits can report the same new problems in opposite order. Only report batches
            // share this lock. PostgreSQL keeps the two-integer key space separate from visit locks.
            await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(0, 1)", ctx.RequestAborted);
            await problems.TakeAsync(db, visit, v, events, ctx.RequestAborted);
        }

        int room = s.AnalyticsEventsPerVisit - visit.Events;
        if (room > 0 && events.Count > 0)
        {
            var seqs = events.Select(e => e.Seq).ToArray();
            var ats = events.Select(e => e.At).ToArray();
            var names = events.Select(e => e.Name).ToArray();
            var props = events.Select(e => Problems.Intake.Reported.Contains(e.Name) ? Problems.ReportData.Summary(e.Name, e.Props) : e.Props).ToArray();
            // Near the limit a replay must not take a new event's place.
            int stored = await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO analytics_events (visit_id, visitor_id, seq, at, name, props)
                SELECT {visitId}, {visitorId}, t.seq, t.at, t.name, t.props::jsonb
                FROM unnest({seqs}, {ats}, {names}, {props}) WITH ORDINALITY AS t(seq, at, name, props, pos)
                WHERE NOT EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = {visitId} AND e.seq = t.seq)
                ORDER BY t.pos LIMIT {room}
                ON CONFLICT (visit_id, seq) DO NOTHING
                """, ctx.RequestAborted);
            if (stored > 0)
                await db.AnalyticsVisits.Where(x => x.Id == visitId).ExecuteUpdateAsync(u => u.SetProperty(x => x.Events, x => x.Events + stored), ctx.RequestAborted);
        }

        await batch.CommitAsync(ctx.RequestAborted);

        // A simulator may only say so once its app has answered: what it sent before that was a test as well.
        if (visit.Automated && !counted) await db.AnalyticsVisits.Where(x => x.VisitorId == visitorId && !x.Automated).ExecuteUpdateAsync(u => u.SetProperty(x => x.Automated, true).SetProperty(x => x.LeftOut, visit.LeftOut), ctx.RequestAborted);

        // Old visits and old shared pictures go as new visits arrive, at most once an hour: no timer to run.
        long ticks = now.UtcTicks, last = Interlocked.Read(ref _prunedAt);
        if (ticks - last > PruneEvery.Ticks && Interlocked.CompareExchange(ref _prunedAt, ticks, last) == last)
        {
            await Prune(db, s, now, ctx.RequestAborted);
            await ShareApi.Prune(db, s, now, ctx.RequestAborted);
            await Problems.ProblemBook.Prune(db, s, now, ctx.RequestAborted);
            var old = now.AddDays(-s.AnalyticsKeepDays);
            await db.RoomStays.Where(x => x.JoinedAt < old).ExecuteDeleteAsync(ctx.RequestAborted);
            await db.LinkViews.Where(x => x.At < old).ExecuteDeleteAsync(ctx.RequestAborted);
        }
        return Results.NoContent();
    }

    /// <summary>Deletes the visits last seen longer ago than the lifetime in the settings, and their events with them.</summary>
    internal static Task<int> Prune(KartDb db, KartSettings s, DateTimeOffset now, CancellationToken ct = default)
    {
        var expiry = now.AddDays(-s.AnalyticsKeepDays);
        return db.AnalyticsVisits.Where(x => x.LastSeenAt < expiry).ExecuteDeleteAsync(ct);
    }

    /// <summary>A short string field, or null when it is missing, not text, empty, too long, or not storable.</summary>
    static string? Text(JsonElement o, string name, int max)
    {
        if (!o.TryGetProperty(name, out var p) || p.ValueKind != JsonValueKind.String) return null;
        var s = p.GetString()!.Trim();
        return s.Length == 0 || s.Length > max || s.Contains('\0') ? null : s;
    }

    static double? Number(JsonElement o, string name) =>
        o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Number && p.TryGetDouble(out var d) && double.IsFinite(d) ? d : null;

    static bool Flag(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.True;

    /// <summary>The object as JSON text Postgres will take: an empty object when it is too long or holds a NUL (jsonb refuses \u0000).</summary>
    static string Json(JsonElement o, int max)
    {
        var raw = o.GetRawText();
        return raw.Length > max || raw.Contains("\\u0000", StringComparison.OrdinalIgnoreCase) ? "{}" : raw;
    }

    static IResult Bad(string error) => Results.BadRequest(new { error });
}

/// <summary>A generous cap on reports from one address (the number is a setting), so a script cannot fill the events table.</summary>
public sealed class TallyLimit
{
    static readonly TimeSpan Window = TimeSpan.FromMinutes(10);
    readonly ConcurrentDictionary<string, (DateTimeOffset Start, int Count)> _seen = new();

    /// <param name="count">false: only asks whether the address is still within the limit.</param>
    public bool TryCount(string address, int perWindow, bool count = true)
    {
        var now = DateTimeOffset.UtcNow;
        if (!count) return !_seen.TryGetValue(address, out var s) || now - s.Start > Window || s.Count <= perWindow;
        var entry = _seen.AddOrUpdate(address, _ => (now, 1),
            (_, e) => now - e.Start > Window ? (now, 1) : (e.Start, e.Count + 1));
        if (_seen.Count > 10_000)
            foreach (var (k, v) in _seen) if (now - v.Start > Window) _seen.TryRemove(k, out _);
        return entry.Count <= perWindow;
    }
}
