using System.Security.Cryptography;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rating;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Web;

/// <summary>The bk_player cookie: a Data-Protected player id. A native app's page is on another origin, where the cookie is
/// never sent, so it gets the same value as a token and sends it back in a header, or as a WebSocket subprotocol.</summary>
public sealed class PlayerCookie(IDataProtectionProvider dp, IHostEnvironment env)
{
    public const string Name = "bk_player", Header = "X-BK-Player";
    /// <summary>The WebSocket subprotocol an app names, followed by its token as a second one with this prefix.</summary>
    public const string Protocol = "bk", TokenPrefix = "bk.";
    readonly IDataProtector _protector = dp.CreateProtector("bk_player.v1");

    public Guid? Read(HttpRequest req)
    {
        var raw = OriginPolicy.IsApp(req.Headers.Origin)
            ? req.Headers[Header].FirstOrDefault()
              ?? req.HttpContext.WebSockets.WebSocketRequestedProtocols.FirstOrDefault(p => p.StartsWith(TokenPrefix, StringComparison.Ordinal))?[TokenPrefix.Length..]
            : req.Cookies[Name];
        return ReadToken(raw);
    }

    /// <summary>The player a token names, or null for anything this server did not make.</summary>
    public Guid? ReadToken(string? raw)
    {
        if (string.IsNullOrEmpty(raw) || raw.Length > 1000) return null;
        try { return Guid.TryParse(_protector.Unprotect(raw), out var id) ? id : null; }
        catch (CryptographicException) { return null; }
    }

    public string Token(Guid id) => _protector.Protect(id.ToString());

    public void Write(HttpContext ctx, Guid id) =>
        ctx.Response.Cookies.Append(Name, _protector.Protect(id.ToString()), new CookieOptions
        {
            HttpOnly = true,
            // Secure everywhere except plain-http local development.
            Secure = !env.IsDevelopment() || ctx.Request.IsHttps,
            SameSite = SameSiteMode.Lax,
            MaxAge = TimeSpan.FromDays(400),
            Path = "/",
            IsEssential = true,
        });

    public static void Clear(HttpContext ctx) => ctx.Response.Cookies.Delete(Name, new CookieOptions { Path = "/" });
}

/// <summary>Which browser origins may open /ws and call /api.</summary>
public sealed class OriginPolicy
{
    /// <summary>The native apps' own origins (docs/native/offline-updates.md): iPhone, iPad, Apple TV, and desktop, then
    /// Android. No page in a normal browser can have either: the first is not a web address, and the second is a host
    /// name Google reserves for files inside an app.</summary>
    static readonly HashSet<string> Apps = new(StringComparer.Ordinal) { "bkapp://game", "https://appassets.androidplatform.net" };

    public static bool IsApp(string? origin) => origin != null && Apps.Contains(origin);

    readonly HashSet<string> _allowed;
    readonly bool _allowLocal;

    public OriginPolicy(IConfiguration config, IHostEnvironment env)
    {
        _allowed = (config["Kart:AllowedOrigins"] ?? "")
            .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(o => o.TrimEnd('/'))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        _allowLocal = env.IsDevelopment();
    }

    public bool IsAllowed(string? origin)
    {
        if (string.IsNullOrEmpty(origin)) return false;
        if (IsApp(origin) || _allowed.Contains(origin.TrimEnd('/'))) return true;
        return _allowLocal && Uri.TryCreate(origin, UriKind.Absolute, out var u) && u.Scheme == "http" &&
               u.Host is "localhost" or "127.0.0.1";
    }
}

public static class PlayerApi
{
    public static void Map(WebApplication app)
    {
        var api = app.MapGroup("/api");

        // No session creation, socket replacement, or player identity exchange on the main menu.
        api.MapGet("/nearby", async (HttpContext ctx, RoomManager rooms, Analytics.Cities cities, PlayerCookie cookie) =>
        {
            ctx.Response.Headers.CacheControl = "private, no-store";
            var network = Nearby.NetworkOf(ctx.Connection.RemoteIpAddress, cities);
            return Results.Json(new { rooms = await Nearby.FindAsync(rooms, network, cookie.Read(ctx.Request), Clock.Now) });
        });

        api.MapPost("/session", async (HttpContext ctx, KartDb db, PlayerCookie cookie, SettingsService settings, NewPlayerLimit limit) =>
        {
            var now = DateTimeOffset.UtcNow;
            Player? p = null;
            if (cookie.Read(ctx.Request) is Guid id) p = await db.Players.FindAsync(id);
            if (p?.BannedAt != null) return Results.StatusCode(StatusCodes.Status403Forbidden);
            if (p == null)
            {
                if (!limit.TryCount(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown")) return Results.StatusCode(StatusCodes.Status429TooManyRequests);
                p = new Player
                {
                    Id = Guid.CreateVersion7(),
                    Mu = OpenSkill.Mu, Sigma = OpenSkill.Sigma, CreatedAt = now, LastSeenAt = now,
                };
                db.Players.Add(p);
                if (!await Handles.Claim(db, p, Random.Shared.Next(Handles.TitleCount), null))
                    return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
            }
            else
            {
                p.LastSeenAt = now;
                await db.SaveChangesAsync();
            }
            if (OriginPolicy.IsApp(ctx.Request.Headers.Origin)) return Results.Json(SessionView(p, settings.Current, cookie.Token(p.Id)));
            cookie.Write(ctx, p.Id);
            return Results.Json(SessionView(p, settings.Current));
        });

        api.MapGet("/handle", async (HttpContext ctx, int title, KartDb db, PlayerCookie cookie) =>
        {
            if (cookie.Read(ctx.Request) is not Guid id || !await db.Players.AnyAsync(p => p.Id == id && p.BannedAt == null))
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            if (Handles.Title(title) == null) return Results.BadRequest();
            ctx.Response.Headers.CacheControl = "private, no-store";
            return Results.Json(await Handles.Taken(db, id, title));
        });

        api.MapPost("/handle", async (HttpContext ctx, HandleRequest body, KartDb db, PlayerCookie cookie, SettingsService settings, RoomManager rooms) =>
        {
            if (cookie.Read(ctx.Request) is not Guid id || await db.Players.FindAsync(id) is not { } p || p.BannedAt != null)
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            if (body.Title is not int title || Handles.Title(title) == null || body.Number is < 1 or > 9999 || body.Avoid is < 1 or > 9999)
                return Results.BadRequest();
            if (!await Handles.Claim(db, p, title, body.Number ?? p.HandleNumber, body.Avoid)) return Results.Conflict();
            await rooms.UpdateHandleAsync(id, p.HandleTitle, p.HandleNumber);
            return Results.Json(SessionView(p, settings.Current));
        });

        api.MapGet("/leaderboard", async (HttpContext ctx, string? board, int? limit, KartDb db, PlayerCookie cookie, SettingsService settings) =>
        {
            var s = settings.Current;
            int take = Math.Clamp(limit ?? 50, 1, 200);
            var me = cookie.Read(ctx.Request);
            var players = await db.Players.AsNoTracking().Where(p => p.Races > 0 && p.BannedAt == null)
                .Select(p => new { p.Id, p.HandleTitle, p.HandleNumber, p.Mu, p.Sigma, p.Races }).ToListAsync();

            List<(Guid Id, int Title, int Number, long Value, int Races, long Current)> rows;
            if (board == "week")
            {
                // Gain = valuation now minus valuation before their first rated race of the last 7 days.
                var since = DateTimeOffset.UtcNow.AddDays(-7);
                var recent = await db.RaceResults.AsNoTracking()
                    .Where(r => r.PlayerId != null && r.ValuationBefore != null && r.Race.EndedAt >= since && r.Race.VoidedAt == null && !r.Voided)
                    .Select(r => new { Id = r.PlayerId!.Value, r.RaceId, Before = r.ValuationBefore!.Value })
                    .ToListAsync();
                var firsts = recent.GroupBy(r => r.Id).ToDictionary(g => g.Key, g => g.MinBy(r => r.RaceId)!.Before);
                rows = players.Where(p => firsts.ContainsKey(p.Id))
                    .Select(p => (p.Id, p.HandleTitle, p.HandleNumber, s.Valuation(p.Mu, p.Sigma) - firsts[p.Id], p.Races, s.Valuation(p.Mu, p.Sigma)))
                    .ToList();
            }
            else
            {
                rows = players.Select(p => { var v = s.Valuation(p.Mu, p.Sigma); return (p.Id, p.HandleTitle, p.HandleNumber, v, p.Races, v); }).ToList();
            }
            rows = rows.OrderByDescending(r => r.Value).ThenBy(r => r.Id).ToList();

            object? mine = null;
            if (me is Guid mid)
            {
                int i = rows.FindIndex(r => r.Id == mid);
                if (i >= 0) mine = new { rank = i + 1, valuation = rows[i].Value };
                else if (board != "week" && await db.Players.FindAsync(mid) is { } mp)
                    mine = new { rank = (int?)null, valuation = s.Valuation(mp.Mu, mp.Sigma) };
                else if (board == "week") mine = new { rank = (int?)null, valuation = 0L };
            }
            return Results.Json(new
            {
                rows = rows.Take(take).Select((r, i) => new
                {
                    rank = i + 1,
                    handle = new { title = r.Title, number = r.Number },
                    valuation = r.Value,
                    current = r.Current,   // the valuation itself, so the week board (whose figure is the gain) can still name the tier
                    races = r.Races,
                    me = r.Id == me,
                }),
                me = mine,
            });
        });

        // Room handoff (see RoomHandoff). No player cookie: Safari and the installed game each have their own.
        api.MapPost("/handoff", (HttpContext ctx, HandoffRequest? body, RoomHandoff handoff, RoomManager rooms) =>
        {
            if (RoomHandoff.NormalizeCode(body?.Code) is not { } code) return Results.BadRequest(new { error = "code must be a four-letter room code" });
            if (!rooms.Rooms.ContainsKey(code)) return Results.NotFound();
            handoff.Offer(RoomHandoff.Key(ctx), code);
            return Results.NoContent();
        });

        api.MapPost("/handoff/claim", (HttpContext ctx, RoomHandoff handoff, RoomManager rooms) =>
            handoff.Claim(RoomHandoff.Key(ctx)) is { } code && rooms.Rooms.ContainsKey(code)
                ? Results.Json(new { code })
                : Results.NoContent());

        api.MapDelete("/handoff", (HttpContext ctx, RoomHandoff handoff) =>
        {
            handoff.Forget(RoomHandoff.Key(ctx));
            return Results.NoContent();
        });

        // The installed game says it is open (each launch and return to the foreground); the browser asks whether it
        // has been. A cookie copied into the app at install time ties the two; the device key covers the rest.
        api.MapPost("/app", async (HttpContext ctx, KartDb db, PlayerCookie cookie, InstalledApp installed) =>
        {
            installed.Seen(RoomHandoff.Key(ctx));
            if (cookie.Read(ctx.Request) is Guid id)
            {
                var now = DateTimeOffset.UtcNow;
                var stale = now - InstalledApp.WriteEvery;
                await db.Players.Where(p => p.Id == id && (p.AppSeenAt == null || p.AppSeenAt < stale))
                    .ExecuteUpdateAsync(s => s.SetProperty(p => p.AppSeenAt, now));
            }
            return Results.NoContent();
        });

        api.MapGet("/app", async (HttpContext ctx, KartDb db, PlayerCookie cookie, InstalledApp installed) =>
        {
            bool app = installed.SeenLately(RoomHandoff.Key(ctx));
            if (!app && cookie.Read(ctx.Request) is Guid id)
            {
                var since = installed.Since(DateTimeOffset.UtcNow);
                app = await db.Players.AnyAsync(p => p.Id == id && p.AppSeenAt > since);
            }
            return Results.Json(new { app });
        });
    }

    /// <param name="token">For an app's page only, which keeps it in place of the cookie; a browser's page never sees one.</param>
    static object SessionView(Player p, KartSettings s, string? token = null) => new
    {
        id = p.Id,
        token,
        handle = new { title = p.HandleTitle, number = p.HandleNumber },
        rating = new { valuation = s.Valuation(p.Mu, p.Sigma), races = p.Races },
    };

    public sealed record HandleRequest(int? Title, int? Number, int? Avoid);
    public sealed record HandoffRequest(string? Code);

    /// <summary>The WebSocket handshake: an allowed origin, a valid player cookie (or an app's token), and no ban.</summary>
    public static async Task HandleSocket(HttpContext ctx, KartDb db, PlayerCookie cookie, OriginPolicy origins, RoomManager rooms, Analytics.Cities cities)
    {
        if (!ctx.WebSockets.IsWebSocketRequest) { ctx.Response.StatusCode = 400; return; }
        if (!origins.IsAllowed(ctx.Request.Headers.Origin)) { ctx.Response.StatusCode = 403; return; }
        if (cookie.Read(ctx.Request) is not Guid id || await db.Players.FindAsync(id) is not { } p || p.BannedAt != null)
        {
            ctx.Response.StatusCode = 403;
            return;
        }
        p.LastSeenAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();
        var info = new PlayerInfo { Id = p.Id, HandleTitle = p.HandleTitle, HandleNumber = p.HandleNumber, Mu = p.Mu, Sigma = p.Sigma };
        // a browser drops a socket whose subprotocols go unanswered; only the plain name is echoed, never the token
        using var ws = await ctx.WebSockets.AcceptWebSocketAsync(ctx.WebSockets.WebSocketRequestedProtocols.Contains(PlayerCookie.Protocol) ? PlayerCookie.Protocol : null);
        await rooms.RunAsync(ws, info, ctx.RequestAborted, Nearby.NetworkOf(ctx.Connection.RemoteIpAddress, cities));
    }
}
