using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Web;

/// <summary>
/// Shared results. The game uploads its card with the words around it; the link it shares, /s/{id}, answers link
/// previewers (Messages, WhatsApp, Slack, Discord) with that card as the preview picture, and sends a person who
/// opens it into the game with the challenge (/?c={id}). The design is on issue #366.
/// </summary>
public static partial class ShareApi
{
    /// <summary>The game shares the link the moment the player taps, and uploads at the same time, so a previewer can
    /// ask for the page before the upload lands. It waits this long for it.</summary>
    static readonly TimeSpan ArrivalWait = TimeSpan.FromSeconds(8);
    static readonly TimeSpan ArrivalPoll = TimeSpan.FromMilliseconds(250);

    [GeneratedRegex("^[A-Za-z0-9]{10,16}$")]
    private static partial Regex IdPattern();

    public static void Map(WebApplication app)
    {
        app.MapPost("/api/shares", Create);
        app.MapGet("/api/shares/{id}", Get);
        app.MapGet("/s/{key}", Page);
    }

    static async Task<IResult> Create(HttpContext ctx, KartDb db, PlayerCookie cookie, SettingsService settings, ILogger<Share> log)
    {
        if (cookie.Read(ctx.Request) is not Guid pid || await db.Players.FindAsync(pid) is not { } player || player.BannedAt != null)
            return Results.StatusCode(StatusCodes.Status403Forbidden);
        if (!ctx.Request.HasFormContentType) return Bad("Send the share as a form.");
        var s = settings.Current;
        var form = await ctx.Request.ReadFormAsync(ctx.RequestAborted);

        var file = form.Files["image"];
        if (file == null || file.Length == 0) return Bad("The picture is missing.");
        if (file.Length > s.ShareMaxKilobytes * 1024L) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
        var image = new byte[file.Length];
        await using (var stream = file.OpenReadStream()) await stream.ReadExactlyAsync(image, ctx.RequestAborted);
        if (image.Length < 4 || image[0] != 0xFF || image[1] != 0xD8 || image[2] != 0xFF) return Bad("The picture must be a JPEG.");

        string? F(string k) => form.TryGetValue(k, out var v) && v.Count > 0 && !string.IsNullOrWhiteSpace(v[0]) ? v[0]!.Trim() : null;
        int? N(string k) => int.TryParse(F(k), out var n) ? n : null;

        var id = F("id");
        if (id == null || !IdPattern().IsMatch(id)) return Bad("The id must be 10 to 16 letters and digits.");
        if (!Enum.TryParse<ShareMode>(F("mode"), ignoreCase: true, out var mode) || !Enum.IsDefined(mode)) return Bad("Unknown mode.");
        var racer = F("racer");
        if (racer == null || !SettingDef.IsId(racer)) return Bad("Unknown racer.");
        var track = F("track");
        if (track != null && !SettingDef.IsId(track)) return Bad("Unknown track.");
        var cup = F("cup");
        if (cup != null && !SettingDef.IsId(cup)) return Bad("Unknown cup.");
        if (mode == ShareMode.Cup ? cup == null : track == null) return Bad(mode == ShareMode.Cup ? "A cup share needs its cup." : "A race share needs its track.");
        var cc = N("cc");
        if (cc is not (50 or 100 or 150 or 200)) return Bad("Unknown engine class.");
        var rank = N("rank");
        if (rank is not null and not (>= 1 and <= 8)) return Bad("Place must be 1 to 8.");
        var field = N("fieldSize");
        if (field is not null and not (>= 1 and <= 8)) return Bad("Field size must be 1 to 8.");
        var timeMs = N("timeMs");
        if (timeMs is not null and not (> 0 and <= 3_600_000)) return Bad("Time must be under an hour.");
        var points = N("points");
        if (points is not null and not (>= 0 and <= 1000)) return Bad("Points must be 0 to 1000.");
        var title = Words(F("title"), 140);
        var description = Words(F("description"), 240);
        if (title == null || description == null) return Bad("The title and description are needed, in plain text.");

        var now = DateTimeOffset.UtcNow;
        var hourAgo = now.AddHours(-1);
        if (await db.Shares.CountAsync(x => x.PlayerId == pid && x.CreatedAt > hourAgo) >= s.SharesPerHour)
            return Results.StatusCode(StatusCodes.Status429TooManyRequests);
        if (await db.Shares.AnyAsync(x => x.Id == id)) return Results.Conflict(new { error = "That id is taken." });

        await Prune(db, s, now, ctx.RequestAborted);   // the table never holds more than the lifetime's worth

        db.Shares.Add(new Share
        {
            Id = id, PlayerId = pid, CreatedAt = now, Mode = mode, Racer = racer, TrackId = track, CupId = cup, Cc = cc.Value,
            Rank = rank, FieldSize = field, TimeMs = timeMs, Points = points, Title = title, Description = description, Image = image,
        });
        await db.SaveChangesAsync(ctx.RequestAborted);
        log.LogInformation("Share {ShareId} by player {PlayerId}: {Mode} {Where}, {Bytes} bytes", id, pid, mode, track ?? cup, image.Length);
        return Results.Created($"/s/{id}", new { id, url = $"/s/{id}" });
    }

    /// <summary>Deletes the shares older than the lifetime in the settings, pictures and all. Runs as new ones arrive, and
    /// hourly while anyone plays (Web/Tally.cs): the privacy page says when they go.</summary>
    internal static Task<int> Prune(KartDb db, KartSettings s, DateTimeOffset now, CancellationToken ct = default)
    {
        var expiry = now.AddDays(-s.ShareKeepDays);
        return db.Shares.Where(x => x.CreatedAt < expiry).ExecuteDeleteAsync(ct);
    }

    /// <summary>The challenge a shared link carries, for the game.</summary>
    static async Task<IResult> Get(string id, KartDb db, SettingsService settings)
    {
        if (!IdPattern().IsMatch(id)) return Results.NotFound();
        var since = DateTimeOffset.UtcNow.AddDays(-settings.Current.ShareKeepDays);
        var x = await db.Shares.AsNoTracking().Where(x => x.Id == id && x.CreatedAt >= since)
            .Select(x => new { x.Id, x.Mode, x.Racer, x.TrackId, x.CupId, x.Cc, x.Rank, x.FieldSize, x.TimeMs, x.Points, x.Title })
            .FirstOrDefaultAsync();
        if (x == null) return Results.NotFound();
        return Results.Json(new
        {
            id = x.Id, mode = x.Mode.ToString().ToLowerInvariant(), racer = x.Racer, track = x.TrackId, cup = x.CupId, cc = x.Cc,
            rank = x.Rank, fieldSize = x.FieldSize, timeMs = x.TimeMs, points = x.Points, title = x.Title,
        });
    }

    /// <summary>/s/{id}: the preview page, and /s/{id}.jpg: its picture. Unknown and expired links open the game's home.</summary>
    static async Task<IResult> Page(string key, HttpContext ctx, KartDb db, SettingsService settings, ILogger<Share> log)
    {
        bool picture = key.EndsWith(".jpg", StringComparison.Ordinal);
        var id = picture ? key[..^4] : key;
        if (!IdPattern().IsMatch(id)) return picture ? Results.NotFound() : Results.Redirect(LinkLanguage.ForwardChoice(ctx.Request, "/"));
        var since = DateTimeOffset.UtcNow.AddDays(-settings.Current.ShareKeepDays);
        var deadline = DateTimeOffset.UtcNow + ArrivalWait;

        if (picture)
        {
            var image = db.Shares.AsNoTracking().Where(x => x.Id == id && x.CreatedAt >= since).Select(x => x.Image);
            var bytes = await image.FirstOrDefaultAsync();
            while (bytes == null && DateTimeOffset.UtcNow < deadline)
            {
                await Task.Delay(ArrivalPoll, ctx.RequestAborted);
                bytes = await image.FirstOrDefaultAsync();
            }
            if (bytes == null) return Results.NotFound();
            ctx.Response.Headers.CacheControl = "public, max-age=86400";
            return Results.File(bytes, "image/jpeg");
        }

        var live = db.Shares.AsNoTracking().Where(x => x.Id == id && x.CreatedAt >= since);
        var row = await live.Select(x => new { x.Title, x.Description }).FirstOrDefaultAsync();
        while (row == null && DateTimeOffset.UtcNow < deadline)
        {
            await Task.Delay(ArrivalPoll, ctx.RequestAborted);
            row = await live.Select(x => new { x.Title, x.Description }).FirstOrDefaultAsync();
        }
        if (row == null) return Results.Redirect(LinkLanguage.ForwardChoice(ctx.Request, "/"));

        var origin = $"{ctx.Request.Scheme}://{ctx.Request.Host}";
        var agent = ctx.Request.Headers.UserAgent.ToString();
        bool previewer = LinkPage.IsPreviewer(ctx.Request);
        // Which sending of it this is, and where it was pasted: an app that makes a preview asks for the page itself.
        var code = LinkPage.SentCode(ctx.Request);
        try
        {
            db.LinkViews.Add(new LinkView { At = DateTimeOffset.UtcNow, ShareId = id, Code = code, App = previewer ? LinkPage.PreviewedBy(agent) : null });
            await db.SaveChangesAsync();
        }
        catch (DbUpdateException e) { log.LogWarning(e, "A link's opening was not recorded"); }   // the link works all the same
        ctx.Response.Headers.CacheControl = "no-cache";
        var language = LinkLanguage.For(ctx.Request);
        ctx.Response.Headers.Vary = "Accept-Language";
        return Results.Content(new LinkPage
        {
            Language = language.Tag,
            Title = row.Title, Description = row.Description, Url = $"{origin}/s/{id}", Image = $"{origin}/s/{id}.jpg",
            Game = LinkLanguage.ForwardChoice(ctx.Request, $"/?c={id}{(code != null ? "&i=" + code : "")}"),
            Button = language.Text("Race it"), Redirect = !previewer,
        }.Html(), "text/html; charset=utf-8");
    }

    /// <summary>One line of plain text, at most <paramref name="max"/> characters, or null.</summary>
    static string? Words(string? s, int max)
    {
        if (s == null) return null;
        s = string.Join(' ', s.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (s.Length == 0 || s.Length > max || s.Any(char.IsControl)) return null;
        return s;
    }

    static IResult Bad(string error) => Results.BadRequest(new { error });
}
