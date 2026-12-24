namespace BillionaireKart.Server.Desk;

/// <summary>Something a person did at a moment: read a page, opened the game, started a race, left. Of what kind it is, <see cref="Deeds.Words"/> has in words.</summary>
public readonly record struct Deed(string Kind, DateTimeOffset At, Visit V, RaceRun? R = null);

/// <summary>Everything somebody did, one thing after another and over all their visits, for the two pictures that are about what comes after what.</summary>
public static class Deeds
{
    // besides what the visits say (BookLoader): how a visit ends, and how the next one comes
    public const string Left = "left", Later = "later", Another = "another", Never = "never", Now = "now", Closed = "closed";
    /// <summary>In the past tense and about "they": "Finished a race". Those that nobody waits for in between are quiet, and only a step can ask for them.</summary>
    static readonly Dictionary<string, string> Loud = new()
    {
        ["front"] = "Saw the front page", ["guide"] = "Read a track guide", ["directory"] = "Opened the track directory", ["quiz"] = "Took the driver quiz", ["license"] = "Saw a driver’s license", ["support"] = "Read How to play", ["bench"] = "Opened KartBench", ["tvguide"] = "Read the TV guide", ["download"] = "Read a download guide",
        ["preview"] = "Played a track preview", ["play"] = "Pressed Play", ["pad"] = "Became a controller for a friend’s screen", ["opened"] = "Opened the game", ["menu"] = "Reached the main menu", ["racers"] = "Looked at the racers", ["tracks"] = "Looked at the tracks", ["cups"] = "Looked at the cups", ["online"] = "Opened online play",
        ["options"] = "Opened the options", ["howto"] = "Opened the help in the game", ["items"] = "Looked at the items", ["records"] = "Looked at their records", ["started"] = "Started a race", ["finished"] = "Finished a race", ["quit"] = "Gave up a race", ["restarted"] = "Started a race over", [Closed] = "Closed the game in a race",
        ["cup"] = "Started a cup", ["cupdone"] = "Finished a cup", ["room"] = "Got into a room", ["invited"] = "Sent a room link", ["lost"] = "Lost the connection", ["shared"] = "Shared a result", ["trackshare"] = "Shared a track", ["challenge"] = "Took on a shared result", ["padjoin"] = "Had a friend join with a phone", ["tvon"] = "Moved the game to a TV", ["tvfail"] = "Had trouble with the TV",
        ["getapp"] = "Opened Get the App", ["fetched"] = "Downloaded an app", ["installed"] = "Installed the game", ["crash"] = "Had a crash", [Left] = "Left", [Later] = "Came back that day", [Another] = "Came back another day", [Never] = "Has not been back", [Now] = "Still playing",
    };
    public static IReadOnlyDictionary<string, string> Words => Loud;

    static string? KindOf(string what)
    {
        var p = what.Split(':'); var name = p.Length > 1 ? p[1] : "";
        return p[0] switch
        {
            "page" or "screen" => Loud.ContainsKey(name) ? name : null, "section" => name is "racers" or "tracks" ? "cards:" + name : null, "share" => "shared", "invite" => "invited", "challenge_open" => "challenge", "cup_end" => "cupdone", "tv_on" => "tvon", "tv_fail" or "tv_drops" => "tvfail",
            "install_open" => "getapp", "app_offer" => "offered", "app_offer_open" or "store_open" => "pressed", "download" => "fetched", "pad_join" => "padjoin", "online_lost" => "lost", "preview" or "play" or "menu" or "cup" or "installed" or "trackshare" => p[0], _ => null,
        };
    }

    /// <summary>What everybody did, in order. Worked out once for each book.</summary>
    public static IReadOnlyDictionary<Person, Deed[]> Of(DeskBook book) => book.Keep("deeds", () => (IReadOnlyDictionary<Person, Deed[]>)book.People.ToDictionary(p => p, All));

    static Deed[] All(Person p)
    {
        var all = new List<Deed>();
        for (int i = 0; i < p.Visits.Count; i++)
        {
            var v = p.Visits[i]; int first = all.Count;
            if (i > 0) { var was = p.Visits[i - 1]; if (v.At >= was.Last) all.Add(new(v.Day == was.Day ? Later : Another, v.At, v)); }
            Within(v, all);
            var last = all.Count > first ? all.Skip(first).Max(d => d.At) : v.At; if (v.Last > last) last = v.Last; bool closed = v.Races.Count > 0 && v.Races[^1].End is "closed" or "crashed";
            if (v.Here) { if (i == p.Visits.Count - 1) all.Add(new(Now, last, v)); continue; }
            if (!closed) all.Add(new(Left, last, v)); if (i == p.Visits.Count - 1) all.Add(new(Never, last, v));
        }
        return [.. all.OrderBy(d => d.At)];
    }

    static void Within(Visit v, List<Deed> all)
    {
        // the game is open once it was heard to be; a game that was come back to does not start again
        if (v.Opened) all.Add(new("opened", v.Moments.Where(m => m.What is "boot" or "menu" || m.What.StartsWith("screen:", StringComparison.Ordinal)).Select(m => (DateTimeOffset?)m.At).FirstOrDefault() is { } at && (v.Races.Count == 0 || at <= v.Races[0].At) ? at : v.Races.Count > 0 ? v.Races[0].At : v.At, v));
        string? before = null;
        foreach (var (what, at) in v.Moments)
        {
            if (what == "end") { before = null; continue; } if (KindOf(what) is not { } kind) continue;
            if (kind != before) all.Add(new(kind, at, v)); before = kind;   // a page that was loaded again is one page
        }
        foreach (var s in v.Stays) all.Add(new("room", s.From, v));
        foreach (var r in v.Reports) if (r.Crash) all.Add(new("crash", r.At, v));
        for (int i = 0; i < v.Races.Count; i++)
        {
            var r = v.Races[i]; var until = i + 1 < v.Races.Count ? v.Races[i + 1].At : DateTimeOffset.MaxValue; var end = v.Moments.Where(m => m.What == "end" && m.At >= r.At && m.At <= until).Select(m => (DateTimeOffset?)m.At).FirstOrDefault() ?? (r.Seconds is double s ? r.At.AddSeconds(s) : v.Last > r.At && v.Last < until ? v.Last : r.At);
            all.Add(new("started", r.At, v, r)); foreach (var (kind, at) in Parts) if (r.Progress >= at) all.Add(new(kind, r.At + (end - r.At) * Math.Min(1, at / Math.Max(at, r.Progress)), v, r));
            // the crash itself is one of the reports above
            if (r.End is not ("going" or "crashed")) all.Add(new(r.End, end, v, r));
        }
    }
    static readonly (string Kind, double At)[] Parts = [("quarter", .25), ("half", .5), ("most", .75)];
}
