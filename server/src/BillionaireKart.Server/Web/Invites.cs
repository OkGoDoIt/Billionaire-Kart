using BillionaireKart.Server.Pages.Admin;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Web;

/// <summary>
/// A room's link, /r/{code}. Public rooms use the game's artwork without a player's name. Friends get who invites and the
/// code (InviteCard.cs), and a person goes straight on into the game (/play?room={code}), which says what became of a room
/// that has closed. A preview is made once and kept for good, so nothing on it changes by itself: not who is in, nor who is ahead.
/// </summary>
public static class InviteApi
{
    /// <summary>Codes that name no room, from one address in ten minutes, before every code looks closed to it: the card
    /// says the host's name, which is for the people who were sent the link.</summary>
    const int MissesAllowed = 60;
    static readonly TallyLimit Misses = new();

    public static void Map(WebApplication app)
    {
        var root = app.Configuration["Kart:SiteRoot"] is { Length: > 0 } dir ? dir : app.Configuration["Kart:StaticRoot"];
        var art = string.IsNullOrWhiteSpace(root) ? null : Path.Combine(Path.GetFullPath(root, app.Environment.ContentRootPath), "assets", "site");
        app.MapGet("/r/{key}", (string key, HttpContext ctx, RoomManager rooms, ILogger<RoomManager> log) =>
            Page(key, ctx, rooms, log, art));
    }

    // The tag comes from a supported embedded catalog, never directly from
    // the query or headers. A site-only update or rollback can change the files.
    static string PlainPicture(LinkLanguage language, string? art)
    {
        var file = $"og.{language.Tag}.jpg";
        return language.Tag != "en" && art != null && File.Exists(Path.Combine(art, file))
            ? "/assets/site/" + file : "/assets/site/og.jpg";
    }

    sealed record Invite(bool Public, string? Name = null, string? Racer = null);

    static async Task<IResult> Page(string key, HttpContext ctx, RoomManager rooms, ILogger<RoomManager> log, string? art)
    {
        bool picture = key.EndsWith(".jpg", StringComparison.Ordinal);
        if (RoomHandoff.NormalizeCode(picture ? key[..^4] : key) is not { } code)
            return picture ? Results.NotFound() : Results.Redirect(LinkLanguage.ForwardChoice(ctx.Request, "/"));
        var invite = await FindAsync(rooms, code, RoomHandoff.Network(ctx.Connection.RemoteIpAddress));
        var language = LinkLanguage.For(ctx.Request);
        ctx.Response.Headers.Vary = "Accept-Language";
        if (picture)
        {
            if (invite?.Name == null) return Results.NotFound();
            if (await InviteCard.JpegAsync(code, invite.Name, invite.Racer, language, log) is not { } jpeg) return Results.Redirect(PlainPicture(language, art));
            ctx.Response.Headers.CacheControl = "public, max-age=86400";   // its address changes with what it shows
            return Results.File(jpeg, "image/jpeg");
        }

        bool previewer = LinkPage.IsPreviewer(ctx.Request);
        // drawn before its address is given out, so that a page never names a picture that is not there
        bool drawn = invite?.Name != null && previewer && await InviteCard.JpegAsync(code, invite.Name, invite.Racer, language, log) != null;

        var origin = $"{ctx.Request.Scheme}://{ctx.Request.Host}";
        var sent = LinkPage.SentCode(ctx.Request);
        // The scanned screen is a hint. The game resolves it against the current private roster.
        var screen = ctx.Request.Query["screen"].ToString();
        var hint = screen.Length is > 0 and <= 40 && screen.All(c => char.IsAsciiLetterOrDigit(c) || c == ' ')
            ? "&screen=" + Uri.EscapeDataString(screen) : "";
        ctx.Response.Headers.CacheControl = "no-cache";
        return Results.Content(new LinkPage
        {
            Language = language.Tag,
            Title = invite switch
            {
                null => language.Text("That room has closed"),
                { Public: true } => language.Text("Join a public race in Billionaire Kart"),
                { Name: null } => language.Text("Race with friends in Billionaire Kart"),
                _ => language.Text("{name} wants to race you", "name", invite.Name),
            },
            Description = invite == null ? language.Text("Open one of your own in Billionaire Kart.") : invite.Public ? language.Text("Race in room {code}. Anyone can join.", "code", code) : language.Text("Join room {code} in Billionaire Kart.", "code", code),
            Image = origin + (drawn ? $"/r/{code}.jpg?v={InviteCard.Version(code, invite!.Name!, invite.Racer, language)}&hl={language.Tag}" : PlainPicture(language, art)),
            Game = LinkLanguage.ForwardChoice(ctx.Request, $"/play?room={code}{hint}{(sent != null ? "&i=" + sent : "")}"),
            Button = invite != null ? language.Text("Join the race") : language.Text("Play now"),
            Redirect = !previewer,
        }.Html(), "text/html; charset=utf-8");
    }

    /// <summary>Only a friends' room identifies its host. A public link is useful while somebody is still there.</summary>
    static async Task<Invite?> FindAsync(RoomManager rooms, string code, string network)
    {
        Invite? found = null;
        if (rooms.Rooms.TryGetValue(code, out var room) && Misses.TryCount(network, MissesAllowed, count: false))
            await RoomManager.WithRoom(room, r =>
            {
                if (r.Closed) return Task.CompletedTask;
                if (r.IsPublic) { if (r.Members.Count > 0) found = new(true); }
                else if (r.Host is { } h && r.Find(h) is { } host) found = new(false, host.Name ?? Fmt.Handle(host.Player.HandleTitle, host.Player.HandleNumber), host.Racer);
                else found = new(false);   // spectators can still invite friends to take the first seat
                return Task.CompletedTask;
            });
        if (found == null) Misses.TryCount(network, MissesAllowed);
        return found;
    }
}
