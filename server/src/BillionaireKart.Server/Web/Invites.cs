using BillionaireKart.Server.Pages.Admin;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Web;

/// <summary>
/// A room's link, /r/{code}: what Share in a friends' room sends. Apps that preview links get a card with who invites and the
/// code (InviteCard.cs), and a person goes straight on into the game (/play?room={code}), which says what became of a room
/// that has closed. A preview is made once and kept for good, so nothing on it changes by itself: not who is in, nor who is ahead.
/// </summary>
public static class InviteApi
{
    /// <summary>Codes that name no room, from one address in ten minutes, before every code looks closed to it: the card
    /// says the host's name, which is for the people who were sent the link.</summary>
    const int MissesAllowed = 60;
    static readonly TallyLimit Misses = new();

    public static void Map(WebApplication app) => app.MapGet("/r/{key}", Page);

    sealed record Invite(string Name, string? Racer);

    static async Task<IResult> Page(string key, HttpContext ctx, RoomManager rooms)
    {
        bool picture = key.EndsWith(".jpg", StringComparison.Ordinal);
        if (RoomHandoff.NormalizeCode(picture ? key[..^4] : key) is not { } code) return picture ? Results.NotFound() : Results.Redirect("/");
        var invite = await FindAsync(rooms, code, RoomHandoff.Network(ctx.Connection.RemoteIpAddress));
        if (picture)
        {
            if (invite == null) return Results.NotFound();
            ctx.Response.Headers.CacheControl = "public, max-age=86400";   // its address changes with what it shows
            return Results.File(InviteCard.Jpeg(code, invite.Name, invite.Racer), "image/jpeg");
        }

        var origin = $"{ctx.Request.Scheme}://{ctx.Request.Host}";
        var sent = LinkPage.SentCode(ctx.Request);
        ctx.Response.Headers.CacheControl = "no-cache";
        return Results.Content(new LinkPage
        {
            Title = invite != null ? $"{invite.Name} wants to race you" : "That room has closed",
            Description = invite != null ? $"Join room {code} in Billionaire Kart." : "Open one of your own in Billionaire Kart.",
            Image = invite != null ? $"{origin}/r/{code}.jpg?v={InviteCard.Version(code, invite.Name, invite.Racer)}" : $"{origin}/assets/og.jpg",
            Game = $"/play?room={code}{(sent != null ? "&i=" + sent : "")}",
            Button = invite != null ? "Join the race" : "Play now",
            Redirect = !LinkPage.IsPreviewer(ctx.Request),
        }.Html(), "text/html; charset=utf-8");
    }

    /// <summary>Who invites to this room: its host, by the name that the room shows. Null when there is no such friends' room.</summary>
    static async Task<Invite?> FindAsync(RoomManager rooms, string code, string network)
    {
        Invite? found = null;
        if (rooms.Rooms.TryGetValue(code, out var room) && !room.IsPublic && Misses.TryCount(network, MissesAllowed, count: false))
            await RoomManager.WithRoom(room, r =>
            {
                if (!r.Closed && r.Host is { } h && r.Find(h) is { } host) found = new(host.Name ?? Fmt.Handle(host.Player.HandleTitle, host.Player.HandleNumber), host.Racer);
                return Task.CompletedTask;
            });
        if (found == null) Misses.TryCount(network, MissesAllowed);
        return found;
    }
}
