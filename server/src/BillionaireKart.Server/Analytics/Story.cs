using System.Globalization;
using System.Text.Json;
using BillionaireKart.Server.Data;

namespace BillionaireKart.Server.Analytics;

/// <summary>One line of a visit told in words. Kind picks its mark: "race", "good", "bad", or "" for the rest.</summary>
public sealed record StoryLine(double At, string Text, string Kind = "", string? Detail = null, string? Track = null);

/// <summary>A visit's events as a short story: what the visitor looked at, how each race went, what they shared, and what
/// broke. Screens in a row are one line, a race is one line, and what says nothing to a reader (laps, heartbeats) is left out.</summary>
public static class Story
{
    /// <summary>How the line of a race begins that nobody heard the end of.</summary>
    internal const string LeftRace = "Left in the middle of a race on ";
    public static List<StoryLine> Tell(IReadOnlyList<AnalyticsEvent> events, DateTimeOffset started)
    {
        var lines = new List<StoryLine>();
        var screens = new List<string>(); double screensAt = 0;
        var ends = new Dictionary<string, JsonElement>(); var until = new Dictionary<string, DateTimeOffset>();   // a race stands where it ended
        foreach (var e in events.Where(e => e.Name == "race_end")) { var p = Props(e); if (ends.TryAdd(Raw(p, "race"), p)) until[Raw(p, "race")] = e.At; }
        // Whoever left between the line and the results has finished (the view analytics_races).
        foreach (var e in events.Where(e => e.Name == "lap"))
        {
            var p = Props(e);
            if (Num(p, "lap") is double lap && lap == Num(p, "laps") && Num(p, "players") == 1)
                if (ends.TryAdd(Raw(p, "race"), JsonSerializer.SerializeToElement(new { outcome = "finished", rank = Num(p, "rank"), time = Num(p, "at") }))) until[Raw(p, "race")] = e.At;
        }

        // Include the last known distance when there is no result (for example, the tab closed).
        var progress = new Dictionary<string, double>(); var drove = new Dictionary<string, (double At, bool All)>();
        foreach (var e in events.Where(e => e.Name is "away" or "race_progress"))
        {
            var p = Props(e);
            if ((Num(p, "percent") ?? Num(p, "progress") * 100) is double percent && percent is >= 0 and <= 100)
                progress[Raw(p, "race")] = percent;
            if (Num(p, "race_time") is double clock) drove[Raw(p, "race")] = (clock, e.Name == "away");
        }
        // what they came back from was not the end
        if (events.LastOrDefault(e => e.Name is "away" or "back") is { Name: "back" }) foreach (var race in drove.Keys.ToList()) drove[race] = (drove[race].At, false);
        foreach (var e in events.Where(e => e.Name == "lap"))
        {
            var p = Props(e); if (Num(p, "at") is double clock && clock > drove.GetValueOrDefault(Raw(p, "race")).At) drove[Raw(p, "race")] = (clock, false);
        }

        void Flush()
        {
            if (screens.Count > 0) lines.Add(new(screensAt, "Looked at " + List(screens.Distinct().ToList())));
            screens.Clear();
        }
        void Add(double at, string text, string kind = "", string? detail = null, string? track = null) { Flush(); lines.Add(new(at, text, kind, detail, track)); }

        for (int i = 0; i < events.Count; i++)
        {
            var e = events[i]; var p = Props(e); double at = Math.Max(0, (e.At - started).TotalSeconds);
            switch (e.Name)
            {
                case "page" when Str(p, "name") == "guide": Add(at, $"Opened the {Names.Track(Str(p, "track") ?? "")} guide"); break;
                case "page" when Str(p, "name") == "license": Add(at, $"Viewed the driver’s license for {Names.Racer(Str(p, "racer") ?? "")}"); break;
                case "page": Add(at, Str(p, "name") switch
                {
                    "pad" => "Joined a friend’s screen, with their phone as the controller", "directory" => "Opened the track directory",
                    "quiz" => "Opened the driver quiz", "support" => "Opened How to play", "bench" => "Opened KartBench",
                    "tvguide" => "Opened the TV guide", "download" => $"Opened the {GuideWords.Page(Str(p, "guide") ?? "")} download guide", _ => "Opened the front page",
                }); break;
                case "preview": Add(at, $"Played the {Names.Track(Str(p, "track") ?? "")} preview"); break;
                case "game_open": Add(at, "Opened the game", detail: Entrance.Name(Str(p, "route") ?? "")); break;
                case "press" when Str(p, "to") == "question": break;
                case "pad_join": Add(at, "A friend joined with their phone as a controller", "good"); break;
                case "link_open": Add(at, "Opened a friend’s link in the app"); break;
                case "challenge_result": Add(at, Flag(p, "beat") ? "Beat the friend’s result" : "Did not beat the friend’s result", Flag(p, "beat") ? "good" : ""); break;
                case "screenshot": Add(at, "Took a screenshot"); break;
                case "press" when Str(p, "entry") == "racer": Add(at, $"Picked {Names.Racer(Str(p, "racer") ?? "")} on the front page"); break;
                case "press" when Str(p, "entry") is "track" or "guide": Add(at, $"Picked {Names.Track(Str(p, "track") ?? "")} from the {(Str(p, "entry") == "guide" ? "guide" : "front page")}"); break;
                case "grid_menu": Add(at, "Used Main menu on the starting grid"); break;
                case "store_open":
                case "press" when Str(p, "store") != null: Add(at, "Followed a store link"); break;
                case "press": Add(at, Flag(p, "play") ? "Pressed Play" : $"Pressed a link to {Str(p, "to") ?? "another page"}"); break;
                case "boot": Add(at, Num(p, "ms") is double ms ? $"The game loaded in {(ms / 1000).ToString("0.0", CultureInfo.InvariantCulture)} seconds" : "The game loaded"); break;
                case "app_problem" when Str(p, "kind") == "reloaded":
                    Add(at, Reloaded(p), detail: PageAge(p));
                    break;
                case "screen":
                    if (Str(p, "name") is not { } screen || screen is "results" or "cupResults" or "pause") break;   // a race's own line says these
                    if (screens.Count == 0) screensAt = at;
                    screens.Add(ScreenName(screen));
                    break;
                case "race_start": Race(until.TryGetValue(Raw(p, "race"), out var over) ? Math.Max(at, (over - started).TotalSeconds) : at, p, ends.GetValueOrDefault(Raw(p, "race"))); break;
                case "cup_start": Add(at, $"Started the {Names.Cup(Str(p, "cup") ?? "")}", "", CupDetail(p)); break;
                case "cup_end": Add(at, $"Finished the {Names.Cup(Str(p, "cup") ?? "")}{(Num(p, "rank") is double cupRank ? " " + Ordinal((int)cupRank) : "")}", Num(p, "rank") is 1 ? "good" : ""); break;
                case "track_share": Add(at, Str(p, "how") switch { "shared" => "Shared a track", "copied" => "Copied a track link", _ => "Tapped Share on a track" }); break;
                case "share": Add(at, Str(p, "how") switch { "shared" => "Shared the result", "copied" => "Copied a link to the result", "saved" => "Saved the result’s picture", _ => "Tapped Share and did not send it" }, Str(p, "how") is "shared" or "copied" or "saved" ? "good" : ""); break;
                case "invite": Add(at, Str(p, "how") is "cancelled" or "menu" ? "Began sending a room link" : "Sent a link to their room", Str(p, "how") == "cancelled" ? "" : "good"); break;
                case "challenge_open": Add(at, "Opened someone’s shared result"); break;
                case "room_enter": Add(at, $"{(Str(p, "by") switch { "create" => "Opened", "find" => "Was matched into", _ => "Joined" })} a {(Flag(p, "public") ? "public" : "friends’")} room", "", Num(p, "members") is > 1 and var m ? $"{m:0} people in it" : null); break;
                case "online_lost": Add(at, "Lost the connection in a race", "bad"); break;
                case "online_back": Add(at, "Reconnected", "good", Num(p, "after") is >= 0 and var delay ? $"After {delay:0.###} s" : null); break;
                case "online_connect": if (p.TryGetProperty("ok", out var ok) && ok.ValueKind == JsonValueKind.False) Add(at, Flag(p, "racing") ? "Could not reconnect in a race" : "Could not connect", "bad"); break;
                case "install_open": Add(at, "Opened Get the App"); break;
                case "install_prompt" when Str(p, "outcome") == "accepted": Add(at, "Accepted the install prompt"); break;
                case "installed": Add(at, "Installed the game", "good"); break;
                case "quality_drop": Add(at, $"The picture stepped down to {Str(p, "to")}", "bad"); break;
                case "tv_found": Add(at, "A TV was connected", detail: TvWords.Screen(Num(p, "w"), Num(p, "h"), Num(p, "hz"), Str(p, "link")) is { Length: > 0 } screenOf ? screenOf : null); break;
                case "tv_on": Add(at, Flag(p, "again") ? "The game was still on the TV" : "The game moved to the TV", "good", Str(p, "by") switch { "player" => "Asked for by the player", "auto" => "By itself", _ => null }); break;
                case "tv_fail" when TvWords.Broke(Str(p, "why"), Num(p, "ms")): break;   // its tv_off has said so
                case "tv_fail": Add(at, "The game did not move to the TV", "bad", First(TvWords.Failure(Str(p, "why")))); break;
                case "tv_off": Add(at, $"The game left the TV{(Num(p, "seconds") is double there and >= 0 and < 1e9 ? $" after {Problems.Trail.Duration(there)}" : "")}", Str(p, "why") is "controller" or "closed" || Str(p, "why") == "lost" && Flag(p, "racing") ? "bad" : "", TvWords.Ending(Str(p, "why")) + (Str(p, "why") == "lost" && Flag(p, "racing") ? " in the middle of a race" : "")); break;
                case "tv_idle": Add(at, "Nothing was pressed for 45 seconds, on the TV", "", Str(p, "screen") is { } waiting ? "On " + ScreenName(waiting) : null); break;
                case "tv_drops": Add(at, "The TV was disconnected for the third time", "bad"); break;
                case "tv_choice": Add(at, "Chose in the TV’s panel", "", TvWords.Choice(Str(p, "to") ?? "")); break;
                case "guide_close": Add(at, $"Read the {(Str(p, "guide") == "together" ? "Play together" : "Play on TV")} guide{(Num(p, "seconds") is double read and >= 0 and < 1e9 ? $" for {Problems.Trail.Duration(read)}" : "")}", "", List([.. Texts(p, "tabs").Select(TvWords.Tab).Distinct(), TvWords.Did(Str(p, "did") ?? "")], " · ")); break;
                case "gamecenter_open": Add(at, Flag(p, "ok") ? "Opened Game Center" : "Game Center did not open", Flag(p, "ok") ? "" : "bad"); break;
                case "guide_choice": Add(at, $"Opened {GuideWords.Choice(Str(p, "page") ?? "", Str(p, "choice") ?? "")} in the {GuideOf(p)}", "", Str(p, "step") is { } step ? GuideWords.Step(step) : null); break;
                case "command_copy": Add(at, $"Copied a command from the {GuideOf(p)}", "", GuideWords.Choice(Str(p, "page") ?? "", Str(p, "choice") ?? "")); break;
                case "app_offer_open": Add(at, "Pressed an offer of the app", "", $"{GuideWords.Offered(Str(p, "kind"))}, {GuideWords.Offer(Str(p, "on") ?? "").ToLowerInvariant()}"); break;
                case "gl_lost": Add(at, "The device took the picture away", "bad", "Short of memory"); break;
                case "error": Add(at, "Something broke", "bad", $"{Str(p, "message")} ({Str(p, "where")})"); break;
                case "load_fail": Add(at, "A file did not load", "bad", Str(p, "src")); break;
                case "device": if (DeviceChange(p) is { } change) Add(at, change); break;
                case "back": if (Num(p, "after") is >= 60 and var gone) Add(at, $"Came back after {Minutes(gone)}"); break;
            }
        }
        Flush();
        return [.. lines.OrderBy(l => l.At)];

        void Race(double at, JsonElement start, JsonElement end)
        {
            string id = Str(start, "track") ?? "", track = Names.Track(id);
            bool trial = Str(start, "mode") == "timetrial", online = Flag(start, "online"), over = end.ValueKind == JsonValueKind.Object;
            bool humansOnly = Num(start, "field") <= Num(start, "humans");
            var facts = new List<string>();
            if (start.TryGetProperty("racers", out var rs) && rs.ValueKind == JsonValueKind.Array && rs.GetArrayLength() > 0 && rs[0].ValueKind == JsonValueKind.String) facts.Add("As " + Names.Racer(rs[0].GetString()!));
            if (Num(start, "cc") is double cc) facts.Add($"{cc:0} cc");
            if (online) facts.Add(Num(start, "humans") is > 1 and var people ? $"online with {people - 1:0} other{(people > 2 ? "s" : "")}" : "online");
            else if (trial) facts.Add("Time trial");
            else if (!humansOnly && Str(start, "level") is { } level) facts.Add(Desk.Dims.Skill(level) + " AI racers");
            if (!over)
            {
                if (drove.TryGetValue(Raw(start, "race"), out var d) && d.At >= .05) facts.Add($"Drove for {(d.All ? "" : "at least ")}{Desk.Say.Seconds(d.At)}");
                if (progress.TryGetValue(Raw(start, "race"), out var percent)) facts.Add($"Last seen at {percent:0}%");
                Add(at, LeftRace + track, "bad", List(facts, " · "), id);
                return;
            }
            if (Num(end, "time") is double time) facts.Add(Clock(time));
            if (Num(end, "rescues") is >= 1 and var falls) facts.Add(falls == 1 ? "1 fall" : $"{falls:0} falls");
            string outcome = Str(end, "outcome") ?? "";
            if (outcome != "finished" && Num(end, "race_time") is >= .05 and var driven) facts.Add($"Drove for {Desk.Say.Seconds(driven)}");
            if (outcome == "finished") Add(at, trial ? $"Finished a time trial on {track}" : $"Finished {(Num(end, "rank") is double rank ? Ordinal((int)rank) + " " : "")}on {track}", !trial && Num(end, "rank") is 1 ? "good" : "race", List(facts, " · "), id);
            else Add(at, $"{(outcome == "restart" ? "Started over" : "Gave up")} on {track}{(Num(end, "progress") is double way ? $", {way * 100:0}% of the way" : "")}", outcome == "restart" ? "race" : "bad", List(facts, " · "), id);
        }
    }

    /// <summary>The results, the menus, and the online screens, as they read in a sentence.</summary>
    public static string ScreenName(string name) => name switch
    {
        "title" => "the title screen", "main" => "the main menu", "players" => "the players screen", "racers" => "the racers", "setup" => "the race setup", "cups" => "the cups", "tracks" => "the tracks",
        "options" => "Options", "howto" => "How to Play", "items" => "the items guide", "records" => "Records", "online" => "online play", "onlineRoom" => "an online room",
        "onlineRacers" => "the online racer selection", "onlineTrack" => "the online track selection", "onlineRules" => "the room rules",
        "onlineBoard" => "the online leaderboard", "onlineJoin" => "the room code screen", "onlineName" => "the online name picker", "localName" => "the local name picker",
        "onlinePause" => "the online pause menu", "onlinePublic" => "the public lobby", "onlineResults" => "the online results", "pause" => "the pause menu",
        "results" => "the results", "cupResults" => "the cup’s results", "tv" => "the Play on TV guide", "together" => "the Play together guide", _ => string.Concat(name.SelectMany((c, i) => char.IsUpper(c) && i > 0 ? new[] { ' ', char.ToLowerInvariant(c) } : [c])),
    };

    /// <summary>An app loaded the game anew. An Android app starts itself again when the picture was lost and stayed away.</summary>
    internal static string Reloaded(JsonElement p) => Str(p, "reason") == "webgl" ? "The app started again to get its picture back" : "The app reloaded the game";

    // The visit summary names this explicitly. A step in the problem trail has the shell's original ms field.
    internal static string? PageAge(JsonElement p)
    {
        var age = Num(p, "page_age_ms") ?? Num(p, "ms");
        if (age is not (>= 0 and < 1e12)) return null;
        var elapsed = age < 1000 ? $"{age:0} ms" : Problems.Trail.Duration(age.Value / 1000);
        return $"Previous page open for {elapsed}, including time away";
    }

    static string? DeviceChange(JsonElement p) => Str(p, "network") switch
    {
        "cellular" => "Switched to mobile data", "wifi" => "Switched to Wi-Fi", "none" => "Went offline",
        _ => Flag(p, "lowPower") ? "Low Power Mode came on" : Str(p, "thermal") is "serious" or "critical" ? "The device got hot" : null,
    };

    static string GuideOf(JsonElement p) => Str(p, "page") is "tv" or null ? "TV guide" : GuideWords.Page(Str(p, "page")!) + " download guide";
    static string First(string text) => char.ToUpperInvariant(text[0]) + text[1..];
    static string? CupDetail(JsonElement p) => Num(p, "cc") is double cc ? $"{cc:0} cc" : null;
    public static string Clock(double seconds) => TimeSpan.FromSeconds(Math.Clamp(seconds, 0, 86399)).ToString(@"m\:ss\.ff", CultureInfo.InvariantCulture);
    static string Minutes(double seconds) => seconds < 90 ? "a minute" : $"{Math.Round(seconds / 60):0} minutes";
    static string Ordinal(int n) => n switch { 1 => "1st", 2 => "2nd", 3 => "3rd", _ => n + "th" };
    /// <summary>"a", "a and b", "a, b, and c"; or joined by <paramref name="with"/>.</summary>
    public static string List(IReadOnlyList<string> items, string? with = null) => with != null ? string.Join(with, items)
        : items.Count switch { 0 => "", 1 => items[0], 2 => $"{items[0]} and {items[1]}", _ => $"{string.Join(", ", items.Take(items.Count - 1))}, and {items[^1]}" };

    static JsonElement Props(AnalyticsEvent e) { using var doc = JsonDocument.Parse(e.Props); return doc.RootElement.Clone(); }
    static string Raw(JsonElement p, string name) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var v) ? v.GetRawText() : "";
    static string? Str(JsonElement p, string name) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    static IEnumerable<string> Texts(JsonElement p, string name) => p.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Array ? v.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!) : [];
    static double? Num(JsonElement p, string name) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) ? d : null;
    static bool Flag(JsonElement p, string name) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;
}
