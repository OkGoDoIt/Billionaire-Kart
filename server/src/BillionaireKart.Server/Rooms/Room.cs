using System.Text.Json;
using BillionaireKart.Server.Rating;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Rooms;

/// <summary>
/// One room. Every method here runs with <see cref="Gate"/> held, so a room handles one message at a time.
/// Methods that change what members can see end by sending everyone the full room.
/// </summary>
public sealed partial class Room(string code, bool isPublic, RoomManager manager, long now)
{
    public readonly SemaphoreSlim Gate = new(1, 1);

    /// <summary>This room, in the room log. Its code is used again by later ones.</summary>
    public Guid Id { get; } = Guid.NewGuid();
    public string Code { get; } = code;
    public bool IsPublic { get; } = isPublic;
    public Guid? Host { get; private set; }
    public Phase Phase { get; private set; } = Phase.Lobby;
    public long? Until { get; private set; }
    public Rules Rules { get; } = new();
    public List<Member> Members { get; } = [];
    readonly HashSet<Connection> _watchers = [];
    public RaceState? Race { get; private set; }
    public List<string>? Offer { get; private set; }
    public CupState? Cup { get; private set; }
    public LastResults? Last { get; private set; }
    public bool Closed { get; private set; }
    /// <summary>How many times somebody has taken a seat, and who did last (Web/RoomNews.cs).</summary>
    public int Came { get; private set; }
    public Guid? Latest { get; private set; }
    /// <summary>One sample per new public room, from its first Find a Race until its first rival arrives.</summary>
    internal bool MeasuringWait { get; private set; }

    long _emptySince = now;
    bool _lastFull;
    int _raceCount;
    /// <summary>The race version the current race began on (null: the site named none then). It holds until the race ends.</summary>
    string? _raceVersion;
    // Keep the admitted versions through the finish, even if a deploy retires a build.
    readonly HashSet<string> _raceBuilds = [];

    KartSettings S => manager.Settings.Current;
    static Random Rng => Random.Shared;

    public Member? Find(Guid id) => Members.Find(m => m.Id == id);

    // ---------- one version per race (docs/online-protocol.md) ----------

    /// <summary>The version the room settled on last, between races.</summary>
    string? _runs;

    /// <summary>The first member whose copy of the game cannot change (a store build): the room runs on their version. It
    /// stays on it while their seat is held after a drop, but nobody is moved for someone who is not there.</summary>
    Member? Anchor(Guid? except = null) =>
        Members.Find(m => m.Local == null && m.Moves == Moves.None && m.Id != except && (m.Connected || m.Version == _runs) && manager.Version.Runs(m.Version));

    /// <summary>The race version this room's next race is on: its store player's, otherwise the one the site serves now.
    /// Null while the site names none, when nothing is compared.</summary>
    public string? Version => manager.Version.Current is { } now ? Anchor()?.Version ?? now : null;

    // Browsers still load the exact room files. A store build cannot switch files.
    internal bool RunsOn(Connection c, string version) => c.Version == version ||
        (c.Moves == Moves.None && (Phase == Phase.Race && version == _raceVersion
            ? _raceBuilds.Contains(c.Version) : manager.Version.Compatible(c.Version, version)));

    /// <summary>Whether this device can end up on the same version as everyone who is here already.</summary>
    public bool CanSeat(Connection c)
    {
        if (manager.Version.Current is not { } now) return true;
        // A fixed build would move the whole group to its own version. Earlier versions
        // have no shared selector or local seats, so they cannot run this kind of room.
        if (Unified && c.Moves == Moves.None && c.Version != now &&
            manager.Version.Kept.GetValueOrDefault(c.Version)?.PrivatePlay != true) return false;
        var anchor = Anchor(c.PlayerId)?.Version;
        return c.Moves switch
        {
            Moves.Any => true,
            Moves.Current => (anchor ?? now) is var runs && (runs == now || runs == c.Version),
            Moves.None => anchor != null ? RunsOn(c, anchor)
                : c.Version == now || Members.All(m => m.Id == c.PlayerId || m.Moves == Moves.Any || m.Version == c.Version),
            _ => throw new InvalidOperationException(),
        };
    }

    /// <summary>People who are here or on their way back with another version, not those whose connection dropped.</summary>
    public int Company(long now) => Members.Count(m => m.Conn?.IsActive(now) == true || (m.MovingTo != null && now < m.MoveBy));

    /// <summary>The tracks and racers that the room's version has: a kept one is from before the newest.</summary>
    // During a rollout or a site-only rollback the server can be ahead of the current site too.
    KeptVersion? Content => Version is { } v ? manager.Version.Kept.GetValueOrDefault(v) : null;
    bool HasTrack(string id) => Content?.Tracks.Contains(id) ?? true;
    bool HasRacer(string id) => Content?.Racers.Contains(id) ?? true;

    // These immutable builds through TestFlight 1986 offer “Host picks”. Their guests have
    // no way to vote when it is selected. Never carry the setting over to a different game.
    string? _hostPicksOn;
    public bool HostPicks => _hostPicksOn != null && _hostPicksOn == Version;
    static bool LegacyRules(string? version) => version is
        "1e659166ae77b1" or "1ccb0af5f6e5ba" or "0e6d1272d19cb9" or "1c511d25c70005" or "096146514c5162"
        or "074efe70bc9db3" or "138aa968b1666d" or "1f24e177c03643" or "1a87474db3da67";

    /// <summary>A race is on that began on this version.</summary>
    public bool RacingOn(Connection c) => Phase == Phase.Race && Race != null &&
        (_raceVersion == null || RunsOn(c, _raceVersion));

    /// <summary>Connected, and running the version that counts now: the race's own during a race, otherwise the room's.
    /// Anyone else keeps their seat but takes no part, exactly as after a dropped connection.</summary>
    public bool Present(Member m) => m.Conn is { IsClosed: false } c && (Phase == Phase.Race
        ? RacingOn(c)
        : !m.Idle && (Solo?.Owner == m.Id || Version is not { } v || RunsOn(c, v)));

    /// <summary>Tells every member on another version than the room's to load it, and gives each time to come back, once.
    /// Called when the site was updated, when who is here changed, and when a race ends. A race finishes on the version it
    /// began on, so during one only someone who could watch it is told.</summary>
    public void TellStale(long now)
    {
        if (Version is not { } want || (Phase == Phase.Race && _raceVersion != want)) return;
        _runs = want;
        // back on the room's version without having moved: the page has called its move off, so it is told again next time
        foreach (var m in Members) if (m.MovingTo != null && m.Conn is { } c && RunsOn(c, want)) { m.MovingTo = null; m.Told = null; }
        // Never navigate a local driver away from a race in progress. The owner
        // follows any version change with the rest of the lobby after soloDone.
        var stale = Members.Where(m => Solo?.Owner != m.Id && m.Local == null && m.Connected && !RunsOn(m.Conn!, want) && !(m.Told == m.Conn && m.MovingTo == want)
            && (m.Moves == Moves.Any || want == manager.Version.Current)).ToList();
        // A held seat can return already running the store build. Its old choice must
        // still be cleared even when nobody connected needs to change versions.
        bool changed = false;
        if (_hostPicksOn != null && _hostPicksOn != want) { _hostPicksOn = null; changed = true; }
        foreach (var m in Members)
        {
            if (m.Racer is { } r && !HasRacer(r)) { m.Racer = null; changed = true; }
            if (m.Track is { } t && t != "random" && !HasTrack(t)) { m.Track = null; changed = true; }
        }
        if (stale.Count == 0 && !changed) return;
        foreach (var m in stale)
        {
            if (m.MovingTo != want) { m.MovingTo = want; m.MoveBy = now + Ms(S.UpdateWaitSeconds); }
            m.Told = m.Conn;
            manager.SendOld(m.Conn!, want);
        }
        Broadcast();
    }

    // ---------- membership ----------

    public void Setup()
    {
        if (IsPublic)
        {
            var s = S;
            Rules.Mode = RaceMode.Single; Rules.Cup = null; Rules.Cc = s.PublicCc; Rules.Level = s.PublicLevel;
            Rules.Cpus = true;
        }
    }

    /// <summary>The party code from Apple's Games app that this room was opened with, and who opened it (docs/online-protocol.md, "Parties").</summary>
    public string? Party { get; init; }
    public Guid? PartyBy { get; init; }

    public int Capacity => Math.Max(2, S.MaxMembersPerRoom);
    bool NoSeat => DriverCount >= Capacity;
    /// <summary>No seat for anyone new, not even that of somebody who has been away too long.</summary>
    public bool IsFull(long now) => NoSeat && !Members.Any(m => !m.DisplayOnly && AwayTooLong(m, now));

    /// <summary>How long a member's seat is kept for them after their connection closes.</summary>
    public long HoldMs => Ms(IsPublic ? S.SeatHoldSeconds : S.FriendsSeatHoldMinutes * 60);

    /// <summary>Legacy rooms show on one network. Unified offers are per network in Nearby.cs.</summary>
    public string? NearNetwork { get; private set; }
    Guid? _nearBy;
    Guid? _legacyHiddenBy;

    public void ShowNear(Connection conn, bool show, string? name = null)
    {
        var id = conn.PlayerId;
        if (Unified) { OfferNearby(conn, show, name); return; }
        if (IsPublic || Host != id || Find(id)?.Conn != conn) return;
        (NearNetwork, _nearBy) = (show ? conn.Network : null, id);
        // Through 1986, Invited only and a cellular connection both sent show:false.
        // Keep either private through a handoff. A new host sends its own default
        // automatically, so accept show:true only from the host who turned it off.
        if (!LegacyRules(conn.Version)) return;
        if (!show && (Rules.Nearby || _legacyHiddenBy != null)) _legacyHiddenBy = id;
        if (_legacyHiddenBy != id || Rules.Nearby == show) return;
        if (show) _legacyHiddenBy = null;
        Rules.Nearby = show;
        Broadcast();
    }

    /// <summary>The host of a room that shows itself nearby. One who is out of the game only to invite somebody is still
    /// there; one who has been gone for longer is not, and neither is the room.</summary>
    public Member? NearHost(long now) =>
        !Unified && Rules.Nearby && Host is { } h && h == _nearBy && Find(h) is { } m && !AwayTooLong(m, now) ? m : null;

    /// <summary>Adds a player, or re-binds their connection if they already have a seat. `name` is the typed one, so that
    /// nobody sees them come in under another first (private rooms). Returns an error code or null.</summary>
    public string? Join(PlayerInfo player, Connection? conn, long now, string? name = null, bool finding = false, JsonElement request = default, bool publish = true)
    {
        if (Closed) return "no_room";
        if (conn != null && !CanSeat(conn)) return "version";
        var m = Find(player.Id);
        if (m != null)
        {
            m.Player = player;
            if (conn != null) Attach(m, conn, now);
            else Broadcast();
            return null;
        }
        if (Unified && conn != null)
        {
            if (Admission(conn, request, now, out var replace) is { } error) return error;
            // Older store builds offer Start even while the host is racing locally.
            // Keep them on their waiting screen until the lobby is open again.
            if (Solo != null && conn.Moves == Moves.None && manager.Version.Current is { } current &&
                current != conn.Version && RoomManager.Flag(request, "wait") != true)
            {
                WatchPrivate(conn, request, now, joining: true);
                return null;
            }
            if (replace != null) Remove(replace, now);
        }
        else if (NoSeat)
        {
            // a friend who is here comes before the one who has been away the longest
            var gone = Members.Where(x => !x.DisplayOnly && AwayTooLong(x, now)).MinBy(x => x.DisconnectedAt);
            if (gone == null) return "full";
            Remove(gone, now);
        }

        m = new Member
        {
            Player = player, JoinedAt = now, ConnectedSince = now, LastFrameAt = now, Conn = conn,
            DisconnectedAt = conn == null ? now : 0, Version = conn?.Version ?? "", Moves = conn?.Moves ?? Moves.Current,
            Spectating = Phase == Phase.Race && Race != null && !Race.Slots.Any(sl => sl.Member == player.Id),
        };
        if (Unified) Configure(m, request);
        Members.Add(m);
        if (!m.DisplayOnly) (Came, Latest) = (Came + 1, m.Id);
        if (!finding) MeasuringWait = false;   // an invitation says nothing about matchmaking speed
        else if (Came == 1) MeasuringWait = IsPublic && Present(m) && conn!.IsActive(now);
        manager.MemberOf[player.Id] = this;
        // Publish membership before clearing Watching so a simultaneous Leave sees one or the other.
        if (conn?.Watching == this) StopWatching(conn, publish: false);
        Host ??= player.Id;
        m.Stay = manager.Stays.Joined(Id, Code, IsPublic, player.Id, Host == player.Id);
        if (!IsPublic && CleanName(name) is { } typed) { m.Name = typed; manager.Stays.Named(m.Stay, typed); }

        if (Unified && Members.Count == 1 && RoomManager.Str(request, "t") == "create" && request.TryGetProperty("rules", out var rules))
        {
            SetRules(m.Id, rules, publish: false);
            HoldRace(m, request);
        }
        if (publish)
        {
            MembersChanged(now);
            TellStale(now);   // a store player has come, or someone who is not on the room's version yet
        }
        if (conn != null) SendPendingKnocks(conn);
        return null;
    }

    public void Attach(Member m, Connection conn, long now, bool clearName = false)
    {
        if (clearName) m.Name = null;
        var old = m.Conn;
        if (Unified && old != conn)
        {
            if (old != null) StopOffering(old);
            m.Showing = m.Away = false;
        }
        m.Conn = conn;
        m.Idle = false;
        m.Player = conn.Player;
        m.Version = conn.Version; m.Moves = conn.Moves;
        if (old == null) m.ConnectedSince = now;
        m.DisconnectedAt = 0;
        m.LastFrameAt = now;
        if (m.MovingTo != null && Present(m))
        {
            m.MovingTo = null;
            // a timer that ran out meanwhile leaves them a moment to see where they are
            if (Until is long u) Until = Math.Max(u, now + 5000);
        }
        // back on another version: the stand-in drives on
        if (Phase == Phase.Race && Race != null)
            m.Spectating = !Present(m) || !m.DisplayOnly && !Race.Slots.Any(sl => sl.Member == m.Id);
        if (Unified)
            foreach (var extra in Members.Where(x => x.LocalTo == m.Id))
            {
                extra.Conn = conn;
                extra.Version = conn.Version;
                extra.Moves = conn.Moves;
                extra.LastFrameAt = now;
                extra.DisconnectedAt = 0;
                extra.Idle = false;
                if (old != conn) extra.Away = false;
                if (Race != null) extra.Spectating = !Present(extra) || !Race.Slots.Any(sl => sl.Member == extra.Id);
                if (clearName) extra.Name = null;
            }
        MembersChanged(now);
        TellStale(now);
        if (old != conn) SendPendingKnocks(conn);
    }

    /// <summary>A connection closed. The member keeps their seat for a while.</summary>
    public async Task DetachAsync(Connection conn, long now)
    {
        var m = Members.Find(x => x.Conn == conn);
        if (m == null) return;
        StopOffering(conn);
        if (!Unified) ReleaseScreen(m);
        foreach (var member in Members.Where(x => x.Conn == conn))
        {
            member.Conn = null;
            member.Away = false;
            member.Showing = false;
            member.DisconnectedAt = now;
        }
        if (Host == m.Id && IsPublic) Host = PickHost();
        MembersChanged(now);
        await CheckPhaseDoneAsync(now);
    }

    public async Task LeaveAsync(Guid id, long now)
    {
        var m = Find(id);
        if (m == null) return;
        Remove(m, now);
        MembersChanged(now);
        TellStale(now);   // the last store player has gone: back to the version the site serves
        await CheckPhaseDoneAsync(now);
    }

    void MembersChanged(long now)
    {
        UpdateMembers(now);
        ReassignOwners(now);
        Broadcast();
    }

    /// <summary>A dropped host keeps their seat. Another active member takes over CPU ownership
    /// and legacy nearby announcements. Keep the host through a required version change, up to its deadline.</summary>
    bool PassHost(long now)
    {
        if (Host is not Guid id || Find(id) is not { } host) return false;
        if (host.MovingTo != null && now < host.MoveBy) return false;
        if (host.Conn?.IsActive(now) == true && (host.MovingTo == null || Present(host))) return false;
        var next = Members.Where(m => m.Local == null && Present(m) && m.Conn!.IsActive(now)).MinBy(m => (m.ConnectedSince, m.JoinedAt));
        if (next == null) return false;
        Host = next.Id;
        return true;
    }

    /// <summary>Only people who can race together count. A held seat, a device on another version, or a silent
    /// socket cannot start a public vote or hold up a friends' room.</summary>
    bool UpdateMembers(long now)
    {
        bool changed = CancelUnstartedRace(now);
        if (Phase != Phase.Race && Solo == null && _queued.Count > 0) { AdmitWatchers(now); changed = true; }
        if (manager.Draining) return changed;
        if (Phase == Phase.Race) return !IsPublic && PassHost(now);
        foreach (var m in Members)
        {
            bool idle = m.Conn is { } c && !c.IsActive(now);
            if (m.Idle == idle) continue;
            m.Idle = idle;
            changed = true;
        }
        if (!IsPublic)
        {
            if (Unified && Phase == Phase.Track && SharedPick != _sharedAtPick)
            {
                SetPickClock(now);
                foreach (var m in Members) m.Track = null;
                changed = true;
            }
            return PassHost(now) || changed;
        }
        if (Phase == Phase.Results) return changed;

        int here = Members.Count(Present);
        if (MeasuringWait && (here != 1 || Came != 1))
        {
            // Losing the first player counts as an unmatched search. A reconnect or rematch can't add a sample.
            MeasuringWait = false;
            manager.RivalWaits.Record(now, here >= 2 ? now - Members[0].JoinedAt : null);
        }
        if (here < 2)
        {
            if (Phase == Phase.Lobby && Until == null) return changed;
            BackToLobby();
            return true;
        }
        if (Phase == Phase.Lobby && (Until == null || (here >= Capacity && Until > now)))
        {
            Until = here >= Capacity ? now : now + manager.PublicWaitMs(this, now);
            return true;
        }
        return changed;
    }

    void BackToLobby()
    {
        Phase = Phase.Lobby;
        Highlight = null;
        Until = null;
        Offer = null;
        foreach (var m in Members) { m.Track = null; m.Ready = false; }
    }

    void Remove(Member m, long now)
    {
        if (Unified)
        {
            if (m.Local == null && m.Conn != null) StopOffering(m.Conn);
            Members.RemoveAll(x => x.LocalTo == m.Id);
        }
        ReleaseScreen(m);
        Members.Remove(m);
        if (Solo?.Owner == m.Id) Solo = null;
        ClearEmptyRace();
        if (m.Local != null) return;
        if (Race is { } race && now < race.StartAt) m.Raced.Remove(race.N);
        manager.Stays.Left(m.Stay, Host == m.Id, [.. m.Raced]);
        manager.MemberOf.TryRemove(new KeyValuePair<Guid, Room>(m.Id, this));
        if (Members.Count == 0) _emptySince = now;
        if (Host == m.Id) Host = PickHost();
    }

    void ClearEmptyRace()
    {
        // Empty displays and spectators can keep the invitation, but nobody can finish an abandoned race.
        if (IsPublic || DriverCount != 0) return;
        Race = null;
        Cup = null;
        Last = null;
        BackToLobby();
    }

    /// <summary>Gone for longer than a dropped connection takes. A public room gives the seat away then; a friends' room
    /// keeps it for FriendsSeatHoldMinutes (a phone stops the game while its player is in Messages), but does not wait for them.</summary>
    bool AwayTooLong(Member m, long now) => !m.Connected && now - m.DisconnectedAt > Ms(S.SeatHoldSeconds);

    /// <summary>The member connected the longest, preferring connected ones.</summary>
    Guid? PickHost() =>
        Members.Where(m => m.Local == null).OrderBy(m => m.Connected ? 0 : 1).ThenBy(m => m.ConnectedSince).ThenBy(m => m.JoinedAt).FirstOrDefault()?.Id;

    public void UpdateHandle(Guid id, int title, int number)
    {
        var m = Find(id);
        if (m == null) return;
        m.Player.HandleTitle = title;
        m.Player.HandleNumber = number;
        RefreshNearbyName(m);
        Broadcast();
    }

    public void Kick(Guid id) => Find(id)?.Conn?.Close(System.Net.WebSockets.WebSocketCloseStatus.PolicyViolation, "banned");

    // ---------- watching without a seat ----------

    // A watcher never causes a room to change version, even when using a store build.
    internal string? WatchVersion => Phase == Phase.Race ? _raceVersion : Version;
    bool CanWatch(Connection c) => Solo != null && _queued.ContainsKey(c)
        ? CanSeat(c) : WatchVersion is not { } v || RunsOn(c, v);

    internal async Task<string?> WatchAsync(Connection c, long now, JsonElement request = default)
    {
        if (Closed || (IsPublic && Members.Count == 0)) return "no_room";
        if (!CanWatch(c)) return "version";
        // A former driver who left may still watch the private race. A driver who
        // still has a seat cannot switch to watching while that race is running.
        if (!Unified && Race?.Slots.Any(s => s.Member == c.PlayerId) == true) return "bad";
        if (Find(c.PlayerId) is { } driver)
        {
            // Reconnecting after promotion can replay the preceding watch request.
            if (Unified && driver.Conn == c && RoomManager.Flag(request, "queue") == true) { SendRoom(driver); return null; }
            if (driver.Conn != c || IsPublic || Phase != Phase.Lobby && !(Unified && Phase == Phase.Results)) return "bad";
            if (Unified && Sharing(driver.Id, now)) return "screen";
            // Giving up a store build's seat can move everyone else to a version it cannot watch.
            if (manager.Version.Current is { } current && !RunsOn(c, Anchor(driver.Id)?.Version ?? current)) return "version";
            await LeaveAsync(driver.Id, now);
        }
        if (Unified) WatchPrivate(c, request, now);
        else
        {
            _watchers.Add(c);
            c.Watching = this;
            c.SendText(RoomJson(watching: true));
        }
        return null;
    }

    internal void StopWatching(Connection c, bool publish = true)
    {
        if (!_watchers.Contains(c)) return;
        StopOffering(c);   // send any expiration before a watcher switches to a seat
        _watchers.Remove(c);
        _queued.Remove(c);
        c.Watching = null;
        if (Unified && publish) Broadcast();
        if (!IsPublic && Members.Count == 0 && _watchers.Count == 0) _emptySince = Clock.Now;
    }

    /// <summary>Watching allows only catch-up, leaving, and requesting a seat in this room between races.</summary>
    internal string? WatcherCommand(Connection c, string? command, string? code, string? name, long now, JsonElement request = default)
    {
        if (!_watchers.Contains(c)) return "no_room";
        switch (command)
        {
            case "leave": StopWatching(c); return null;
            case "loaded": SendKarts(c); return null;
            case "watch" when code == Code:
                if (Unified) WatchPrivate(c, request, now);
                else c.SendText(RoomJson(watching: true));
                return null;
            case "join" when code == Code && Phase != Phase.Race: return CanWatch(c) ? Join(c.Player, c, now, name, request: request) : "version";
            default: return "bad";
        }
    }

    // ---------- lobby and picks ----------

    void ReleaseScreen(Member m)
    {
        if (m.Screen == m.Id)
            foreach (var guest in Members.Where(x => x.Screen == m.Id)) guest.Screen = Unified ? guest.Id : null;
        m.Screen = null; m.Showing = false;
    }

    // Only change where this member watches. The member, grid slot, and controller stay together.
    public void SetScreen(Guid id, string? screen, string? racer = null, string? kind = null)
    {
        if (Find(id) is not { } m) return;
        if (IsPublic || Phase is not (Phase.Lobby or Phase.Results) || !Present(m)) { Err(m, "screen"); return; }
        if (Unified) { ChangeScreen(m, screen, racer, kind); return; }
        Guid? next = null;
        if (screen != "own")
        {
            if (!Guid.TryParse(screen, out var target) || Find(target) is not { } other ||
                (target != id && (other.Screen != target || !Present(other) || Members.Count(g => g != m && g.Screen == target) >= 4)))
            { Err(m, "screen"); return; }
            next = target;
        }
        if (next != m.Screen) { ReleaseScreen(m); m.Screen = next; }
        Broadcast();
    }

    public void SetRacer(Guid id, string? racer)
    {
        var m = Find(id);
        if (m == null) return;
        if (Unified && (m.DisplayOnly || Cup != null && Phase == Phase.Results || Solo?.Scores is { } scores && !scores.ContainsKey(racer ?? ""))) { SendRoom(m); return; }
        if (racer == null || !S.Racers.Contains(racer) || !HasRacer(racer)) { Err(m, "bad"); return; }
        if (Phase == Phase.Race && Race != null && Race.Slots.Any(sl => sl.Member == id)) { SendRoom(m); return; }
        if (Members.Any(x => x != m && x.Racer == racer)) { SendRoom(m); return; }
        m.Racer = racer;
        Broadcast();
    }

    /// <summary>A typed name for this private room (docs/online-protocol.md). Public rooms refuse it.</summary>
    public void SetName(Guid id, JsonElement name)
    {
        var m = Find(id);
        if (m == null) return;
        if (IsPublic || name.ValueKind != JsonValueKind.String) { Err(m, "bad"); return; }
        var was = m.Name;
        m.Name = CleanName(name.GetString());
        RefreshNearbyName(m);
        if (m.Name != null && m.Name != was) manager.Stays.Named(m.Stay, m.Name);
        Broadcast();
    }

    public const int NameMaxLength = 16;

    /// <summary>Printable text only, runs of whitespace collapsed, trimmed, and at most 16 text elements (an emoji is never cut in half). Empty means no name.</summary>
    public static string? CleanName(string? raw)
    {
        if (raw == null) return null;
        var sb = new System.Text.StringBuilder(raw.Length);
        bool space = false;
        foreach (var rune in raw.EnumerateRunes())
        {
            if (System.Text.Rune.IsWhiteSpace(rune)) { space = sb.Length > 0; continue; }
            var cat = System.Text.Rune.GetUnicodeCategory(rune);
            bool printable = cat switch
            {
                System.Globalization.UnicodeCategory.Control or System.Globalization.UnicodeCategory.Surrogate or
                System.Globalization.UnicodeCategory.PrivateUse or System.Globalization.UnicodeCategory.OtherNotAssigned or
                System.Globalization.UnicodeCategory.LineSeparator or System.Globalization.UnicodeCategory.ParagraphSeparator => false,
                // format characters are invisible (and can reorder text), except the joiner that holds emoji sequences together
                System.Globalization.UnicodeCategory.Format => rune.Value == 0x200D,
                _ => true,
            };
            if (!printable) continue;
            if (space) { sb.Append(' '); space = false; }
            sb.Append(rune.ToString());
        }
        var text = sb.ToString();
        var e = System.Globalization.StringInfo.GetTextElementEnumerator(text);
        var outText = new System.Text.StringBuilder();
        for (int n = 0; n < NameMaxLength && e.MoveNext(); n++) outText.Append(e.GetTextElement());
        var result = outText.ToString().Trim();
        return result.Length == 0 ? null : result;
    }

    public void SetRules(Guid id, JsonElement rules, bool publish = true)
    {
        var m = Find(id);
        if (m == null) return;
        if (Solo != null) { SendRoom(m); return; }
        bool editable = Phase == Phase.Lobby || Unified && Phase == Phase.Results && Cup == null;
        if (IsPublic || !Present(m) || !editable || rules.ValueKind != JsonValueKind.Object) { Err(m, "bad"); return; }

        var mode = Rules.Mode; var cup = Rules.Cup; var cc = Rules.Cc; var level = Rules.Level; var cpus = Rules.Cpus; var nearby = Rules.Nearby;
        bool ok = true;
        foreach (var p in rules.EnumerateObject())
        {
            switch (p.Name)
            {
                case "mode": ok &= p.Value.ValueKind == JsonValueKind.String && Wire.TryMode(p.Value.GetString(), out mode); break;
                case "cup": cup = p.Value.ValueKind == JsonValueKind.String ? p.Value.GetString() : null; ok &= p.Value.ValueKind is JsonValueKind.String or JsonValueKind.Null; break;
                case "cc": ok &= p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt32(out cc) && Wire.CcChoices.Contains(cc); break;
                case "level": ok &= p.Value.ValueKind == JsonValueKind.String && Wire.TryLevel(p.Value.GetString(), out level); break;
                case "cpus": ok &= p.Value.ValueKind is JsonValueKind.True or JsonValueKind.False; if (ok) cpus = p.Value.GetBoolean(); break;
                case "nearby": if (Unified) break; ok &= p.Value.ValueKind is JsonValueKind.True or JsonValueKind.False; if (ok) nearby = p.Value.GetBoolean(); break;
            }
            if (!ok) break;
        }
        if (mode == RaceMode.Cup && (cup == null || !S.Cups.ContainsKey(cup))) ok = false;
        if (!ok) { Err(m, "bad"); return; }

        if (Unified && (mode != Rules.Mode || cup != Rules.Cup) && publish) { Err(m, "bad"); return; }
        if (!Unified && Host == id && LegacyRules(m.Version) && rules.TryGetProperty("pick", out var pick))
            _hostPicksOn = pick.ValueKind == JsonValueKind.String && pick.GetString() == "host" ? m.Version : null;
        if (rules.TryGetProperty("nearby", out _)) _legacyHiddenBy = null;
        Rules.Mode = mode; Rules.Cup = mode == RaceMode.Cup ? cup : null; Rules.Cc = cc; Rules.Level = level; Rules.Cpus = cpus; Rules.Nearby = nearby;
        Cup = null;
        if (publish) Broadcast();
    }

    bool WaitingForUpdate(long now) => Members.Any(m => m.MovingTo != null && now < m.MoveBy && !Present(m));

    public void Start(Guid id, long now, bool solo = false)
    {
        var m = Find(id);
        if (m == null) return;
        if (Solo != null) { SendRoom(m); return; }
        if (Unified && Phase != Phase.Lobby) return;   // another device started first
        if (IsPublic || Phase != Phase.Lobby) { Err(m, "bad"); return; }
        if (UpdateMembers(now)) Broadcast();   // a friend may have gone silent since the last tick
        if (manager.Draining || !Present(m)) return;   // the device has been told "bye" or "old"
        if (Unified && Rules.Mode == RaceMode.Cup && WaitingForUpdate(now)) { SendUpdateWait(m); return; }
        if (Members.Count(Driving) < Minimum || Members.Any(x => Driving(x) && x.Racer == null)) { Err(m, "bad"); return; }

        StopOffering();
        Last = null;
        switch (Rules.Mode)
        {
            case RaceMode.Cup:
                if (Rules.Cup == null || !S.Cups.TryGetValue(Rules.Cup, out var tracks)) { Err(m, "bad"); return; }
                Cup = new CupState { Index = 0, Tracks = tracks.ToList() };
                StartRace(Cup.Tracks[0], now, solo ? m : null);
                break;
            case RaceMode.Single:
                Cup = null;
                StartTrackPhase(now);
                break;
            default:
                throw new InvalidOperationException();
        }
    }

    public async Task PickTrackAsync(Guid id, string? trackId, long now, string? pick = null, bool solo = false)
    {
        var m = Find(id);
        if (m == null) return;
        if (Unified)
        {
            if (Phase != Phase.Track) return;   // another device already chose or went back
            if (UpdateMembers(now)) Broadcast();
            // A pick arriving between the deadline and the next room tick is late.
            if (Until is long end && now >= end) { await CheckPhaseDoneAsync(now); return; }
            // A screen may have joined or dropped while the tap was travelling.
            if (pick != null && pick != (SharedPick ? "shared" : "vote")) { SendRoom(m); return; }
        }
        if (Phase != Phase.Track || !Present(m) || m.DisplayOnly && !SharedPick) { Err(m, "bad"); return; }
        bool valid = trackId == "random" || (trackId != null && (IsPublic ? Offer?.Contains(trackId) == true : S.Tracks.Contains(trackId)) && HasTrack(trackId));
        if (!valid) { manager.Refused(trackId, Version); Err(m, "bad"); return; }
        if (SharedPick)
        {
            if (WaitingForUpdate(now)) { SendUpdateWait(m); return; }
            if (!manager.Draining) StartRace(trackId!, now, solo ? m : null);
            return;
        }
        // In a private room the picker advances to the next local racer
        // after each ballot. A delayed tap must not replace an earlier pick.
        if (Unified && m.Track != null) { SendRoom(m); return; }
        if (Unified && Until == null) StartBallotClock(now);
        m.Track = trackId;
        Broadcast();
        await CheckPhaseDoneAsync(now);
    }

    public async Task ReadyAsync(Guid id, long now, bool replay = false, bool solo = false)
    {
        var m = Find(id);
        if (m == null) return;
        if (Unified && Phase != Phase.Results) return;   // another device advanced first
        if (Phase != Phase.Results) { Err(m, "bad"); return; }
        if (Unified)
        {
            if (UpdateMembers(now)) Broadcast();
            if (manager.Draining || !Present(m) || !Members.Any(Driving) || WaitingForUpdate(now)) return;
            StopOffering();
            if (replay && SharedPick && Last != null) StartRace(Last.TrackId, now, solo ? m : null);
            else AfterResults(now);
            return;
        }
        m.Ready = true;
        Broadcast();
        await CheckPhaseDoneAsync(now);
    }

    void StartTrackPhase(long now)
    {
        Phase = Phase.Track;
        Highlight = null;
        SetPickClock(now);
        Race = null;
        foreach (var m in Members) { m.Track = null; m.Ready = false; }
        Offer = IsPublic ? S.Tracks.Where(HasTrack).OrderBy(_ => Rng.Next()).Take(Math.Max(1, S.PublicTrackOfferCount)).ToList() : null;
        Broadcast();
    }

    /// <summary>Turns a pick into a real track id.</summary>
    string? Resolve(string pick)
    {
        if (pick != "random" && HasTrack(pick)) return pick;   // voted for, or put in a cup, before the room's version changed
        var pool = (IsPublic && Offer is { Count: > 0 } ? Offer : S.Tracks).Where(HasTrack).ToList();
        if (pool.Count == 0) pool = S.Tracks.Where(HasTrack).ToList();   // the room's version changed after the offer was made
        return pool.Count == 0 ? null : pool[Rng.Next(pool.Count)];
    }

    /// <summary>One ticket per vote. Two people choosing the same track give it two chances.</summary>
    internal static string DrawTrack(IEnumerable<string?> votes, Random random)
    {
        var tickets = votes.OfType<string>().ToArray();
        return tickets.Length == 0 ? "random" : tickets[random.Next(tickets.Length)];
    }

    // ---------- race ----------

    void StartRace(string pick, long now, Member? soloRequester = null)
    {
        var s = S;
        var trackId = Resolve(pick);
        if (trackId == null)
        {
            // The online track list can change while people vote. If the retained
            // build has none of them, do not keep drawing from an empty list each tick.
            manager.Log.LogWarning("No online tracks for room {Room} on version {Version}", Code, Version);
            BackToLobby();
            Broadcast();
            return;
        }
        // Decide under the same lock as join and watch, before assigning a grid or a clock.
        // Only hand off to the primary driver who opted in. Keep recent drops on
        // the network grid. Older detached seats can return to this waiting lobby.
        // Continuing cups never request this handoff: their points belong to the room.
        if (soloRequester is { Local: null } driver && Unified && Watchers == 0 && Driving(driver) &&
            (manager.Version.Current is not { } current || driver.Version == current) &&
            Members.All(m => m == driver || AwayTooLong(m, now)))
        {
            Last = null;
            Cup = null;
            BackToLobby();
            Solo = new(driver.Id, trackId);
            driver.Conn!.SendText(JsonSerializer.Serialize(new { t = "solo", code = Code, trackId }));
            Broadcast();
            return;
        }
        if (Cup != null) Cup.Tracks[Cup.Index] = trackId;
        var humans = Members.Where(Driving).OrderBy(_ => Rng.Next()).ToList();
        foreach (var m in Members) { m.Spectating = !Present(m); m.Ready = false; m.Away = false; m.Showing = false; }

        // Anyone without a racer gets a random free one.
        foreach (var m in humans.Where(m => m.Racer == null))
        {
            var free = s.Racers.Where(r => HasRacer(r) && Members.All(x => x.Racer != r)).ToList();
            if (free.Count > 0) m.Racer = free[Rng.Next(free.Count)];
        }
        humans = humans.Where(m => m.Racer != null).Take(8).ToList();
        if (humans.Count < Minimum)
        {
            BackToLobby();
            Broadcast();
            return;
        }

        bool soloFill = Unified && humans.Count == 1 && !Rules.Cpus && Cup?.LocalFieldSize == null;
        if (soloFill) Rules.Cpus = true;
        int slotCount = Cup?.LocalFieldSize ?? (Rules.Cpus ? 8 : humans.Count);
        int cpuCount = Math.Max(0, slotCount - humans.Count);
        var taken = humans.Select(h => h.Racer!).ToHashSet();
        var cpuRacers = new List<string>();
        if (Cup != null)
        {
            // Keep the original grid when a player leaves mid-cup. An AI can take
            // over that kart with its points instead of adding a ninth name.
            var rivals = Unified && Last != null ? Last.Results.OrderBy(r => r.Slot).Select(r => r.Racer) : Cup.CpuRacers;
            cpuRacers.AddRange(rivals.Where(r => HasRacer(r) && !taken.Contains(r)).Take(cpuCount));
        }
        var free2 = s.Racers.Where(r => HasRacer(r) && !taken.Contains(r) && !cpuRacers.Contains(r)).OrderBy(_ => Rng.Next()).ToList();
        cpuRacers.AddRange(free2.Take(cpuCount - cpuRacers.Count));
        if (Cup != null) { Cup.CpuRacers.Clear(); Cup.CpuRacers.AddRange(cpuRacers); }

        var race = new RaceState
        {
            N = ++_raceCount, TrackId = trackId, RandomPick = pick == "random", Seed = Rng.Next(1, int.MaxValue),
            StartAt = now + Ms(s.RaceStartLeadSeconds), SoloFill = soloFill,
        };
        var first = humans.FirstOrDefault()?.Device ?? Host ?? Guid.Empty;
        foreach (var r in cpuRacers)
            race.Slots.Add(new Slot { Index = race.Slots.Count, Racer = r, Level = Rules.Level, Owner = first });
        foreach (var h in humans)
        {
            race.Slots.Add(new Slot { Index = race.Slots.Count, Racer = h.Racer!, Member = h.Id, Device = h.Device, Owner = h.Device });
            h.Raced.Add(race.N);
        }

        _raceVersion = Version;
        _raceBuilds.Clear();
        if (_raceVersion is { } version)
        {
            _raceBuilds.Add(version);
            foreach (var v in manager.Version.Kept.Keys)
                if (manager.Version.Compatible(v, version)) _raceBuilds.Add(v);
        }
        Race = race;
        Highlight = null;
        Phase = Phase.Race;
        Until = race.StartAt + Ms(s.RaceMaxSeconds);
        Offer = null;
        foreach (var m in Members) m.LastFrameAt = now;
        ReassignOwners(now);
        Broadcast();
    }

    // Loading and the flyover already have a grid, but the race hasn't started. Only drivers on that
    // grid can keep it alive. A pause or hidden tab is fine, and after the countdown starts a CPU can take over.
    bool CancelUnstartedRace(long now)
    {
        if (Race is not { } race || now >= race.StartAt) return false;
        if (race.Slots.Count(s => s.Member is Guid id && Find(id) is { } m && Present(m) && m.Conn!.IsActive(now)) >= Minimum) return false;

        Race = null;
        _raceVersion = null;
        // A solo grid that never reached the countdown shouldn't change the group's rules.
        if (race.SoloFill) Rules.Cpus = false;
        if (Cup is { Index: > 0 }) { Cup.Index--; Cup.Ended = !Unified; }   // keep only completed rounds
        else Cup = null;
        foreach (var m in Members)
        {
            m.Raced.Remove(race.N);
            m.Spectating = m.Away = m.Showing = false;
        }
        BackToLobby();
        // Reconnecting to a private cup resumes at the last completed race.
        if (Unified && Cup != null && Last != null)
        {
            Phase = Phase.Results;
            Cup.CpuRacers.Clear();
            Cup.CpuRacers.AddRange(Last.Results.Where(r => r.Member == null).OrderBy(r => r.Slot).Select(r => r.Racer));
        }
        TellStale(now);
        return true;
    }

    bool Silent(Member m, long now) =>
        Phase == Phase.Race && Race != null && now - Math.Max(m.Conn?.DroveAt ?? (m.LocalTo is Guid id ? Find(id)?.LastFrameAt : null) ?? m.LastFrameAt, Race.StartAt) > Ms(S.OwnerSilenceSeconds);

    bool CanOwn(Member? m, long now) => m != null && Present(m) && !Silent(m, now);

    /// <summary>Taking part, rather than watching, updating, or letting a CPU drive.</summary>
    public bool Playing(Member m, long now) => !m.DisplayOnly && !m.Spectating && !m.Away && CanOwn(m, now);

    /// <summary>Who drives the CPU karts: the host in a private room, otherwise (or if the host cannot) the member connected longest.</summary>
    Guid? CpuOwner(long now)
    {
        if (!IsPublic && Host is Guid h && Find(h) is { DisplayOnly: false } && CanOwn(Find(h), now) && !Find(h)!.Spectating) return h;
        return Members.Where(m => !m.DisplayOnly && CanOwn(m, now) && !m.Spectating).OrderBy(m => m.ConnectedSince).ThenBy(m => m.JoinedAt)
            .FirstOrDefault()?.Device;
    }

    /// <summary>Gives every kart to the right device. Returns true when anything moved.</summary>
    bool ReassignOwners(long now)
    {
        if (Phase != Phase.Race || Race == null) return false;
        var cpuOwner = CpuOwner(now);
        bool changed = false;
        foreach (var slot in Race.Slots)
        {
            Guid? want = slot.Member is Guid mid && CanOwn(Find(mid), now) ? slot.Device ?? mid : cpuOwner;
            if (want is Guid w && w != slot.Owner) { slot.Owner = w; changed = true; }
        }
        return changed;
    }

    /// <summary>A frame from a member. <paramref name="driving"/>: it shows that the device drives its karts (true) or has
    /// stopped (false). A member who drives again after a silence gets their kart back.</summary>
    public void Touch(Guid id, long now, bool? driving = null)
    {
        var m = Find(id);
        if (m == null) return;
        bool wasSilent = Silent(m, now);
        m.LastFrameAt = now;
        if (driving is bool d && m.Conn is { DroveAt: not null } c) c.DroveAt = d ? now : 0;
        if (wasSilent != Silent(m, now) && ReassignOwners(now)) Broadcast();
    }

    /// <summary>A device has loaded the race. One that comes in late gets every kart as it was last seen, so it can carry on from there.</summary>
    public void SendKarts(Guid id, bool showing = false, bool hints = false)
    {
        if (Phase != Phase.Race || Race == null || Find(id)?.Conn is not { } conn) return;
        if (showing && Find(id) is { Showing: false } m && m.Screen == id) { m.Showing = true; m.Hints = hints; Broadcast(); }
        SendKarts(conn);
    }

    void SendKarts(Connection conn)
    {
        if (Race == null) return;
        foreach (var slot in Race.Slots)
            if (slot.Frame != null) conn.SendBinary(slot.Frame);
    }

    /// <summary>A racer opened or closed their pause menu. Only someone with a kart in the race can be away.</summary>
    public void SetAway(Guid id, bool on)
    {
        var m = Find(id);
        if (m == null) return;
        on &= Phase == Phase.Race && Race != null && (m.DisplayOnly || Race.Slots.Any(sl => sl.Member == id));
        if (m.Away == on) return;
        m.Away = on;
        if (Unified)
            foreach (var extra in Members.Where(x => x.LocalTo == id)) extra.Away = on;
        Broadcast();
    }

    public void RelayEvent(Guid id, JsonElement e)
    {
        var m = Find(id);
        if (m == null || m.Spectating || Race == null || !Race.Slots.Any(s => s.Device == id)) return;
        var json = $$"""{"t":"ev","e":{{e.GetRawText()}},"from":"{{id}}"}""";
        foreach (var x in Members)
            if (x != m && x.Local == null) x.Conn?.SendText(json);
        foreach (var watcher in _watchers) watcher.SendText(json);
    }

    /// <summary>Relays a kart snapshot from its owner. Returns false when it was rejected.</summary>
    public bool RelaySnapshot(Guid id, ReadOnlySpan<byte> frame)
    {
        if (Phase != Phase.Race || Race == null || frame.Length < 10 || frame[0] != 1) return false;
        int slotIndex = frame[1];
        if (slotIndex >= Race.Slots.Count) return false;
        var slot = Race.Slots[slotIndex];
        if (slot.Owner != id) return false;
        slot.Step = BitConverter.ToUInt32(frame[2..6]);
        slot.Distance = BitConverter.ToSingle(frame[6..10]);
        slot.HasSnapshot = true;
        var copy = slot.Frame = frame.ToArray();
        foreach (var x in Members)
            if (x.Id != id && x.Local == null) x.Conn?.SendBinary(copy);
        foreach (var watcher in _watchers) watcher.SendBinary(copy);
        return true;
    }

    public async Task FinishAsync(Guid id, int slotIndex, double time, long now)
    {
        var m = Find(id);
        if (m == null) return;
        if (Phase != Phase.Race || Race == null || slotIndex < 0 || slotIndex >= Race.Slots.Count) { Err(m, "bad"); return; }
        var slot = Race.Slots[slotIndex];
        double elapsed = (now - Race.StartAt) / 1000.0;
        if (slot.Owner != id || Race.Finished.Any(f => f.Slot == slotIndex) || !double.IsFinite(time) || time < 0 || time > elapsed + 2)
        {
            Err(m, "bad");
            return;
        }
        Race.Finished.Add(new FinishEntry(slotIndex, time));
        Race.Finished.Sort((a, b) => a.Time != b.Time ? a.Time.CompareTo(b.Time) : a.Slot.CompareTo(b.Slot));
        for (int i = 0; i < Race.Finished.Count; i++) Race.Finished[i].Rank = i + 1;
        // The kart of someone who has gone races on, but only a player who is here starts the countdown for the rest.
        if (slot.Member is Guid who && Find(who) is { } there && Present(there) && Race.FirstHumanFinishAt == null)
        {
            Race.FirstHumanFinishAt = now;
            Until = Math.Min(Until ?? long.MaxValue, now + Ms(S.FinishGraceSeconds));
        }
        Broadcast();
        await CheckPhaseDoneAsync(now);
    }

    async Task EndRaceAsync(long now)
    {
        var race = Race!;
        var s = S;
        var finishedSlots = race.Finished.Select(f => f.Slot).ToHashSet();
        var order = race.Finished.Select(f => race.Slots[f.Slot]).ToList();
        order.AddRange(race.Slots.Where(sl => !finishedSlots.Contains(sl.Index))
            .OrderByDescending(sl => sl.HasSnapshot ? sl.Distance : float.NegativeInfinity).ThenBy(sl => sl.Index));

        bool Absent(Slot sl) => sl.Member is Guid mid && !(Find(mid) is { } who && Present(who));
        bool rated = IsPublic && order.Count >= 2;
        if (rated)
        {
            // A member who left or dropped (and had not finished) is last among humans.
            var gone = order.Where(sl => Absent(sl) && !finishedSlots.Contains(sl.Index)).ToList();
            if (gone.Count > 0)
            {
                order.RemoveAll(gone.Contains);
                int lastHuman = order.FindLastIndex(sl => sl.Member != null);
                order.InsertRange(lastHuman + 1, gone);
            }
        }

        double? TimeOf(Slot sl) => race.Finished.Find(f => f.Slot == sl.Index)?.Time;
        s.TrackMinRaceSeconds.TryGetValue(race.TrackId, out var minSeconds);

        Dictionary<Guid, RatingChange> changes = [];
        if (rated)
        {
            var entries = order.Select(sl => new RatedEntry(sl.Index, sl.Racer, sl.Member, sl.Member == null ? sl.Level : null,
                TimeOf(sl), !finishedSlots.Contains(sl.Index), Absent(sl),
                Voided: minSeconds > 0 && TimeOf(sl) is double t && t < minSeconds)).ToList();
            try
            {
                var startedAt = DateTimeOffset.UtcNow - TimeSpan.FromMilliseconds(Math.Max(0, now - race.StartAt));
                changes = await manager.Rating.RateAndStoreAsync(Code, race.TrackId, Rules.Cc, Rules.Level, startedAt, entries);
            }
            catch (Exception e)
            {
                manager.Log.LogError(e, "Could not rate race {N} in room {Room}", race.N, Code);
            }
            foreach (var (pid, c) in changes)
                if (Find(pid) is Member mm) { mm.Player.Mu = c.Mu; mm.Player.Sigma = c.Sigma; }
        }

        var rows = new List<ResultRow>();
        for (int i = 0; i < order.Count; i++)
        {
            var sl = order[i];
            int points = i < Wire.CupPoints.Length ? Wire.CupPoints[i] : 0;
            changes.TryGetValue(sl.Member ?? Guid.Empty, out var ch);
            rows.Add(new ResultRow(sl.Index, sl.Racer, sl.Member, i + 1, TimeOf(sl), !finishedSlots.Contains(sl.Index), points,
                ch?.Before, ch?.After));
            if (Cup != null)
            {
                Cup.Totals[sl.Racer] = Cup.Totals.GetValueOrDefault(sl.Racer) + points;
                if (!Cup.Places.TryGetValue(sl.Racer, out var places)) Cup.Places[sl.Racer] = places = new int[Cup.Tracks.Count];
                if (Cup.Index < places.Length) places[Cup.Index] = i + 1;
            }
        }

        Last = new LastResults(race.TrackId, rows);
        Race = null;
        Phase = Phase.Results;
        Until = Unified ? null : now + Ms(s.ResultsSeconds);
        foreach (var m in Members) { m.Ready = false; m.Spectating = false; m.Away = false; }
        AdmitWatchers(now);
        Broadcast();
        TellStale(now);   // the site may have been updated while they raced, or a store player has come or gone
    }

    void AfterResults(long now)
    {
        if (Members.Count(Driving) < Minimum)
        {
            if (Cup != null) Cup.Ended = Cup.Index + 1 < Cup.Tracks.Count;
            BackToLobby();
            Broadcast();
            return;
        }
        if (Rules.Mode == RaceMode.Cup && Cup != null && !IsPublic)
        {
            if (Cup.Index + 1 < Cup.Tracks.Count)
            {
                Cup.Index++;
                StartRace(Cup.Tracks[Cup.Index], now);
            }
            else
            {
                Phase = Phase.Lobby;
                Until = null;
                Broadcast();
            }
            return;
        }
        StartTrackPhase(now);
    }

    // ---------- timers ----------

    /// <summary>Moves on when the current phase is done, by its rule or by its timer.</summary>
    async Task CheckPhaseDoneAsync(long now)
    {
        if (Closed) return;
        // Shutting down: a race in progress may still end, but nothing new begins.
        if (manager.Draining && Phase != Phase.Race) return;
        if (UpdateMembers(now)) Broadcast();
        // People fetching an update are on their way back: nobody starts the next race without them, for a while.
        if (Phase != Phase.Race && WaitingForUpdate(now)) return;
        bool anyone = Members.Any(Present);
        bool due = Until is long u && now >= u;
        switch (Phase)
        {
            case Phase.Lobby:
                if (IsPublic && due) StartTrackPhase(now);
                break;
            case Phase.Track:
            {
                if (Members.Count(Driving) < Minimum)
                {
                    BackToLobby();
                    Broadcast();
                }
                else if (SharedPick) break;
                else if (HostPicks)
                {
                    var choice = Host is Guid id && Find(id) is { } host && Present(host) ? host.Track : null;
                    if (due || choice != null) StartRace(choice ?? "random", now);
                }
                else if (due || Members.Where(Driving).All(m => m.Track != null))
                {
                    var pick = DrawTrack(Members.Where(Driving).Select(m => m.Track), Rng);
                    StartRace(pick, now);
                }
                break;
            }
            case Phase.Race:
            {
                var race = Race!;
                bool allIn = race.Finished.Count >= race.Slots.Count;
                bool grace = race.FirstHumanFinishAt is long f && now >= f + Ms(S.FinishGraceSeconds);
                bool max = now >= race.StartAt + Ms(S.RaceMaxSeconds);
                if (allIn || grace || max) await EndRaceAsync(now);
                break;
            }
            case Phase.Results:
            {
                if (Unified || !anyone) break;
                bool allReady = Members.Where(Present).All(m => m.Ready);
                if (allReady || due) AfterResults(now);
                break;
            }
            default:
                throw new InvalidOperationException();
        }
    }

    /// <summary>Nobody is ever sent to an empty public room, so it need not wait as long as a friends' room does.</summary>
    const double PublicIdleMinutes = 5;

    /// <summary>Called a few times a second by the ticker.</summary>
    public async Task TickAsync(long now)
    {
        if (Closed) return;
        var s = S;
        if (Unified) ExpireKnocks(now);
        // Preserve a local race through a brief socket drop. A vanished driver
        // must not lock the lobby for the full private-seat retention period.
        if (Solo != null && Find(Solo.Owner) is { } owner &&
            (owner.Conn != null ? !owner.Conn.HeardRecently(now) : now - owner.DisconnectedAt > Connection.ActiveMs))
            SoloDone(owner.Id, now);
        foreach (var m in Members.Where(m => m.Local == null && AwayTooLong(m, now) && (IsPublic || now - m.DisconnectedAt > Ms(s.FriendsSeatHoldMinutes * 60))).ToList())
            await LeaveAsync(m.Id, now);

        if (Members.Count == 0)
        {
            if (!IsPublic && _watchers.Count != 0) return;
            if (now - _emptySince > Ms(60 * (IsPublic ? Math.Min(s.RoomIdleMinutes, PublicIdleMinutes) : s.RoomIdleMinutes))) Close();
            return;
        }
        // A private seat can be reclaimed before its disconnected member disappears from the list.
        if (ReassignOwners(now) || _lastFull != IsFull(now) || _lastReclaimable != ReclaimableCount(now)) Broadcast(now);
        await CheckPhaseDoneAsync(now);
    }

    void Close()
    {
        Closed = true;
        manager.Rooms.TryRemove(new KeyValuePair<string, Room>(Code, this));
        manager.Changed?.Invoke(this);
    }

    // ---------- sending ----------

    static long Ms(double seconds) => (long)Math.Round(seconds * 1000);

    void Err(Member m, string code) => m.Conn?.SendText($$"""{"t":"err","code":"{{code}}"}""");

    public void SendRoom(Member m) => m.Conn?.SendText(RoomJson());

    // A blocked Start or direct track choice needs feedback on the device that tapped it.
    // Keep the normal room snapshot for earlier clients. Do not queue a race for later.
    void SendUpdateWait(Member m) => m.Conn?.SendText(JsonSerializer.Serialize(
        new { t = "room", room = View(), waitingForUpdate = true }, RoomView.Json));

    public void Broadcast(long? at = null)
    {
        at ??= Clock.Now;
        if (Unified) NameSharedScreens();
        _lastFull = IsFull(at.Value);
        _lastReclaimable = ReclaimableCount(at.Value);
        var json = RoomJson(at: at);
        foreach (var m in Members) if (m.Local == null) m.Conn?.SendText(json);
        if (_watchers.Count != 0)
        {
            string? view = null, queued = null;
            foreach (var c in _watchers.ToArray())
            {
                if ((!IsPublic || Members.Count != 0) && CanWatch(c))
                    c.SendText(_queued.ContainsKey(c) ? queued ??= RoomJson(watching: true, at: at, queued: true)
                        : view ??= RoomJson(watching: true, at: at));
                else
                {
                    StopWatching(c, publish: false);
                    c.SendText(IsPublic && Members.Count == 0 ? """{"t":"err","code":"no_room"}""" : """{"t":"err","code":"version"}""");
                }
            }
        }
        manager.Changed?.Invoke(this);
    }

    string RoomJson(bool watching = false, long? at = null, bool queued = false) =>
        JsonSerializer.Serialize(new { t = "room", room = RoomView.Build(this, S, watching, at, queued: queued) }, RoomView.Json);

    public object View(bool watching = false, long? at = null) => RoomView.Build(this, S, watching, at);
}
