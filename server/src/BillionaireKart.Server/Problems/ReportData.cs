using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Problems;

/// <summary>Rebuild a report from typed facts. Earlier clients could send complete error text or links.
/// No exception value, unknown key, object, or nested list passes through unchanged.</summary>
public static partial class ReportData
{
    [GeneratedRegex(@"^(?:(?:src|vendor|assets|styles)/(?:[a-z0-9_-]+/)*[a-z0-9_.-]+\.[a-z0-9]+|[a-z0-9_-]+\.(?:js|html)|play)(?::\d+){0,2}\z")]
    private static partial Regex GamePath();
    [GeneratedRegex(@"^bkapp://game/(?:(?:src|vendor)/(?:[a-z0-9_-]+/)*[a-z0-9_.-]+\.js|sw\.js|index\.html|play):\d+:\d+\z")]
    private static partial Regex Script();
    [GeneratedRegex(@"^(?:app/[a-z0-9_-]+\.js:\d+:\d+|#\d+ pc [a-fA-F0-9]+ lib[\w.-]+\.so|(?:Billionaire Kart|[\w.-]+) \+\d+|(?:at )?(?:com\.okgodoit|java|android|kotlin)\.[\w.$<>]+(?::-?\d+|\((?:Native [Mm]ethod|Unknown Source|[\w$-]+\.(?:java|kt):\d+)\)))\z")]
    private static partial Regex NativeLine();
    [GeneratedRegex(@"^(?:Uncaught (?:\(in promise\) )?)?((?:Type|Range|Reference|Syntax|URI|Eval|Aggregate|Network|Security|QuotaExceeded|OutOfMemory|StackOverflow|Assertion)?Error|DOMException|(?:IllegalState|IllegalArgument|NullPointer|IndexOutOfBounds|UnsupportedOperation|Runtime|Security|ClassCast|IO|Timeout|Arithmetic)?Exception)\b")]
    private static partial Regex ErrorClass();
    [GeneratedRegex(@"^(?:(?:EXC_(?:BAD_ACCESS|BAD_INSTRUCTION|ARITHMETIC|SOFTWARE|BREAKPOINT|CRASH|RESOURCE|GUARD)|exception \d+)(?: |$))?(?:SIG(?:ILL|TRAP|ABRT|FPE|KILL|BUS|SEGV)|signal \d+)?\z")]
    private static partial Regex AppleFault();
    [GeneratedRegex(@"^(?:session \d{3}|load failed -?\d+|no app\.(?:boot|ready) in \d+ s|(?:GPU|Utility|Zygote|Sandbox helper|Pepper Plugin|Pepper Plugin Broker) (?:abnormal-exit|killed|crashed|oom|launch-failed|integrity-failure|memory-eviction))\z")]
    private static partial Regex FailureCode();
    [GeneratedRegex(@"^(?:\d+(?:\.\d+){0,3}|(?:iOS|macOS|iPadOS) \d+(?:\.\d+){0,3})\z")]
    private static partial Regex Version();
    [GeneratedRegex(@"^(?:[a-z0-9]{14,22}|exits-\d{13}|app_(?:crash|hang)-\d{13}-\d{1,5})\z")]
    private static partial Regex OldId();

    public static string? Id(string? value)
    {
        if (value == null || Guid.TryParseExact(value, "D", out _)) return value;
        // The boot page and MetricKit used non-UUID strings. Only equality matters for a retry.
        return OldId().IsMatch(value) ? Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value))) : null;
    }

    static string? Message(string name, string? text)
    {
        if (text is not { Length: > 0 }) return null;
        if (ErrorClass().Match(text) is { Success: true } m) return m.Groups[1].Value;
        if (name == "error") return "Error";
        if (text is "over the memory limit" or "crash" or "native crash" or "not responding" or "could not start" or "memory" or "used too much"
            or "no app.boot in 10 s" or "Module failed" or "Game failed to start" or "Main frame failed" or "Child process ended"
            or "renderer gone" or "the page kept ending" or "the page keeps crashing" || FailureCode().IsMatch(text) || AppleFault().IsMatch(text)) return text;
        if (text.StartsWith("app.bootFailed module", StringComparison.Ordinal)) return "Module failed";
        // A driver can include the entire shader source. Keep its stage and line numbers.
        if (name == "shader_fail") return Regex.Match(text, @"(?:ERROR|WARNING): *\d+:\d+").Value;
        return null;
    }

    static readonly HashSet<string> Screens = Words("front pad title main players localName racers setup cups tracks options howto items records pause results cupResults race online onlineRoom onlineRacers onlineTrack onlineRules onlineBoard onlineJoin onlineName onlinePause onlinePublic onlineResults install credits challenge tv together pair phoneOptions");
    static readonly HashSet<string> Steps = Words("app_problem away back boot boot_fail build built challenge_open challenge_result crash cup_end cup_start device error freeze gl_back gl_gone gl_lost install_open install_prompt installed invite lap link_open load_fail online_back online_connect online_lost online_refused online_update pad_join page page_ended press qr quality_drop race race_end race_late race_start racing restart room_enter screen screenshot shader_fail share vanished tv_found tv_on tv_fail tv_off tv_idle tv_drops tv_choice guide_close gamecenter_open app_offer app_offer_open");
    static readonly HashSet<string> Counts = Words("geometries textures shaders heap normal memory access abnormal instruction watchdog pressure cpu");
    static HashSet<string> Words(string words) => new(words.Split(' '), StringComparer.Ordinal);
    static bool Quality(string s) => s is "low" or "medium" or "high" or "ultra" or "auto";

    static readonly HashSet<string> SampleNumbers = Words("ago span frames gap idle work draw menu build_ms main_ms calls triangles textures geometries shaders width height left_mb");

    static void FrameHistory(JsonElement source, Dictionary<string, object> report)
    {
        foreach (string key in new[] { "main_ms", "sample_age", "device_ms" })
            if (source.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt64(out var n)
                && n >= 0 && n <= (key == "device_ms" ? 253402300799999 : 100_000_000)) report[key] = n;
        if (source.TryGetProperty("signal", out var signal) && signal.ValueKind == JsonValueKind.String &&
            signal.GetString() is "page" or "silent" or "frames" or "main") report["signal"] = signal.GetString()!;
        if (!source.TryGetProperty("samples", out var samples) || samples.ValueKind != JsonValueKind.Array) return;
        var rows = new List<Dictionary<string, object>>();
        foreach (var s in samples.EnumerateArray().TakeLast(6))
        {
            if (s.ValueKind != JsonValueKind.Object) continue;
            var row = new Dictionary<string, object>();
            foreach (var f in s.EnumerateObject())
            {
                if (SampleNumbers.Contains(f.Name) && f.Value.ValueKind == JsonValueKind.Number &&
                    f.Value.TryGetInt32(out var count) && count is >= 0 and <= 100_000_000) row[f.Name] = count;
                if (f.Name == "lowPower" && f.Value.ValueKind is JsonValueKind.True or JsonValueKind.False) row[f.Name] = f.Value.GetBoolean();
                if (f.Value.ValueKind != JsonValueKind.String || f.Value.GetString() is not string text) continue;
                if (f.Name switch {
                    "thermal" => text is "nominal" or "fair" or "serious" or "critical",
                    "scene" => text is "lost" or "restoring" or "loading" or "demo" or "race" or "showroom" or "menu",
                    "quality" => Quality(text),
                    _ => false
                }) row[f.Name] = text;
            }
            if (row.ContainsKey("ago") && row.ContainsKey("span")) rows.Add(row);
        }
        if (rows.Count > 0) report["samples"] = rows;
    }

    // Both a step and a shell observation contain a subset of the same facts as the report.
    static Dictionary<string, object> Facts(JsonElement input)
    {
        var result = new Dictionary<string, object>();
        foreach (var field in input.EnumerateObject())
        {
            var k = field.Name;
            if (field.Value.ValueKind == JsonValueKind.Number && field.Value.TryGetDouble(out double n) && double.IsFinite(n))
            {
                if (k is "ms" or "cc" or "lap" or "field" or "players" or "humans" or "after" or "back" or "again" or "lived" or "silent" or "gap"
                    or "code" or "left_mb" or "warned" or "app_mb" or "since" or "peak_mb" or "step" or "cut" or "stack_count" or "branch_points") result[k] = n;
                if (k is "w" or "h" or "hz" or "nth" or "times" or "seconds" && n is >= 0 and <= 100_000) result[k] = n;
                if (k == "code_no" && field.Value.TryGetInt32(out var code) && code is >= 1000 and < 5000) result[k] = code;
                continue;
            }
            if (field.Value.ValueKind is JsonValueKind.True or JsonValueKind.False)
            {
                if (k is "online" or "racing" or "tv" or "ok" or "in_room" or "lowPower" or "kept" or "away" or "low" or "attributed" or "main_thread" or "per_thread" or "clean" or "timeout") result[k] = field.Value.GetBoolean();
                continue;
            }
            if (field.Value.ValueKind != JsonValueKind.String || field.Value.GetString() is not { Length: > 0 and <= 120 } s) continue;
            bool valid = k switch
            {
                "track" => Names.IsTrack(s),
                "racers" => s.Split(',') is { Length: <= 4 } racers && racers.All(Names.IsRacer),
                "screen" or "name" => Screens.Contains(s),
                "from" => Screens.Contains(s) || Quality(s),
                "quality" => Quality(s),
                "to" => Quality(s) || TvWords.Choices.Contains(s),
                "doing" => s is "starting" or "title" or "menu" or "online" or "building" or "grid" or "racing" or "results",
                "at" or "step" => s is "track" or "scenery" or "karts" or "shaders",
                "phase" when s is "booting" or "stopped" => true,
                "state" or "was" or "phase" => s is "lobby" or "race" or "results" or "ready" or "connecting" or "connected" or "track" or "idle" or "loading",
                "by" => s is "app" or "web_process" or "render_process" or "page" or "tab" or "auto" or "player",
                "why" => TvWords.Reasons.Contains(s),
                "link" => TvWords.Links.Contains(s),
                "guide" => s is "tv" or "together",
                "sure" => s is "certain" or "likely" or "possible",
                "mode" => s is "timetrial" or "race" or "cup" or "vs" or "gp",
                "outcome" => s is "finished" or "restart" or "quit",
                "network" => s is "none" or "cellular" or "wifi" or "ethernet" or "other",
                "thermal" => s is "nominal" or "fair" or "serious" or "critical" or "moderate" or "severe",
                "kind" => s is "app_crash" or "app_hang" or "start_failed" or "stopped" or "part_gone" or "reloaded" or "exits",
                "reason" => s is "script" or "module" or "silence" or "webgl" or "abnormal-exit" or "killed" or "crashed" or "oom" or "launch-failed" or "integrity-failure" or "memory-eviction" or "taken by the system" or "normal" or "crash" or "native crash" or "not responding" or "could not start" or "memory" or "used too much" || Regex.IsMatch(s, @"^signal \d+\z"),
                "tag" => s is "loader" or "sound" or "img" or "audio" or "script" or "link" or "video" or "source",
                "on" => s is "site" or "start" or "worker" or "pad",
                "copy" => s is "shipped" or "downloaded" or "kept",
                "app_version" or "app_build" or "app_system" => Version().IsMatch(s),
                "build" or "ran" => s.Length is >= 7 and <= 64 && s.All(char.IsAsciiHexDigitLower),
                _ => false,
            };
            if (valid) result[k] = s;
        }
        return result;
    }

    static IEnumerable<object[]> Trail(JsonElement steps)
    {
        if (steps.ValueKind != JsonValueKind.Array) yield break;
        foreach (var row in steps.EnumerateArray().TakeLast(24))
        {
            if (row.ValueKind != JsonValueKind.Array || row.GetArrayLength() < 2 || row[0].ValueKind != JsonValueKind.Number
                || !row[0].TryGetDouble(out double time) || !double.IsFinite(time) || row[1].ValueKind != JsonValueKind.String
                || row[1].GetString() is not { } kind || !Steps.Contains(kind)) continue;
            yield return row.GetArrayLength() > 2 && row[2].ValueKind == JsonValueKind.Object ? [time, kind, Facts(row[2])] : [time, kind];
        }
    }

    // An app's own steps on the way to a TV, [milliseconds before, code]. The trail above has seconds and other words.
    static List<object[]> TvSteps(JsonElement steps)
    {
        if (steps.ValueKind != JsonValueKind.Array) return [];
        var rows = steps.EnumerateArray().Where(row => row.ValueKind == JsonValueKind.Array && row.GetArrayLength() >= 2
            && row[0].ValueKind == JsonValueKind.Number && row[0].TryGetDouble(out double ms) && Math.Abs(ms) <= 100_000_000 && row[1].ValueKind == JsonValueKind.String).ToList();
        return rows.All(row => TvWords.Steps.Contains(row[1].GetString()!)) ? rows.TakeLast(20).Select(row => new object[] { Math.Abs(row[0].GetDouble()), row[1].GetString()! }).ToList() : [];
    }

    // The TV the game was on at the time: how big and how connected. A name an app might add is dropped.
    static Dictionary<string, object> OnTv(JsonElement tv) => Facts(tv).Where(f => f.Key is "w" or "h" or "hz" or "link").ToDictionary();

    public static string Clean(string name, string raw)
    {
        using var doc = JsonDocument.Parse(raw);
        var p = doc.RootElement;
        if (p.ValueKind != JsonValueKind.Object) return "{}";
        string? Text(string key) => p.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
        var report = Facts(p);
        if (Id(Text("uid")) is { } id) report["uid"] = id;
        if (name == "app_problem" && Text("kind") is "app_hang" or "app_crash")
        {
            if (Guid.TryParseExact(Text("app_image"), "D", out var image)) report["app_image"] = image;
            if (p.TryGetProperty("until", out var end) && end.ValueKind == JsonValueKind.Number && end.TryGetInt64(out var ms)
                && ms is >= 0 and <= 253402300799999) report["until"] = ms;
        }
        if (name is "crash" or "freeze") FrameHistory(p, report);
        if (p.TryGetProperty("app", out var app) && app.ValueKind == JsonValueKind.Object)
        {
            var shell = Facts(app);
            if (name == "crash") FrameHistory(app, shell);
            report["app"] = shell;
        }
        if (p.TryGetProperty("tv", out var tv) && tv.ValueKind == JsonValueKind.Object) report["tv"] = OnTv(tv);
        if (p.TryGetProperty("steps", out var steps)) report["steps"] = Trail(steps);
        if (name is "tv_fail" or "tv_drops")
        {
            if (name == "tv_fail") report.TryAdd("why", "unknown");   // an app from before there were reasons
            var way = TvSteps(steps);
            if (way.Count > 0) report.Remove("steps");
            else if (p.TryGetProperty("tv_steps", out var own)) way = TvSteps(own);
            if (way.Count > 0) report["tv_steps"] = way;
            if (p.TryGetProperty("trail", out var trail)) report["steps"] = Trail(trail);
        }
        foreach (string group in new[] { "foreground", "background", "mem", "most" })
        {
            if (!p.TryGetProperty(group, out var counts) || counts.ValueKind != JsonValueKind.Object) continue;
            var numbers = new Dictionary<string, double>();
            foreach (var item in counts.EnumerateObject())
                if (Counts.Contains(item.Name) && item.Value.ValueKind == JsonValueKind.Number && item.Value.TryGetDouble(out var n) && double.IsFinite(n)) numbers[item.Name] = n;
            report[group] = numbers;
        }
        if (Message(name, Text("message")) is { Length: > 0 } message) report["message"] = message;
        foreach (var k in new[] { "where", "src" })
        {
            if (Text(k) is not { } path) continue;
            path = path.TrimStart('/').Split('?', '#')[0];
            if (GamePath().IsMatch(path) || path is "promise" or "script" || name == "shader_fail" &&
                path is "MeshBasicMaterial" or "MeshLambertMaterial" or "MeshStandardMaterial" or "MeshPhongMaterial" or "ShaderMaterial" or "PointsMaterial")
                report[k] = path;
        }
        if (Text("stack") is { } stack)
        {
            var rule = name == "app_problem" ? NativeLine() : Script();
            var frames = stack.Split('\n').Where(line => line.Length <= 240 && rule.IsMatch(line)).Take(40).ToList();
            if (frames.Count > 0)
            {
                report["stack"] = string.Join('\n', frames);
                if (name == "app_problem") report["top"] = frames.FirstOrDefault(line => line.StartsWith("Billionaire", StringComparison.Ordinal) || line.Contains("com.okgodoit.", StringComparison.Ordinal)) ?? frames[0];
            }
        }
        return JsonSerializer.Serialize(report);
    }

    /// <summary>The stack and trail live only in problem_reports, subject to its shorter retention period.</summary>
    public static string Summary(string name, string raw)
    {
        if (name is not ("error" or "load_fail" or "app_problem" or "tv_fail" or "tv_drops")) return "{}";
        using var doc = JsonDocument.Parse(raw);
        if (name is "tv_fail" or "tv_drops")
            return JsonSerializer.Serialize(doc.RootElement.EnumerateObject().Where(p => p.Name is "why" or "by" or "ms" or "w" or "h" or "hz" or "link" or "nth" or "times" or "seconds").ToDictionary(p => p.Name, p => p.Value));
        var kind = name == "app_problem" && doc.RootElement.TryGetProperty("kind", out var k) && k.ValueKind == JsonValueKind.String ? k.GetString() : null;
        if (kind == "exits")
            return JsonSerializer.Serialize(doc.RootElement.EnumerateObject().Where(p => p.Name is "kind" or "foreground" or "background" or "peak_mb" or "since" or "app_build").ToDictionary(p => p.Name, p => p.Value));
        var fields = doc.RootElement.EnumerateObject().Where(p => p.Name is "message" or "where" or "tag" or "src" or "kind" or "online" || p.Name == "reason" && kind == "reloaded");
        var summary = fields.ToDictionary(p => p.Name, p => p.Value);
        // LoadController measures from the previous page's start, including time off screen.
        if (kind == "reloaded" && doc.RootElement.TryGetProperty("ms", out var ms) && ms.ValueKind == JsonValueKind.Number &&
            ms.TryGetInt64(out long age) && age is >= 0 and < 1_000_000_000_000)
            summary["page_age_ms"] = ms;
        return JsonSerializer.Serialize(summary);
    }
}
