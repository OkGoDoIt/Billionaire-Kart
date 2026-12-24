using System.Globalization;
using System.Text.Json;
using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Problems;

/// <summary>One step of what the game was doing (src/core/flight.js), in words, and how many seconds before the end it began.</summary>
public sealed record TrailStep(double Before, string Text, string? More);

/// <summary>A report's details told for a person.</summary>
public static class Trail
{
    public static List<TrailStep> Read(string props)
    {
        var told = new List<TrailStep>();
        using var doc = JsonDocument.Parse(props);
        if (!doc.RootElement.TryGetProperty("steps", out var steps) || steps.ValueKind != JsonValueKind.Array) return told;
        foreach (var s in steps.EnumerateArray())
        {
            if (s.ValueKind != JsonValueKind.Array || s.GetArrayLength() < 2 || s[0].ValueKind != JsonValueKind.Number || s[1].ValueKind != JsonValueKind.String) continue;
            var (text, more) = Say(s[1].GetString()!, s.GetArrayLength() > 2 && s[2].ValueKind == JsonValueKind.Object ? s[2] : null);
            told.Add(new(-s[0].GetDouble(), text, more));
        }
        return told;
    }

    /// <summary>The app's own steps on the way to a TV (docs/problems.md), oldest first.</summary>
    public static List<TrailStep> Tv(string props)
    {
        using var doc = JsonDocument.Parse(props);
        if (!doc.RootElement.TryGetProperty("tv_steps", out var steps) || steps.ValueKind != JsonValueKind.Array) return [];
        return steps.EnumerateArray().Where(s => s.ValueKind == JsonValueKind.Array && s.GetArrayLength() == 2 && s[0].ValueKind == JsonValueKind.Number && s[1].ValueKind == JsonValueKind.String)
            .Select(s => new TrailStep(s[0].GetDouble() / 1000, TvWords.Step(s[1].GetString()!), null)).ToList();
    }

    /// <summary>The TV the game was on when it happened, as far as it is known. Null when it was on none.</summary>
    public static string? OnTv(string props)
    {
        using var doc = JsonDocument.Parse(props);
        if (!doc.RootElement.TryGetProperty("tv", out var tv) || tv.ValueKind is not (JsonValueKind.Object or JsonValueKind.True)) return null;
        return tv.ValueKind == JsonValueKind.Object ? Screen(tv) : "Size not reported";
    }
    static string Screen(JsonElement o)
    {
        double? N(string k) => o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;
        string? link = o.TryGetProperty("link", out var l) && l.ValueKind == JsonValueKind.String ? l.GetString() : null;
        return string.Join(" · ", new[] { TvWords.Screen(N("w"), N("h"), N("hz"), link), link == null ? "connection not reported" : null }.Where(x => !string.IsNullOrEmpty(x)));
    }

    // A loss is on its own report and may appear as an earlier step in a later report.
    static string? SocketClose(JsonElement? props)
    {
        if (props is not { ValueKind: JsonValueKind.Object } p) return null;
        if (p.TryGetProperty("timeout", out var timed) && timed.ValueKind == JsonValueKind.True) return "client timeout";
        string? code = p.TryGetProperty("code_no", out var c) && c.ValueKind == JsonValueKind.Number ? "code " + c.GetRawText() : null;
        string? status = p.TryGetProperty("clean", out var clean) ? clean.ValueKind switch
        {
            JsonValueKind.True => "clean close",
            JsonValueKind.False => "unclean close",
            _ => null,
        } : null;
        return status == null ? code : code == null ? status : $"{code}, {status}";
    }

    static (string, string?) Say(string name, JsonElement? p)
    {
        string? T(string k) => p is { } o && o.TryGetProperty(k, out var v) ? v.ValueKind == JsonValueKind.String ? v.GetString() : v.ValueKind is JsonValueKind.Number ? v.GetRawText() : null : null;
        bool B(string k) => p is { } o && o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;
        string track = T("track") is { } id ? Names.Track(id) : "";
        string? Some(params string?[] parts) => string.Join(", ", parts.Where(x => !string.IsNullOrEmpty(x))) is { Length: > 0 } all ? all : null;
        return name switch
        {
            "screen" => ("Opened " + Story.ScreenName(T("name") ?? "a menu"), null),
            "qr" => ("Showed the room’s QR code", null),
            "restart" => ("Opened the game after an unexpected stop", null),
            "freeze" => ("Detected a stall", Some(track, T("ms") is { } delay ? $"{delay} ms delay" : null)),
            "boot" => ("The title was up", T("ms") is { } ms ? $"{ms} ms after the page began" : null),
            "app_problem" when p is { } page && T("kind") == "reloaded" => ("The app reloaded the game", Story.PageAge(page)),
            "app_problem" when T("kind") is "start_failed" or "stopped" => ("The game did not start", T("ms") is { } elapsed ? $"Startup attempt lasted {elapsed} ms" : null),
            "app_problem" when T("kind") == "app_hang" => ("The app stood still", T("ms") is { } hang ? $"{hang} ms" : null),
            "race" => (B("online") ? "Started loading an online race" : "Started loading a race", Some(track, T("cc") is { } cc ? cc + "cc" : null, T("humans") switch { "1" => "1 person", { } h => h + " people", _ => null })),
            "build" => ((B("tv") ? "Building the race behind the title: " : "Building the race: ") + (T("at") switch { "track" => "the track", "scenery" => "the scenery", "karts" => "the pickups and karts", "shaders" => "drawing everything once", var x => x }), Some(track)),
            "built" => (B("tv") ? "The race behind the title was ready" : "The race was built", Some(track)),
            "race_start" => ("The race was set up", Some(track, T("racers"), T("quality"), B("tv") ? "on a TV" : null)),
            "racing" => ("Racing", Some(track)),
            "lap" => ($"Lap {T("lap")} done", null),
            "race_end" => ($"The race ended: {T("outcome")}", Some(track)),
            "away" => ("The game left the screen", null),
            "back" => ("Back on the screen", T("after") is { } s ? $"after {s} s" : null),
            "room_enter" => ("Went into a room", null),
            "online_connect" => (B("ok") ? "Connected to the server" : "Could not reach the server", null),
            "online_lost" => ("The connection broke", SocketClose(p)),
            "online_back" => ("Connected again", T("after") is { } a ? $"after {a} s" : null),
            "quality_drop" => ($"The picture went from {T("from")} to {T("to")}", null),
            "device" => ("The device changed", Some(T("network"), T("thermal") is { } t ? "heat " + t : null, B("lowPower") ? "Low Power Mode" : null)),
            "gl_lost" => ("The device took the picture away", null),
            "gl_back" => ("The picture came back", null),
            "tv_found" => ("A TV was connected", Some(p is { } found ? Screen(found) : null)),
            "tv_on" => ("The game moved to the TV", T("by") switch { "player" => "asked for by the player", "auto" => "by itself", _ => null }),
            "tv_fail" => ("The game did not move to the TV", T("why") is { } reason ? TvWords.Failure(reason) : null),
            "tv_off" => ("The game left the TV", T("why") is { } ending ? TvWords.Ending(ending) : null),
            "tv_idle" => ("Nothing was pressed for 45 seconds, on the TV", null),
            "tv_drops" => ("The TV was disconnected for the third time", null),
            "tv_choice" => ("Chose in the TV’s panel", T("to") is { } to ? TvWords.Choice(to) : null),
            "guide_close" => (T("guide") == "together" ? "Closed the Play together guide" : T("guide") == "tv" ? "Closed the Play on TV guide" : "Closed a guide", null),
            "gamecenter_open" => ("Asked for Game Center", null),
            "app_offer" => ("Was offered the app", null),
            "app_offer_open" => ("Pressed the offer of the app", null),
            _ => (name.Replace('_', ' '), p?.GetRawText()),
        };
    }

    /// <summary>"45 s", "12 min", "1 h 5 min", and from two days up "3 days".</summary>
    internal static string Duration(double seconds)
    {
        var t = TimeSpan.FromSeconds(Math.Max(0, Math.Round(seconds)));
        return t < TimeSpan.FromMinutes(1) ? $"{t.Seconds} s" : t < TimeSpan.FromHours(1) ? $"{(int)Math.Round(t.TotalMinutes)} min" : t.TotalDays >= 2 ? $"{Math.Round(t.TotalDays):0} days" : $"{(int)t.TotalHours} h {t.Minutes} min";
    }

    // A crash forwarded by the next game nests the native record. A standalone report and a live stall do not.
    static JsonElement Device(JsonElement p) =>
        p.TryGetProperty("app", out var app) && app.ValueKind == JsonValueKind.Object ? app : p;

    /// <summary>The last readings of a phone's game, one a second: how fast it drew, and which timers ran late.</summary>
    public static List<TrailStep> Frames(string props)
    {
        using var doc = JsonDocument.Parse(props);
        var rows = new List<TrailStep>();
        if (!Device(doc.RootElement).TryGetProperty("samples", out var samples) || samples.ValueKind != JsonValueKind.Array) return rows;
        foreach (var s in samples.EnumerateArray().TakeLast(6))
        {
            if (s.ValueKind != JsonValueKind.Object) continue;
            int? N(string key) => s.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out int n) ? n : null;
            string? Text(string key) => s.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            if (N("span") is not > 0 || N("ago") is not int age) continue;
            var fields = new List<string>();
            if (Text("scene") is string scene) fields.Add(scene);
            if (N("frames") is int frames) fields.Add($"{frames * 1000d / N("span"):0} fps");
            if (N("gap") is int gap) fields.Add($"{gap} ms frame gap");
            if (N("main_ms") is int late) fields.Add($"{late} ms main timer delay");
            var detail = new List<string>();
            foreach (var (key, label) in new[] { ("work", "frame work"), ("draw", "drawing"), ("menu", "opening a menu"), ("build_ms", "building a scene"), ("idle", "since last frame") })
                if (N(key) is > 0 and var ms && (key != "idle" || ms > 100)) detail.Add($"{ms} ms {label}");
            if (Text("thermal") is string heat) detail.Add($"heat {heat}");
            if (s.TryGetProperty("lowPower", out var power) && power.ValueKind == JsonValueKind.True) detail.Add("Low Power Mode");
            if (N("left_mb") is int left) detail.Add($"{left} MB left for the app");
            rows.Add(new(age / 1000d, string.Join(" · ", fields), string.Join(", ", detail)));
        }
        return rows;
    }

    /// <summary>What else a report knows: how sure it is, how the app says it ended, and the memory.</summary>
    public static List<(string Label, string Value)> Facts(ReportRow r)
    {
        var f = new List<(string, string)>();
        using var doc = JsonDocument.Parse(r.Props);
        var p = doc.RootElement;
        string? T(JsonElement o, string k) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(k, out var v) ? v.ValueKind switch { JsonValueKind.String => v.GetString(), JsonValueKind.Number => v.GetDouble().ToString("0.#", CultureInfo.InvariantCulture), JsonValueKind.True => "yes", _ => null } : null;
        if (r.Sure != null) f.Add(("How sure", r.Sure switch
        {
            "certain" => "Certain: the app saw it end",
            "likely" => "Likely: it ended while it was in use, without a word",
            _ => "Possible: a crash, a browser that was forced to quit, or an empty battery",
        }));
        if (OnTv(r.Props) is { } tv) f.Add(("On a TV", tv));
        if (T(p, "why") is { } why)
        {
            f.Add(("The TV", Screen(p)));
            f.Add(("Started by", T(p, "by") switch { "player" => "The player", "auto" => "The app, by itself", _ => TvWords.Unknown }));
            if (T(p, "nth") is { } nth) f.Add(("Try", $"Number {nth} in this visit"));
        }
        if (T(p, "times") is { } times)
        {
            if (T(p, "link") != null) f.Add(("The TV", Screen(p)));
            f.Add(("Lost", $"{times} times" + (double.TryParse(T(p, "seconds"), CultureInfo.InvariantCulture, out var within) && within is >= 0 and < 1e9 ? $" in {Duration(within)}" : "")));
        }
        var app = Device(p);
        if (p.TryGetProperty("app", out _) || T(app, "by") == "web_process")
            f.Add(("The app says", string.Join(", ", new[] { T(app, "by") switch { "web_process" => "the page’s process ended", "render_process" => "the page’s process ended", "app" => "the whole app ended", var x => x }, T(app, "reason"), T(app, "code") is { } c ? "code " + c : null,
                T(app, "left_mb") is { } mb ? mb + " MB left for the app" : null, T(app, "warned") is { } w ? $"memory warning {w} s before" : null, T(app, "thermal") is { } heat && heat != "nominal" ? "heat " + heat : null }.Where(x => !string.IsNullOrEmpty(x)))));
        string? When(string key) => long.TryParse(T(app, key), out var stamp) && stamp is >= 0 and <= 253402300799999
            ? DateTimeOffset.FromUnixTimeMilliseconds(stamp).ToString("yyyy-MM-dd HH:mm:ss.fff 'UTC'", CultureInfo.InvariantCulture) : null;
        if (T(app, "screen") is string screen) f.Add(("Screen", screen));
        if (T(app, "phase") is string phase) f.Add(("Page state", phase));
        if (When("device_ms") is string time) f.Add(("Device clock", time));
        if (T(app, "app_build") is string build) f.Add(("App build", build));
        if (T(app, "kind") is "app_hang" or "app_crash")
        {
            if (When("since") is string start) f.Add(("Apple report window", When("until") is string end ? $"{start} to {end}" : $"From {start}"));
            if (T(app, "app_image") is string image) f.Add(("App image UUID", image));
            if (app.TryGetProperty("attributed", out var thread) && thread.ValueKind is JsonValueKind.True or JsonValueKind.False)
                f.Add(("Stack source", thread.GetBoolean() ? "Thread identified by Apple" : "First stack. Apple did not identify a thread."));
            if (T(app, "stack_count") is string count && T(app, "branch_points") is string branches)
                f.Add(("Call tree", $"{count} stacks · {branches} forks on the selected path"));
        }
        if (T(app, "signal") != null && T(app, "warned") is string warning) f.Add(("Memory warning", $"{warning} s before"));
        if (T(app, "signal") is string signal) f.Add(("Observed", signal switch
        {
            "main" => "The app’s main thread ran its timer late.",
            "page" => "The app waited longer than usual for a page update.",
            "frames" => "The page responded, but frames stopped.",
            _ => "The page stopped sending updates.",
        }));
        if (T(app, "sample_age") is string age && T(app, "main_ms") is string delay)
            f.Add(("Last check", $"Page update {age} ms before · main timer {delay} ms late"));
        if (app.TryGetProperty("samples", out var history) && history.ValueKind == JsonValueKind.Array && history.GetArrayLength() > 0)
        {
            var last = history[history.GetArrayLength() - 1];
            var draw = new List<string>();
            if (T(last, "quality") is string quality) draw.Add(quality);
            if (T(last, "width") is string width && T(last, "height") is string height) draw.Add($"{width} × {height}");
            if (int.TryParse(T(last, "calls"), out var calls)) draw.Add($"{calls:N0} calls");
            if (int.TryParse(T(last, "triangles"), out var triangles)) draw.Add($"{triangles:N0} triangles");
            if (draw.Count > 0) f.Add(("Last draw", string.Join(" · ", draw)));
            var resources = new List<string>();
            foreach (string key in new[] { "textures", "geometries", "shaders" })
                if (T(last, key) is string n) resources.Add(T(history[0], key) is string first && first != n ? $"{first} → {n} {key}" : $"{n} {key}");
            if (resources.Count > 0) f.Add(("Graphics over time", string.Join(" · ", resources)));
        }
        if (double.TryParse(T(p, "lived"), CultureInfo.InvariantCulture, out var lived) && lived is >= 0 and < 1e9) f.Add(("The page had been open", Duration(lived)));
        if (double.TryParse(T(p, "gap"), CultureInfo.InvariantCulture, out var gap) && gap is >= 0 and < 1e9) f.Add(("Opened again after", Duration(gap)));
        string? Memory(string key) => p.TryGetProperty(key, out var m) && m.ValueKind == JsonValueKind.Object
            ? string.Join(", ", m.EnumerateObject().Where(x => x.Value.ValueKind == JsonValueKind.Number).Select(x => x.Name == "heap" ? $"{x.Value.GetRawText()} MB of script memory" : $"{x.Value.GetRawText()} {x.Name}")) : null;
        if (Memory("mem") is { Length: > 0 } at) f.Add(("Held at the last step", at));
        if (Memory("most") is { Length: > 0 } most && most != Memory("mem")) f.Add(("At most before that", most));
        if (SocketClose(p) is { } close) f.Add(("WebSocket", close));
        if (double.TryParse(r.ReconnectedAfter, CultureInfo.InvariantCulture, out var seconds) && seconds is >= 0 and < 1e9)
            f.Add(("Connected again", seconds == 0 ? "Under a second" : seconds.ToString("0.###", CultureInfo.InvariantCulture) + " s later"));
        if (T(p, "why") is { } reason && double.TryParse(T(p, "ms"), CultureInfo.InvariantCulture, out var took) && took is >= 0 and < 1e12)
            f.Add((TvWords.Broke(reason, took) ? "It failed after" : "The try took", took < 90_000 ? (took / 1000).ToString("0.0", CultureInfo.InvariantCulture) + " s" : Duration(took / 1000)));
        else if (T(p, "ms") is { } ms) f.Add((T(p, "kind") switch
        {
            "start_failed" or "stopped" => "Startup attempt lasted",
            "reloaded" => "Previous page age",
            _ => T(p, "signal") switch
            {
                "silent" => "Silent for at least",
                "main" => "Main timer late by",
                "page" => "Page update late by",
                "frames" => "Frame gap",
                _ => "Stood still for",
            },
        }, ms + " ms"));
        if (T(p, "again") is { } again) f.Add(("Pressed Reload", again + (again == "1" ? " time" : " times")));
        if (r.CameBack) f.Add(("The picture", "Came back"));
        return f;
    }
}
