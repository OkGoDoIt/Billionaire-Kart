using System.Globalization;
using System.Text.Json;
using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Problems;

/// <summary>One step of what the game was doing (src/core/flight.js), in words, and how many seconds before the end it began.</summary>
public sealed record TrailStep(double Before, string Text, string? More, bool Last = false);

/// <summary>A report's details told for a person, on the admin's page and by the command.</summary>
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
        if (told.Count > 0) told[^1] = told[^1] with { Last = true };
        return told;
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
            "boot" => ("The title was up", T("ms") is { } ms ? $"{ms} ms after the page began" : null),
            "app_problem" when p is { } page && T("kind") == "reloaded" => ("The app reloaded the game", Story.PageAge(page)),
            "app_problem" when T("kind") is "start_failed" or "stopped" => ("The game did not start", T("ms") is { } elapsed ? $"Startup attempt lasted {elapsed} ms" : null),
            "app_problem" when T("kind") == "app_hang" => ("The app stood still", T("ms") is { } hang ? $"{hang} ms" : null),
            "race" => (B("online") ? "Started loading an online race" : "Started loading a race", Some(track, T("cc") is { } cc ? cc + "cc" : null, T("humans") switch { "1" => "1 person", { } h => h + " people", _ => null })),
            "build" => ((B("tv") ? "Building the race behind the title: " : "Building the race: ") + (T("at") switch { "track" => "the track", "scenery" => "the scenery", "karts" => "the pickups and karts", "shaders" => "drawing everything once", var x => x }), Some(track)),
            "built" => (B("tv") ? "The race behind the title was ready" : "The race was built", Some(track)),
            "race_start" => ("The race was set up", Some(track, T("racers"), T("quality"))),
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
            _ => (name.Replace('_', ' '), p?.GetRawText()),
        };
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
        if (p.TryGetProperty("app", out var app) && app.ValueKind == JsonValueKind.Object)
            f.Add(("The app says", string.Join(", ", new[] { T(app, "by") switch { "web_process" => "the page’s process ended", "render_process" => "the page’s process ended", "app" => "the whole app ended", var x => x }, T(app, "reason"), T(app, "code") is { } c ? "code " + c : null,
                T(app, "left_mb") is { } mb ? mb + " MB of memory left" : null, T(app, "warned") is { } w ? $"memory warning {w} s before" : null, T(app, "thermal") is { } heat && heat != "nominal" ? "heat " + heat : null }.Where(x => !string.IsNullOrEmpty(x)))));
        if (double.TryParse(T(p, "lived"), CultureInfo.InvariantCulture, out var lived) && lived is >= 0 and < 1e9) f.Add(("The page had been open", Pages.Admin.Fmt.Duration(lived)));
        if (double.TryParse(T(p, "gap"), CultureInfo.InvariantCulture, out var gap) && gap is >= 0 and < 1e9) f.Add(("Opened again after", Pages.Admin.Fmt.Duration(gap)));
        string? Memory(string key) => p.TryGetProperty(key, out var m) && m.ValueKind == JsonValueKind.Object
            ? string.Join(", ", m.EnumerateObject().Where(x => x.Value.ValueKind == JsonValueKind.Number).Select(x => x.Name == "heap" ? $"{x.Value.GetRawText()} MB of script memory" : $"{x.Value.GetRawText()} {x.Name}")) : null;
        if (Memory("mem") is { Length: > 0 } at) f.Add(("Held at the last step", at));
        if (Memory("most") is { Length: > 0 } most && most != Memory("mem")) f.Add(("At most before that", most));
        if (SocketClose(p) is { } close) f.Add(("WebSocket", close));
        if (double.TryParse(r.ReconnectedAfter, CultureInfo.InvariantCulture, out var seconds) && seconds is >= 0 and < 1e9)
            f.Add(("Connected again", seconds == 0 ? "Under a second" : seconds.ToString("0.###", CultureInfo.InvariantCulture) + " s later"));
        if (T(p, "ms") is { } ms) f.Add((T(p, "kind") switch
        {
            "start_failed" or "stopped" => "Startup attempt lasted",
            "reloaded" => "Previous page age",
            _ => "Stood still for",
        }, ms + " ms"));
        if (T(p, "again") is { } again) f.Add(("Pressed Reload", again + (again == "1" ? " time" : " times")));
        if (r.CameBack) f.Add(("The picture", "Came back"));
        return f;
    }
}
