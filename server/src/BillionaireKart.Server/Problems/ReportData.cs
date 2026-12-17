using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Problems;

/// <summary>Bound the facts coming in from a report, including older clients that sent error text or entire URLs.</summary>
public static partial class ReportData
{
    [GeneratedRegex("""(?:[a-z][\w+.-]*://|[/\\](?:Users|home)[/\\]|[\w.+-]+@|[?#]|["']|\b[A-Z]{4}\b)""")]
    private static partial Regex PrivateText();
    [GeneratedRegex(@"^(?:(?:src|vendor|assets|styles)/[\w./-]+\.\w+|[\w.-]+\.(?:js|html)|play)(?::\d+){0,2}$")]
    private static partial Regex GamePath();
    [GeneratedRegex(@"^bkapp://game/(?:(?:src|vendor)/[\w./-]+\.js|sw\.js|index\.html|play):\d+:\d+$")]
    private static partial Regex Script();
    [GeneratedRegex(@"^(?:[\w.+$:()<> -]{1,240}|app/[\w-]+\.js:\d+:\d+|#\d+ pc [a-fA-F0-9]+ lib[\w.-]+\.so)$")]
    private static partial Regex NativeLine();
    static readonly HashSet<string> Keys = new(StringComparer.Ordinal)
    {
        "sure", "by", "doing", "step", "track", "online", "lived", "silent", "gap", "mem", "most", "app", "steps", "back", "quality", "racing", "state",
        "build", "app_version", "app_build", "app_system", "ran", "copy", "kind", "reason", "code", "code_no", "phase", "screen", "left_mb", "warned", "thermal", "app_mb", "low",
        "message", "stack", "where", "tag", "src", "on", "ms", "again", "uid", "cut", "top", "at", "away", "foreground", "background", "since", "peak_mb",
    };
    static string? Value(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    public static string Clean(string name, string raw)
    {
        if (JsonNode.Parse(raw) is not JsonObject p) return "{}";
        foreach (var key in p.Select(k => k.Key).ToArray()) if (!Keys.Contains(key)) p.Remove(key);
        if (p["app"] is JsonObject app)
            foreach (string key in app.Select(k => k.Key).ToArray())
                if (key is not ("by" or "reason" or "code" or "left_mb" or "app_mb" or "low" or "warned" or "thermal") ||
                    app[key] is not JsonValue || Value(app[key]) is { } text && PrivateText().IsMatch(text)) app.Remove(key);
        foreach (string group in new[] { "foreground", "background", "mem", "most" })
            if (p[group] is JsonObject counts)
                foreach (string key in counts.Select(k => k.Key).ToArray())
                    if (!key.All(char.IsAsciiLetter) || counts[key]?.GetValueKind() != JsonValueKind.Number) counts.Remove(key);
        if (Value(p["message"]) is { } message && PrivateText().IsMatch(message) && !message.StartsWith("EXC_", StringComparison.Ordinal))
            p["message"] = name == "error" ? "Error" : null;
        foreach (var k in new[] { "where", "src" })
        {
            if (Value(p[k]) is not { } path) continue;
            path = path.TrimStart('/').Split('?', '#')[0];
            if (GamePath().IsMatch(path) || path is "promise" or "script" || name == "shader_fail" && path.All(char.IsAsciiLetterOrDigit)) p[k] = path;
            else p.Remove(k);
        }
        if (Value(p["stack"]) is { } stack)
        {
            var rule = name == "app_problem" ? NativeLine() : Script();
            p["stack"] = string.Join('\n', stack.Split('\n').Where(line => rule.IsMatch(line)).Take(40));
        }
        if (Value(p["top"]) is { } top && !NativeLine().IsMatch(top)) p.Remove("top");
        return p.ToJsonString();
    }

    /// <summary>The health table still counts errors and failed files. The stack and trail live only in
    /// problem_reports so the admin's report retention setting really removes them.</summary>
    public static string Summary(string name, string raw)
    {
        if (name is not ("error" or "load_fail" or "app_problem")) return "{}";
        using var doc = JsonDocument.Parse(raw);
        if (name == "app_problem" && doc.RootElement.TryGetProperty("kind", out var kind) && kind.ValueKind == JsonValueKind.String && kind.GetString() == "exits")
            return JsonSerializer.Serialize(doc.RootElement.EnumerateObject().Where(p => p.Name is "kind" or "foreground" or "background" or "peak_mb" or "since" or "app_build").ToDictionary(p => p.Name, p => p.Value));
        var fields = doc.RootElement.EnumerateObject().Where(p => p.Name is "message" or "where" or "tag" or "src" or "kind" or "online");
        return JsonSerializer.Serialize(fields.ToDictionary(p => p.Name, p => p.Value));
    }
}
