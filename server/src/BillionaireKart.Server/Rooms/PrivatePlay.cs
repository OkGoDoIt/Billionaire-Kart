using System.Security.Cryptography;
using System.Text.Json;
using static BillionaireKart.Server.Rooms.RoomManager;

namespace BillionaireKart.Server.Rooms;

public sealed partial class Room
{
    /// <summary>Only private rooms explicitly created through Add players use these rules.</summary>
    public bool Unified { get; init; }
    internal int Watchers => _watchers.Count;
    public int DriverCount => Members.Count(m => !m.DisplayOnly);
    int Minimum => Unified ? 1 : 2;
    bool Driving(Member m) => !m.DisplayOnly && Present(m);
    // Keep the assignment for a reconnect, but phones looking at their own fallback views
    // while a TV is unavailable count as distinct displays for the next track.
    Guid ActiveScreen(Member m) => m.Screen is Guid id && Find(id) is { } screen && Present(screen) ? id : m.Device;
    public bool SharedPick => Unified && Rules.Mode == RaceMode.Single &&
        Members.Where(Driving).Select(ActiveScreen).Distinct().Take(2).Count() <= 1;
    public string? Highlight { get; private set; }

    // A local race has no network grid or clock. Keep just the driver's latest
    // progress so a late arrival can see how long they might have to wait.
    internal sealed record SoloRun(Guid Owner, string TrackId, int? Lap = null, int? Laps = null,
        bool Paused = false, string Stage = "racing", bool CanShare = true, Dictionary<string, int>? Scores = null);
    internal SoloRun? Solo { get; private set; }

    // A local game can open its first invitation from pause. Reserve the lobby
    // before publishing its code so a guest cannot start another race over it.
    void HoldRace(Member owner, JsonElement request)
    {
        if (owner.DisplayOnly || Str(request, "hold") is not { } track || !S.Tracks.Contains(track) || !HasTrack(track)) return;
        if (Rules.Mode == RaceMode.Cup && (Rules.Cup == null || !S.Cups[Rules.Cup].Contains(track))) return;
        Solo = new(owner.Id, track, Paused: true);
    }

    // In a private cup only, carry completed rounds into the shared race.
    // Rebuild points from complete permutations of the same field. Never
    // import a rating, a player's identity, or a result into a public room.
    CupState? ReadGrid(JsonElement msg)
    {
        if (Rules.Cup == null || !S.Cups.TryGetValue(Rules.Cup, out var tracks) ||
            !msg.TryGetProperty("places", out var rows) || rows.ValueKind != JsonValueKind.Object) return null;
        var cup = new CupState { Tracks = tracks.ToList() };
        foreach (var row in rows.EnumerateObject())
        {
            if (cup.Places.Count == 8 || !S.Racers.Contains(row.Name) || !HasRacer(row.Name) ||
                row.Value.ValueKind != JsonValueKind.Array || row.Value.GetArrayLength() >= tracks.Count ||
                cup.Places.Count > 0 && row.Value.GetArrayLength() != cup.Index) return null;
            cup.Index = row.Value.GetArrayLength();
            var ranks = new int[tracks.Count];
            if (!cup.Places.TryAdd(row.Name, ranks)) return null;
            int points = 0, i = 0;
            foreach (var rank in row.Value.EnumerateArray())
            {
                if (rank.ValueKind != JsonValueKind.Number || !rank.TryGetInt32(out var n) || n is < 1 or > 8) return null;
                ranks[i++] = n;
                points += Wire.CupPoints[n - 1];
            }
            cup.Totals.Add(row.Name, points);
            cup.CpuRacers.Add(row.Name);
        }
        int count = cup.Places.Count;
        if (count is < 2 or > 8 || count != 8 && Rules.Cpus) return null;
        for (int i = 0; i < cup.Index; i++)
            if (!cup.Places.Values.Select(row => row[i]).Order().SequenceEqual(Enumerable.Range(1, count))) return null;
        cup.LocalFieldSize = count;
        return cup;
    }

    internal void ShareRace(Guid id, JsonElement msg, long now)
    {
        if (!Unified || IsPublic || Solo?.Owner != id || Phase != Phase.Lobby || Find(id) is not { } owner) return;
        bool start = Flag(msg, "start") == true;
        var track = Solo.TrackId;
        CupState? grid = null;
        if (Rules.Mode == RaceMode.Cup)
        {
            grid = ReadGrid(msg);
            if (grid == null || !grid.Places.ContainsKey(owner.Racer ?? "") ||
                (grid.Tracks[grid.Index] != track && (grid.Index == 0 || grid.Tracks[grid.Index - 1] != track)) ||
                Members.Count(m => !m.DisplayOnly) > grid.Places.Count)
            { Err(owner, "lineup"); return; }
            track = grid.Tracks[grid.Index];
            if (!start)
            {
                // Guests may have selected a racer before the first grid update.
                var free = new Queue<string>(grid.Places.Keys.Where(k => Members.All(m => m.Racer != k)));
                foreach (var m in Members.Where(m => !m.DisplayOnly && !grid.Places.ContainsKey(m.Racer ?? "")))
                    m.Racer = free.Dequeue();
                Solo = Solo with { Scores = grid.Totals };
                Broadcast();
                return;
            }
            if (Members.Any(m => Driving(m) && !grid.Places.ContainsKey(m.Racer ?? ""))) { Err(owner, "lineup"); return; }
        }
        if (!start || !HasTrack(track) || !Driving(owner) || WaitingForUpdate(now) || manager.Draining ||
            (Version is { } version && (owner.Conn == null || !RunsOn(owner.Conn, version))))
        { Err(owner, "lineup"); return; }
        StopOffering();
        Solo = null;
        Cup = grid;
        Last = null;
        StartRace(track, now);
    }

    internal void SoloDone(Guid id, long now)
    {
        if (Solo?.Owner != id) return;
        Solo = null;
        AdmitWatchers(now);
        Broadcast();
        TellStale(now);
    }

    internal void SoloTrack(Guid id, string? track)
    {
        if (Solo?.Owner != id || Solo.TrackId == track || track == null || Rules.Cup == null ||
            !S.Cups.TryGetValue(Rules.Cup, out var tracks) || !tracks.Contains(track)) return;
        Solo = new(id, track);
        Broadcast();
    }

    internal void SoloStatus(Guid id, JsonElement msg)
    {
        if (Solo?.Owner != id) return;
        var stage = msg.TryGetProperty("stage", out _) ? Str(msg, "stage") : "racing";
        if (stage is not ("racing" or "results") || Flag(msg, "paused") is not bool paused ||
            !msg.TryGetProperty("laps", out var total) || total.ValueKind != JsonValueKind.Number ||
            !total.TryGetInt32(out var laps) || laps is < 1 or > 99 ||
            !msg.TryGetProperty("lap", out var current) || current.ValueKind != JsonValueKind.Number ||
            !current.TryGetInt32(out var lap) || lap < 1 || lap > laps) return;
        var status = Solo with { Lap = lap, Laps = laps, Paused = paused, Stage = stage };
        if (Solo == status) return;
        Solo = status;
        Broadcast();
    }

    // A watcher may ask to race next. Keep the request on this connection only,
    // without reserving a kart or exposing the player's private name in a preview.
    readonly Dictionary<Connection, (long At, JsonElement Request)> _queued = [];
    internal int QueuedCount => _queued.Count;

    void WatchPrivate(Connection c, JsonElement request, long now, bool joining = false)
    {
        bool added = _watchers.Add(c);
        c.Watching = this;
        if (joining || Flag(request, "queue") == true)
        {
            _queued[c] = (now, request.Clone());
            if (Phase != Phase.Race && Solo == null) AdmitWatchers(now); // the finish beat the invitation
        }
        else _queued.Remove(c);
        Broadcast();
        if (added && c.Watching == this) SendPendingKnocks(c);
    }

    // Admit in arrival order under the room lock, then publish the whole lineup once.
    // The usual checks apply, including the available AI karts in a continuing cup.
    void AdmitWatchers(long now)
    {
        if (_queued.Count == 0) return;
        var pending = _queued.OrderBy(pair => pair.Value.At).ToArray();
        _queued.Clear();
        foreach (var (c, (_, request)) in pending)
        {
            // A legacy Join was waiting for the lobby to change versions. Join
            // rechecks CanSeat, including any store build admitted just before it.
            if (!c.IsActive(now) || (Str(request, "t") == "watch" && !CanWatch(c))) continue;
            var name = Str(request, "name");
            if (Join(c.Player, c, now, name, request: request, publish: false) != "screen") continue;
            // The scanned display went away or filled up during the race.
            var own = JsonSerializer.SerializeToElement(new { kind = Str(request, "kind"), racer = Str(request, "racer") });
            Join(c.Player, c, now, name, request: own, publish: false);
        }
    }

    // Previewing the invitation neither takes a seat nor opens the stream.
    internal void Preview(Connection c, long now)
    {
        if (Closed) { c.SendText("""{"t":"err","code":"no_room"}"""); return; }
        object room = Unified ? RoomView.Build(this, S, at: now, preview: true) : new { code = Code, @public = IsPublic };
        c.SendText(JsonSerializer.Serialize(new { t = "preview", room }, RoomView.Json));
    }

    // A QR may outlive the device that showed it. Never hand its destination to
    // the next user of the same color, even when that person uses the same hardware.
    readonly HashSet<string> _screenHints = [];
    string NewScreenHint()
    {
        string hint;
        do hint = RandomNumberGenerator.GetHexString(10, lowercase: true);
        while (!_screenHints.Add(hint));
        return hint;
    }

    void NameSharedScreens()
    {
        foreach (var m in Members)
        {
            if (m.Local != null || m.Screen != m.Id || m.Label != null) continue;
            if (!m.DisplayOnly && !Members.Any(g => g != m && g.Screen == m.Id && !g.DisplayOnly)) continue;
            m.Label = ScreenLabel(m.Kind!);
            foreach (var seat in Members.Where(x => x.LocalTo == m.Id)) seat.Label = m.Label;
        }
    }

    static readonly string[] Colors = ["Blue", "Gold", "Green", "Red", "Purple", "Orange", "Pink", "Silver"];
    string ScreenLabel(string kind)
    {
        for (int i = 0; ; i++)
        {
            string color = i < Colors.Length ? Colors[i] : $"Extra {i - Colors.Length + 1}";
            if (Members.All(m => m.Label?.StartsWith(color + " ", StringComparison.Ordinal) != true))
                return $"{color} {kind}";
        }
    }

    bool BetweenRounds => Unified && Phase == Phase.Results && Cup != null;
    internal IEnumerable<string>? AvailableKarts => BetweenRounds
        ? Cup!.CpuRacers.Where(id => Cup.Index + 1 < Cup.Tracks.Count && HasRacer(id) && Members.All(m => m.Racer != id))
        : null;

    string? FreeRacer(string? requested, Member m)
    {
        if (BetweenRounds)
        {
            if (m.Racer != null) return m.Racer;
            var free = AvailableKarts!;
            return requested != null && free.Contains(requested) ? requested : free.FirstOrDefault();
        }
        bool Free(string id) => (Solo?.Scores?.ContainsKey(id) ?? true) && HasRacer(id) && !Members.Any(x => x != m && x.Racer == id);
        if (requested != null && S.Racers.Contains(requested) && Free(requested)) return requested;
        return m.Racer ?? S.Racers.FirstOrDefault(Free);
    }

    internal bool Reclaimable(Member m, long now) => Unified && !m.DisplayOnly && AwayTooLong(m, now);
    int ReclaimableCount(long now) => Unified ? Members.Count(m => Reclaimable(m, now)) : 0;
    int _lastReclaimable;

    // Test the view and kart together before giving up any held seat. Fill a vacant
    // spot first. If a group dropped together, taking its primary would lose every seat.
    string? SeatFor(Guid target, Member? current, long now, out Member? replace)
    {
        replace = null;
        bool fullScreen = Members.Count(x => x != current && !x.DisplayOnly && x.Screen == target) >= 4;
        if (!fullScreen && (current is { DisplayOnly: false } || !NoSeat)) return null;
        replace = Members.Where(m => Reclaimable(m, now) && (!fullScreen || m.Screen == target))
            .OrderBy(m => m.DisconnectedAt).ThenBy(m => m.Local == null).FirstOrDefault();
        return replace != null ? null : fullScreen ? "screen" : "full";
    }

    bool Sharing(Guid id, long now) =>
        Members.Any(x => x.Id != id && x.Screen == id && !Reclaimable(x, now));

    bool CanUse(Guid id, string? screen, long now, out Guid target)
    {
        target = id;
        if (screen is null or "own" or "display") return true;
        if (!Guid.TryParse(screen, out target)) return false;
        return target == id || Find(target) is { Local: null } other && other.Screen == target &&
            Present(other) && !Sharing(id, now);
    }

    // A phone can share its own race, but cannot give up its kart to become a display.
    // Older clients without a device kind still get their existing display behavior.
    static bool DisplayOnlyRequested(JsonElement request) =>
        Flag(request, "displayOnly") == true && Str(request, "kind") is not ("phone" or "handheld");

    internal string? Admission(Connection c, JsonElement request, long now, out Member? replace)
    {
        replace = null;
        if (!CanSeat(c)) return "version";
        if (Find(c.PlayerId) != null) return null;
        if (Unified)
        {
            if (Phase == Phase.Race) return "racing";
            if (DisplayOnlyRequested(request)) return null;
            if (BetweenRounds && !AvailableKarts!.Any() || Solo?.Scores?.Count <= DriverCount) return "full";
            if (!CanUse(c.PlayerId, Str(request, "screen"), now, out var target)) return "screen";
            return SeatFor(target, null, now, out replace);
        }
        return IsFull(now) ? "full" : null;
    }

    void Configure(Member m, JsonElement request)
    {
        m.Kind = Str(request, "kind") switch
        {
            "tv" => "TV",
            "TV" or "Mac" or "iPad" or "phone" or "handheld" or "tablet" or "PC" or "computer" or "browser" => Str(request, "kind"),
            _ => "screen",
        };
        m.ScreenHint = NewScreenHint();
        m.DisplayOnly = DisplayOnlyRequested(request);
        m.Screen = !m.DisplayOnly && Guid.TryParse(Str(request, "screen"), out var target) ? target : m.Id;
        if (!m.DisplayOnly) m.Racer = FreeRacer(Str(request, "racer"), m);
    }

    void ChangeScreen(Member m, string? screen, string? racer, string? kind)
    {
        var now = Clock.Now;
        if (!CanUse(m.Id, screen, now, out var target)) { Err(m, "screen"); return; }
        bool display = screen == "display";
        if (display)
        {
            // A phone may have opened into a tablet or connected to a TV since joining.
            // Kept builds omit kind here and have already released their local controls.
            if (kind is "phone" or "handheld") { Err(m, "screen"); return; }
            if (kind is "tablet" or "TV" && kind != m.Kind)
            {
                m.Kind = kind;
                m.Label = null;
            }
        }
        else
        {
            if (m.DisplayOnly && (BetweenRounds && !AvailableKarts!.Any() || Solo?.Scores?.Count <= DriverCount)) { Err(m, "full"); return; }
            if (SeatFor(target, m, now, out var replace) is { } error) { Err(m, error); return; }
            if (replace != null) Remove(replace, now);
            if (m.DisplayOnly) (Came, Latest) = (Came + 1, m.Id);
        }
        if (target != m.Id && m.Screen == m.Id) ReleaseScreen(m);   // a late return now uses its own screen
        m.DisplayOnly = display;
        m.Screen = target;
        m.Racer = display ? null : FreeRacer(m.Racer ?? racer, m);
        ClearEmptyRace();
        Broadcast();
    }

    // An extra pad or keyboard layout belongs to the authenticated device. Its key is local to that device.
    // No player cookie, rating, additional network connection, or independently transferable seat is created.
    internal void LocalDriver(Connection c, JsonElement request, long now)
    {
        if (Find(c.PlayerId) is not { } parent || parent.Conn != c) return;
        var key = Str(request, "key");
        if (!Unified || Phase is not (Phase.Lobby or Phase.Results) || !Present(parent) || parent.Screen != parent.Id ||
            key is not { Length: > 0 and <= 40 } || key.Any(char.IsControl)) { Err(parent, "bad"); return; }
        var m = Members.Find(x => x.LocalTo == parent.Id && x.Local == key);
        if (Flag(request, "remove") == true)
        {
            if (m != null) Remove(m, now);
            Broadcast();
            return;
        }
        // A preset belongs to this seat only. Validate it before reclaiming a place
        // and never reserve a public handle or change the device owner's identity.
        (int Title, int Number)? preset = null;
        if (request.TryGetProperty("handle", out var handle))
        {
            if (handle.ValueKind != JsonValueKind.Object ||
                !handle.TryGetProperty("title", out var t) || t.ValueKind != JsonValueKind.Number ||
                !t.TryGetInt32(out var title) || Data.Handles.Title(title) == null ||
                !handle.TryGetProperty("number", out var n) || n.ValueKind != JsonValueKind.Number ||
                !n.TryGetInt32(out var number) || number is < 1 or > 9999)
            { Err(parent, "bad"); return; }
            preset = (title, number);
        }
        if (m == null)
        {
            if (BetweenRounds && !AvailableKarts!.Any() || Solo?.Scores?.Count <= DriverCount) { Err(parent, "full"); return; }
            if (SeatFor(parent.Id, null, now, out var replace) is { } error) { Err(parent, error); return; }
            if (replace != null) Remove(replace, now);
            m = new Member
            {
                Player = new PlayerInfo { Id = Guid.NewGuid() }, LocalTo = parent.Id, Local = key,
                Screen = parent.Id, Kind = parent.Kind, Label = parent.Label, ScreenHint = parent.ScreenHint, JoinedAt = now,
                ConnectedSince = now, LastFrameAt = now, Conn = c, Version = c.Version, Moves = c.Moves,
            };
            Members.Add(m);
            (Came, Latest) = (Came + 1, m.Id);
        }
        if (preset is { } chosen) (m.Player.HandleTitle, m.Player.HandleNumber) = chosen;
        if (request.TryGetProperty("name", out _)) m.Name = CleanName(Str(request, "name"));
        if (m.Racer == null || !BetweenRounds && request.TryGetProperty("racer", out _)) m.Racer = FreeRacer(Str(request, "racer"), m);
        Broadcast();
    }

    internal Guid? DriverOn(Guid device, string? key) =>
        key == null ? device : Members.Find(m => m.LocalTo == device && m.Local == key)?.Id;

    // A TV and the phones controlling its karts share one horn. Use the
    // same active display as the track picker, including after a disconnect.
    const int HornIntervalMs = 5000;
    readonly Dictionary<Guid, long> _hornReady = [];
    internal long? HonkAt { get; private set; }
    internal int Honks { get; private set; }

    // Both shared selection and a vote with no ballots are untimed.
    bool _sharedAtPick;
    void SetPickClock(long now)
    {
        _sharedAtPick = SharedPick;
        Until = Unified ? null : now + Ms(S.TrackPickSeconds);
        _hornReady.Clear();
        Honks = 0;
        HonkAt = null;
    }

    void StartBallotClock(long now)
    {
        var duration = Ms(S.PrivateTrackPickSeconds);
        Until = now + duration;
        HonkAt = duration > HornIntervalMs + 1000 ? now + HornIntervalMs : null;
    }

    internal long? NextHonk(Member member)
    {
        if (Phase != Phase.Track || HonkAt is not long first || !Present(member)) return null;
        var screen = ActiveScreen(member);
        bool hasDriver = false;
        foreach (var m in Members)
        {
            if (!Driving(m) || ActiveScreen(m) != screen) continue;
            if (m.Track == null) return null;
            hasDriver = true;
        }
        return hasDriver ? _hornReady.GetValueOrDefault(screen, first) : null;
    }

    internal void Honk(Guid device, long now)
    {
        if (Find(device) is not { } m || NextHonk(m) is not long at || now < at ||
            Until is not long end || now >= end || !Members.Any(x => Driving(x) && x.Track == null)) return;
        _hornReady[ActiveScreen(m)] = now + HornIntervalMs;
        Honks++;
        Broadcast();
    }

    internal void HighlightTrack(Guid id, string? track)
    {
        if (Phase != Phase.Track || !SharedPick || Find(id) is not { } m || !Present(m) ||
            track == null || track != "random" && (!S.Tracks.Contains(track) || !HasTrack(track))) return;
        Highlight = track;
        var json = JsonSerializer.Serialize(new { t = "highlight", id = track });
        foreach (var x in Members) if (x.Local == null) x.Conn?.SendText(json);
        foreach (var c in _watchers) c.SendText(json);
    }

    internal void Back(Guid id)
    {
        if (!Unified || Phase != Phase.Track || Find(id) is not { } m || !Present(m)) return;
        BackToLobby();
        if (Last != null) Phase = Phase.Results;
        Broadcast();
    }
}
