using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Web;

namespace BillionaireKart.Server.Rooms;

/// <summary>
/// Private listings show one advertiser’s chosen name and require approval. Older rooms retain their direct invitations. A network is an address as <see cref="RoomHandoff.Network"/> groups them; it is kept with the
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

    public static async Task HandleAsync(RoomManager rooms, Connection c, JsonElement msg, long now)
    {
        if (RoomManager.Flag(msg, "look") is bool look)
        {
            c.LooksNear = look;
            c.SupportsKnocks = look && RoomManager.Flag(msg, "unified") == true;
            c.NearTold = null;
            if (look) await TellAsync(rooms, c, now);
        }
        var own = c.Watching ?? rooms.MemberOf.GetValueOrDefault(c.PlayerId);
        if (own != null && RoomManager.Flag(msg, "show") is bool show)
            await RoomManager.WithRoom(own, r => { r.ShowNear(c, show, RoomManager.Str(msg, "name")); return Task.CompletedTask; });
        if (RoomManager.Str(msg, "ask") is { } id)
        {
            // A nearby row alone never grants admission. Recheck eligibility under the room gate.
            var target = c.Network != null
                ? rooms.Rooms.Values.FirstOrDefault(r => r.FlagOn(c.Network)?.Id == id) : null;
            bool sent = false;
            if (target != null && await WithinLimitAsync(rooms, c.Network, now))
                await RoomManager.WithRoom(target, r => { sent = r.Knock(c, id, now, RoomManager.Str(msg, "name")); return Task.CompletedTask; });
            if (!sent) c.SendText("""{"t":"knock","status":"expired"}""");
        }
        if (own != null && RoomManager.Str(msg, "reply") is { } reply && RoomManager.Flag(msg, "accept") is bool yes)
        {
            // The guest can be on another participant's network. Never hold two room gates.
            string? network = null;
            await RoomManager.WithRoom(own, r => { network = r.RequestNetwork(reply); return Task.CompletedTask; });
            if (network != null)
            {
                bool allowed = await WithinLimitAsync(rooms, network, now);
                await RoomManager.WithRoom(own, r => { r.Reply(c, reply, yes, now, allowed); return Task.CompletedTask; });
            }
        }
        if (RoomManager.Str(msg, "cancel") is { } cancel && c.Knocked is { } requested)
            await RoomManager.WithRoom(requested, r => { r.CancelKnock(c, cancel); return Task.CompletedTask; });
    }

    /// <summary>Sends a device the rooms near it, if they are not the ones it knows already.</summary>
    public static async Task TellAsync(RoomManager rooms, Connection c, long now)
    {
        var json = JsonSerializer.Serialize(new { t = "near", rooms = await FindAsync(rooms, c.Network, c.PlayerId, now, c) }, RoomView.Json);
        if (json == c.NearTold) return;
        c.NearTold = json;
        c.SendText(json);
    }

    // Count the same live offers for discovery, requests, and approvals. A legacy room can
    // retain its network long after the host has gone. A hidden room contributes nothing.
    static async Task<bool> WithinLimitAsync(RoomManager rooms, string? network, long now,
        Action<Room, Room.NearbyFlag?, Member?>? collect = null)
    {
        int max = rooms.Settings.Current.NearbyRoomsMax;
        if (network is not { } here || max <= 0) return false;
        var candidates = rooms.Rooms.Values.Where(r => r.ListedOn(here)).ToList();
        if (collect == null && candidates.Count <= max) return true;
        int open = 0;
        foreach (var room in candidates)
        {
            await RoomManager.WithRoom(room, r =>
            {
                if (r.Closed) return Task.CompletedTask;
                var flag = r.Unified ? r.ActiveFlag(here, now) : null;
                var host = !r.Unified && r.NearNetwork == here ? r.NearHost(now) : null;
                if (flag != null || host != null)
                {
                    open++;
                    collect?.Invoke(r, flag, host);
                }
                return Task.CompletedTask;
            });
            if (open > max) return false;
        }
        return true;
    }

    internal static async Task<List<object>> FindAsync(RoomManager rooms, string? network, Guid? player, long now, Connection? c = null)
    {
        var found = new List<(long Since, object Room)>();
        bool allowed = await WithinLimitAsync(rooms, network, now, (r, flag, host) =>
        {
            if (player is Guid id && r.Find(id) != null || c?.Watching == r) return;
            if (flag != null)
            {
                if (c == null || c.SupportsKnocks && r.CanSeat(c))
                    found.Add((flag.Since, new { id = flag.Id, label = flag.Label, mode = Wire.Name(r.Rules.Mode) }));
                return;
            }
            if (host == null || c == null || c.SupportsKnocks || r.IsFull(now) || !r.CanSeat(c)) return;
            found.Add((host.JoinedAt, new
            {
                code = r.Code, name = host.Name, handle = new { title = host.Player.HandleTitle, number = host.Player.HandleNumber },
                racer = host.Racer, members = r.Members.Count, phase = Wire.Name(r.Phase),
            }));
        });
        return allowed ? [.. found.OrderBy(f => f.Since).Select(f => f.Room)] : [];
    }
}

public sealed partial class Room
{
    // Listing and request ids are ephemeral, unrelated to either player id or the actual invitation code.
    // Other rooms can look up the listing id without taking two gates. The devices
    // advertising it and the pending requests are only read or changed under this room's gate.
    internal sealed record NearbyFlag(string Id, long Since)
    {
        internal Dictionary<Connection, string> Devices { get; } = [];
        internal Connection? Advertiser;
        internal string Label => Devices[Advertiser!];

        // Prefer the original player when several people share this room on the same network.
        internal void Announce(Connection? creator)
        {
            if (creator != null && Devices.ContainsKey(creator)) Advertiser = creator;
            else if (Advertiser == null || !Devices.ContainsKey(Advertiser)) Advertiser = Devices.Keys.First();
            var message = JsonSerializer.Serialize(new { t = "nearHost", id = Id, label = Label });
            foreach (var device in Devices.Keys) device.SendText(message);
        }
    }
    readonly ConcurrentDictionary<string, NearbyFlag> _flags = new();
    internal NearbyFlag? FlagOn(string network) => _flags.GetValueOrDefault(network);
    internal bool ListedOn(string network) => !IsPublic && (Unified ? _flags.ContainsKey(network) : NearNetwork == network);
    internal NearbyFlag? ActiveFlag(string network, long now) =>
        Phase is Phase.Lobby or Phase.Results && FlagOn(network) is { } flag && flag.Advertiser?.IsActive(now) == true ? flag : null;

    sealed record Request(Connection Guest, string FlagId, string Id, string Label, long Expires);
    readonly List<Request> _requests = [];
    readonly Dictionary<Guid, long> _declined = [];

    // Public handles belong to the authenticated connection. A typed nickname only
    // travels with this particular offer or request and never changes that handle.
    static string NearbyName(Connection c, string? name) =>
        CleanName(name) ?? $"{Data.Handles.Title(c.Player.HandleTitle) ?? "Racer"} #{c.Player.HandleNumber}";

    bool Participant(Connection c) =>
        Unified && !IsPublic && !Closed && (Find(c.PlayerId)?.Conn == c || _watchers.Contains(c));

    void OfferNearby(Connection c, bool show, string? name)
    {
        if (!Participant(c) || c.Network is not { } here) return;
        if (!show || Phase is not (Phase.Lobby or Phase.Results)) { StopOffering(c); return; }
        if (FlagOn(here) is not { } flag)
        {
            _flags[here] = flag = new NearbyFlag(Guid.NewGuid().ToString("N"), Clock.Now);
        }
        flag.Devices[c] = NearbyName(c, c.Watching == this ? name : Find(c.PlayerId)?.Name);
        Rules.Nearby = true;
        flag.Announce(Members.FirstOrDefault(m => m.Local == null)?.Conn);
    }

    void RefreshNearbyName(Member member)
    {
        if (!Unified || member.Conn is not { Network: { } here } c || FlagOn(here) is not { } flag ||
            !flag.Devices.ContainsKey(c)) return;
        var name = NearbyName(c, member.Name);
        if (flag.Devices[c] == name) return;
        flag.Devices[c] = name;
        if (flag.Advertiser == c) flag.Announce(c);
    }

    // A device can withdraw only its own offer. A vote or a race closes them all.
    void StopOffering(Connection? c = null)
    {
        if (!Unified) return;
        if (c == null)
        {
            foreach (var ask in _requests.ToArray()) Complete(ask, "expired");
            _flags.Clear();
        }
        else
        {
            if (c.Network is not { } here || FlagOn(here) is not { } flag || !flag.Devices.Remove(c)) return;
            if (flag.Devices.Count > 0)
            {
                if (flag.Advertiser == c) flag.Announce(null);
                return;
            }
            _flags.TryRemove(here, out _);
            foreach (var ask in _requests.Where(k => k.Guest.Network == here).ToArray()) Complete(ask, "expired");
        }
        Rules.Nearby = !_flags.IsEmpty;
        if (!Rules.Nearby) _declined.Clear();
    }

    bool CanAsk(Connection guest, string id, long now) =>
        Unified && !IsPublic && !Closed && guest.IsActive(now) && guest.Network is { } here &&
        ActiveFlag(here, now)?.Id == id && Find(guest.PlayerId) == null && guest.Watching != this && CanSeat(guest);

    static string KnockMessage(Request ask) => JsonSerializer.Serialize(new { t = "knock", id = ask.Id, label = ask.Label });

    void SendPendingKnocks(Connection c)
    {
        if (!Unified || _requests.Count == 0) return;
        CancelKnock(c);   // already came in by code
        foreach (var ask in _requests) c.SendText(KnockMessage(ask));
    }

    void BroadcastKnock(string json)
    {
        // One message per device, including displays without a driver and people just watching.
        foreach (var m in Members) if (m.Local == null) m.Conn?.SendText(json);
        foreach (var c in _watchers) c.SendText(json);
    }

    internal bool Knock(Connection guest, string id, long now, string? name)
    {
        if (!CanAsk(guest, id, now) || _declined.GetValueOrDefault(guest.PlayerId) > now) return false;
        var pending = _requests.Find(k => k.Guest == guest);
        if (pending == null)
        {
            if (guest.Knocked != null) return false;
            pending = new(guest, id, Guid.NewGuid().ToString("N"), NearbyName(guest, name), now + 60_000);
            guest.Knocked = this;
            _requests.Add(pending);
            BroadcastKnock(KnockMessage(pending));
        }
        guest.SendText(JsonSerializer.Serialize(new { t = "knock", id = pending.Id, label = pending.Label, status = "pending" }));
        return true;
    }

    internal string? RequestNetwork(string id) => _requests.Find(k => k.Id == id)?.Guest.Network;

    internal void Reply(Connection c, string id, bool accept, long now, bool allowed)
    {
        if (!Participant(c) || !c.IsActive(now) || _requests.Find(k => k.Id == id) is not { } request) return;
        if (!allowed || now >= request.Expires || !CanAsk(request.Guest, request.FlagId, now)) { Complete(request, "expired"); return; }
        if (!accept) _declined[request.Guest.PlayerId] = now + 30_000;
        Complete(request, accept ? "accepted" : "declined");
    }

    internal void CancelKnock(Connection guest, string? id = null)
    {
        if (_requests.Find(k => k.Guest == guest && (id == null || k.Id == id)) is { } request) Complete(request, "cancelled");
    }

    void Complete(Request ask, string status)
    {
        _requests.Remove(ask);
        ask.Guest.Knocked = null;
        var update = JsonSerializer.Serialize(new { t = "knock", id = ask.Id, status });
        BroadcastKnock(update);
        if (!Participant(ask.Guest))
            ask.Guest.SendText(status == "accepted" ? JsonSerializer.Serialize(new { t = "knock", id = ask.Id, status, code = Code }) : update);
    }

    void ExpireKnocks(long now)
    {
        if (_flags.IsEmpty) return;
        foreach (var (_, flag) in _flags)
            foreach (var c in flag.Devices.Keys.Where(c => !c.IsActive(now)).ToArray()) StopOffering(c);
        for (int i = _requests.Count - 1; i >= 0; i--)
        {
            var ask = _requests[i];
            if (now >= ask.Expires || !ask.Guest.IsActive(now)) Complete(ask, "expired");
        }
        if (_declined.Count != 0)
            foreach (var id in _declined.Where(k => k.Value <= now).Select(k => k.Key).ToArray()) _declined.Remove(id);
    }
}
