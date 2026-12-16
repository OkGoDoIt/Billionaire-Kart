using System.Net;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Web;

namespace BillionaireKart.Server.Rooms;

/// <summary>
/// Rooms nearby (docs/online-protocol.md): a friends' room shows by name to people on its host's own network, so nobody has
/// to pass on a code at home. A network is an address as <see cref="RoomHandoff.Network"/> groups them; it is kept with the
/// connection and the room, in memory, and never stored, logged, or sent. Whoever looks is told once a second at most, and
/// only of changes.
/// </summary>
public sealed class Nearby(RoomManager rooms) : BackgroundService
{
    static readonly TimeSpan Every = TimeSpan.FromSeconds(1);

    /// <summary>The network a connection is on, or null where an address says nothing about who is near: a phone carrier puts strangers behind one.</summary>
    public static string? NetworkOf(IPAddress? address, Cities cities) =>
        address == null || cities.Network(address)?.Mobile == true ? null : RoomHandoff.Network(address);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(Every);
        while (await timer.WaitForNextTickAsync(ct))
            foreach (var c in rooms.Connections.Values.Where(c => c.LooksNear))
                try { await TellAsync(rooms, c, Clock.Now); }
                catch (Exception e) { rooms.Log.LogError(e, "Rooms nearby failed"); }
    }

    /// <summary>Sends a device the rooms near it, if they are not the ones it knows already.</summary>
    public static async Task TellAsync(RoomManager rooms, Connection c, long now)
    {
        var json = JsonSerializer.Serialize(new { t = "near", rooms = await FindAsync(rooms, c, now) }, RoomView.Json);
        if (json == c.NearTold) return;
        c.NearTold = json;
        c.SendText(json);
    }

    static async Task<List<object>> FindAsync(RoomManager rooms, Connection c, long now)
    {
        int max = rooms.Settings.Current.NearbyRoomsMax;
        if (c.Network is not { } here || max <= 0) return [];
        var found = new List<(long Since, object Room)>();
        int open = 0;
        foreach (var room in rooms.Rooms.Values.Where(r => !r.IsPublic && r.NearNetwork == here))
            await RoomManager.WithRoom(room, r =>
            {
                if (r.Closed || r.NearNetwork != here || r.NearHost(now) is not { } host || r.Find(c.PlayerId) != null) return Task.CompletedTask;
                open++;
                // a full one cannot be joined, and neither can one that this copy of the game can never race in
                if (r.Members.Count >= rooms.Settings.Current.MaxMembersPerRoom || !r.CanSeat(c)) return Task.CompletedTask;
                found.Add((host.JoinedAt, new
                {
                    code = r.Code, name = host.Name, handle = new { title = host.Player.HandleTitle, number = host.Player.HandleNumber },
                    racer = host.Racer, members = r.Members.Count, phase = Wire.Name(r.Phase),
                }));
                return Task.CompletedTask;
            });
        // so many on one address are a campus, a hotel, or a carrier, not a living room
        return open > max ? [] : [.. found.OrderBy(f => f.Since).Select(f => f.Room)];
    }
}
