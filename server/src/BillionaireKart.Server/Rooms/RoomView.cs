using System.Text.Json;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Rooms;

/// <summary>The room as the wire contract spells it (docs/online-protocol.md).</summary>
public static class RoomView
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static object Build(Room r, KartSettings s, bool watching = false, long? at = null, bool preview = false, bool queued = false) => new
    {
        code = r.Code,
        @public = r.IsPublic,
        watching,
        queued,
        queuedCount = r.QueuedCount,
        solo = r.Solo,
        unified = r.Unified,
        watchers = r.Unified ? r.Watchers : 0,
        highlight = r.Highlight,
        honkAt = r.Phase == Phase.Track ? r.HonkAt : null,
        honks = r.Phase == Phase.Track ? r.Honks : 0,
        host = r.Host,
        phase = Wire.Name(r.Phase),
        until = r.Until,
        capacity = r.Capacity,
        full = (queued && r.Solo != null) || r.Solo?.Scores?.Count <= r.DriverCount || r.IsFull(at ?? Clock.Now),
        holdMs = r.HoldMs,
        rules = new
        {
            mode = Wire.Name(r.Rules.Mode),
            cup = r.Rules.Cup,
            cc = r.Rules.Cc,
            level = Wire.Name(r.Rules.Level),
            cpus = r.Rules.Cpus,
            pick = r.SharedPick ? "shared" : r.HostPicks ? "host" : "vote",
            nearby = !r.IsPublic && r.Rules.Nearby,
        },
        members = r.Members.Select(m => new
        {
            id = m.Id,
            device = m.Device,
            local = m.Local,
            kind = m.Kind,
            label = m.Label,
            screenHint = m.ScreenHint,
            displayOnly = m.DisplayOnly,
            reclaimable = r.Reclaimable(m, at ?? Clock.Now),
            handle = new { title = m.Player.HandleTitle, number = m.Player.HandleNumber },
            name = r.IsPublic || preview ? null : m.Name,   // only private room participants receive these nicknames
            racer = m.Racer,
            screen = m.Screen,
            showing = m.Showing,
            hints = m.Showing && m.Hints,
            ready = m.Ready,
            connected = r.Present(m),   // someone fetching an update has the seat but cannot race yet, as after a drop
            spectating = m.Spectating,
            valuation = (long?)s.Valuation(m.Player.Mu, m.Player.Sigma),
            track = m.Track,
            honkAt = r.NextHonk(m),
            away = m.Away,
        }),
        race = preview || r.Race is not { } race ? null : new
        {
            n = race.N,
            trackId = race.TrackId,
            randomPick = race.RandomPick,
            seed = race.Seed,
            laps = (int?)null,
            startAt = race.StartAt,
            slots = race.Slots.Select(sl => new
            {
                slot = sl.Index,
                racer = sl.Racer,
                member = sl.Member,
                device = sl.Device,
                level = sl.Level is { } l ? Wire.Name(l) : null,
                owner = sl.Owner,
            }),
            finished = race.Finished.Select(f => new { slot = f.Slot, time = f.Time, rank = f.Rank }),
        },
        offer = r.Offer,
        cupState = r.Cup is not { } cup ? null : new { index = cup.Index, tracks = cup.Tracks, totals = cup.Totals, places = cup.Places, ended = cup.Ended, available = r.AvailableKarts },
        last = preview || r.Last is not { } last ? null : new
        {
            trackId = last.TrackId,
            results = last.Results.Select(x => new
            {
                slot = x.Slot, racer = x.Racer, member = x.Member, rank = x.Rank, time = x.Time,
                estimated = x.Estimated, points = x.Points, before = x.Before, after = x.After,
            }),
        },
    };
}
