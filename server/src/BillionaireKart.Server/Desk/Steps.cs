using System.Globalization;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Problems;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>One report as it was sent, with what the game was doing before it. It is fetched for the page that shows it, as a report can be long and the book holds all of them.</summary>
public sealed record AsSent(ReportRow? Report, int OnTests);

/// <summary>What somebody did just before a problem, step by step, and how the game ran in its last seconds: Problems/Trail.cs reads the report, and here it is said to the owner.</summary>
public static class Steps
{
    public static async Task<AsSent> LoadAsync(KartDb db, Trouble p, Report? shown)
    {
        int tests = await db.Database.SqlQuery<int>($"""SELECT count(*)::int AS "Value" FROM problem_facts f WHERE f.problem_id = {p.Id} AND f.automated""").SingleAsync(); if (shown == null) return new(null, tests);
        return new(await db.Database.SqlQuery<ReportRow>($"""
            SELECT f.build AS "Build", f.app_version AS "AppVersion", f.edition AS "Edition", f.sure AS "Sure", f.online AS "Online", f.message AS "Message", f.stack AS "Stack", f.props::text AS "Props",
                   (SELECT e.name = 'gl_back' FROM analytics_events e WHERE {p.Kind == ProblemKind.Picture} AND e.visit_id = f.visit_id AND e.seq > f.seq AND e.name IN ('gl_back', 'gl_lost') ORDER BY e.seq LIMIT 1) IS TRUE AS "CameBack",
                   (SELECT CASE WHEN e.name = 'online_back' THEN e.props->>'after' END FROM analytics_events e WHERE {p.Kind == ProblemKind.Online} AND e.visit_id = f.visit_id AND e.seq > f.seq AND e.name IN ('online_back', 'online_lost', 'online_connect') ORDER BY e.seq LIMIT 1) AS "ReconnectedAfter"
            FROM problem_facts f WHERE f.id = {shown.Id} AND f.problem_id = {p.Id}
            """).FirstOrDefaultAsync(), tests);
    }

    static string? Text(JsonElement o, string k) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    static double? Num(JsonElement o, string k) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out double n) ? n : null;
    static bool Flag(JsonElement o, string k) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;
    /// <summary>What the app itself saw, where the game passed that on; or else the report as it is.</summary>
    static JsonElement Device(JsonElement p) => p.TryGetProperty("app", out var app) && app.ValueKind == JsonValueKind.Object ? app : p;

    // ---- the steps ----
    static readonly HashSet<string> Known = [.. "screen page boot race build built race_start racing lap race_end restart away back room_enter online_connect online_lost online_back quality_drop device gl_lost gl_back gl_gone tv_found tv_on tv_fail tv_off tv_idle tv_drops tv_choice guide_close gamecenter_open app_offer app_offer_open qr freeze app_problem".Split(' ')];
    /// <summary>A step in the owner's words. What Trail says well already stays as it is.</summary>
    static (string Text, string? More)? Say1(string name, JsonElement p, TrailStep told)
    {
        string? track = Text(p, "track") is { } t ? Names.Track(t) : null; string At(string word) => track != null ? $" {word} {track}" : "";
        return name switch
        {
            "boot" => ("The game was up", null), "page" => (Text(p, "name") == "pad" ? "Opened the phone controller" : "Opened the front page", null),
            "race" => ($"Started loading {(Flag(p, "online") ? "an online race" : "a race")}{At("on")}", null),
            "build" => ((Text(p, "at") switch { "track" => "Loading the track", "scenery" => "Loading the scenery", "karts" => "Loading the karts", "shaders" => "Drawing the first frame", _ => "Loading the race" }) + (Flag(p, "tv") ? ", behind the title" : ""), null),
            "built" => (Flag(p, "tv") ? "The race behind the title was ready" : "The race was ready", null), "race_start" => ("On the grid" + At("at"), null), "racing" => ("Racing", null), "lap" => ($"Finished lap {Num(p, "lap") ?? 1:0}", null),
            "race_end" => (Text(p, "outcome") switch { "finished" => "Finished the race", "quit" => "Gave up the race", "restart" => "Started the race over", _ => "The race ended" }, null), "away" => ("Left the screen", null), "back" => ("Came back to the screen", told.More),
            "online_connect" => (Flag(p, "ok") ? "Connected" : "Could not connect", null), "online_lost" => ("The connection broke", null), "quality_drop" => ("The picture was made simpler", null), "gl_gone" => ("The picture was gone", null),
            "race_late" => ("The race took long to load", null), "error" => ("Something broke in the game", null), "load_fail" => ("A file did not load", null), "crash" or "vanished" => ("The game had ended before", null), "boot_fail" => ("The game did not start", null), "shader_fail" => ("A part of the picture could not be drawn", null),
            "online_refused" => ("The server turned them away", null), "online_update" => ("Was asked to update before racing online", null), "share" => ("Shared a result", null), "invite" => ("Sent a link to their room", null), "cup_start" => ("Started a cup", null), "cup_end" => ("Finished the cup", null),
            "challenge_open" => ("Opened a friend’s shared result", null), "challenge_result" => ("Raced against a friend’s result", null), "pad_join" => ("A phone joined as a controller", null), "install_open" or "install_prompt" => ("Opened how to install the game", null), "installed" => ("Installed the game", null),
            "link_open" => ("Opened a link", null), "screenshot" => ("Took a screenshot", null), "page_ended" => ("The page ended", null), "press" => null,
            _ => Known.Contains(name) ? (told.Text, told.More) : null,
        };
    }
    /// <summary>What was done before it, and what the app did with the TV.</summary>
    public static List<(double Before, string Text, string? More)> Said(ReportRow r) => [.. Read(r.Props).Concat(Trail.Tv(r.Props).Select(s => (Math.Max(0, s.Before), s.Text, s.More))).OrderByDescending(s => s.Item1)];
    static List<(double Before, string Text, string? More)> Read(string props)
    {
        var said = new List<(double, string, string?)>(); using var doc = JsonDocument.Parse(props); if (doc.RootElement.ValueKind != JsonValueKind.Object || !doc.RootElement.TryGetProperty("steps", out var steps) || steps.ValueKind != JsonValueKind.Array) return said;
        // the same rows that Trail takes, so that each has what Trail says of it beside it
        var rows = steps.EnumerateArray().Where(s => s.ValueKind == JsonValueKind.Array && s.GetArrayLength() >= 2 && s[0].ValueKind == JsonValueKind.Number && s[1].ValueKind == JsonValueKind.String).ToList(); var told = Trail.Read(props);
        for (int i = 0; i < Math.Min(rows.Count, told.Count); i++) if (Say1(rows[i][1].GetString()!, rows[i].GetArrayLength() > 2 ? rows[i][2] : default, told[i]) is { } s) said.Add((Math.Max(0, told[i].Before), s.Text, s.More));
        return [.. said.OrderByDescending(s => s.Item1)];
    }
    public static string Ago(double s) => s < .95 ? "under 1 s" : s < 99.5 ? $"{Math.Round(s)} s" : s < 5400 ? $"{Math.Round(s / 60)} min" : $"{Math.Round(s / 3600)} h";
    static Markup List(string name, IEnumerable<(double Before, string Text, string? More)> steps, string? end) => Markup.Of($"<div><h3>{name}</h3><ol class=\"story trail\">{steps.Select(s => Markup.Of($"<li><span class=\"m\">{Ago(s.Before)}</span><span>{s.Text}{(s.More is { Length: > 0 } ? Markup.Of($"<br><span class=\"m s\">{Say.Cap(s.More)}</span>") : null)}</span></li>"))}{(end != null ? Markup.Of($"<li class=\"end\"><span class=\"m\"></span><span class=\"bang\">{end}</span></li>") : null)}</ol></div>");

    // ---- the last seconds ----
    sealed record Second(double Ago, double? Frames, double? Left, string? Heat, string? Quality);
    static List<Second> Seconds(string props)
    {
        using var doc = JsonDocument.Parse(props); if (doc.RootElement.ValueKind != JsonValueKind.Object || !Device(doc.RootElement).TryGetProperty("samples", out var all) || all.ValueKind != JsonValueKind.Array) return [];
        return [.. all.EnumerateArray().Where(s => Num(s, "ago") != null && Num(s, "span") > 0).Select(s => new Second(Num(s, "ago")!.Value / 1000, Num(s, "frames") * 1000 / Num(s, "span"), Num(s, "left_mb"), Text(s, "thermal"), Text(s, "quality"))).OrderByDescending(s => s.Ago)];
    }
    static Markup LastSeconds(string props)
    {
        var all = Seconds(props); if (all.Count == 0) return Markup.Empty; double most = Math.Max(1, all.Max(s => s.Left ?? 0));
        Markup Line(string name, Func<Second, double?> of, double max, double bad) => all.All(s => of(s) == null) ? Markup.Empty : Markup.Of($"<div class=\"ls-r\"><h4>{name}</h4><div>{all.Select(s => Markup.Of($"<span><b class=\"n\">{(of(s) is double v ? Say.Num(Math.Round(v)) : "–")}</b><i class=\"{(of(s) < bad ? "bad" : "")}\" style=\"height:{Math.Clamp((of(s) ?? 0) / max * 40, 2, 40)}px\"></i></span>"))}</div></div>");
        string Then(string name, Func<Second, string?> of, Func<string, string> word) => all.Select(of).OfType<string>().ToList() is { Count: > 0 } v ? $"{name}: {string.Join(", then ", v.Where((x, i) => i == 0 || v[i - 1] != x).Select(word))}" : "";
        var more = string.Join(", ", new[] { Then("Heat", s => s.Heat, h => h switch { "nominal" => "none", "fair" => "some", "serious" => "high", "critical" => "very high", _ => h }), Then("picture quality", s => s.Quality, q => q) }.Where(x => x.Length > 0));
        return Markup.Of($"<div class=\"ls\"><h3>The last seconds</h3>{Line("Frames a second", s => s.Frames, 60, Measures.SlowFps)}{Line("Memory left, in MB", s => s.Left, most, 0)}<div class=\"ls-x n\">{all.Select(s => Markup.Of($"<span>{(s.Ago < .5 ? "the end" : $"{Math.Round(s.Ago)} s")}</span>"))}</div>{(more.Length > 0 ? Markup.Of($"<p class=\"m s\">{Say.Cap(more)}</p>") : null)}</div>");
    }

    /// <summary>Both, side by side where there is room.</summary>
    public static Markup Of(Trouble p, ReportRow r)
    {
        var steps = Read(r.Props); var tv = Trail.Tv(r.Props).Select(s => (Math.Max(0, s.Before), s.Text, s.More)).ToList(); var last = LastSeconds(r.Props);
        if (steps.Count == 0 && tv.Count == 0 && last.IsEmpty) return Markup.Raw("<p class=\"m\">No steps were sent with this report.</p>");
        return Markup.Of($"<div class=\"rp-g\">{(steps.Count > 0 ? List("Just before", steps, p.Title) : null)}{(tv.Count > 0 ? List("What the app did with the TV", tv, steps.Count > 0 ? null : p.Title) : null)}{last}</div>");
    }

    // ---- why, and what else is known ----
    static string? Reason(string? r) => r switch
    {
        null or "normal" => null, "memory" or "oom" or "memory-eviction" or "used too much" => "Out of memory", "crashed" or "crash" or "native crash" or "abnormal-exit" => "The system says it crashed", "killed" or "taken by the system" => "Closed by the system", "launch-failed" or "could not start" => "It could not launch", "not responding" => "It did not respond",
        "webgl" => "No 3D graphics", "silence" => "Nothing came", "integrity-failure" => "The system did not trust the file", "script" or "module" => "A file of the game did not load or run", _ => "The system says it crashed",
    };
    /// <summary>Why it happened, as far as anything says so.</summary>
    public static string? Why(Trouble p, ReportRow r)
    {
        using var doc = JsonDocument.Parse(r.Props); if (doc.RootElement.ValueKind != JsonValueKind.Object) return null; var o = doc.RootElement;
        return Reason(Text(Device(o), "reason") ?? Text(o, "reason")) ?? r.Sure switch { "certain" => "The app saw it end, and gives no reason", "likely" => "Likely a crash. The device gives no reason.", "possible" => "Not certain. They may have closed it themselves.", _ => null };
    }
    /// <summary>Minutes until they opened the game again, when it is the next start that told of its end.</summary>
    public static double? Again(ReportRow r) { using var doc = JsonDocument.Parse(r.Props); return Num(doc.RootElement, "gap") is >= 0 and < 1e9 and var s ? s / 60 : null; }
    static string Long(double ms) => ms < 1000 ? $"{ms:0} ms" : ms < 90_000 ? (ms / 1000).ToString("0.#", CultureInfo.InvariantCulture) + " s" : Ago(ms / 1000);
    static readonly Dictionary<string, string> Plain = new() { ["The TV"] = "TV", ["On a TV"] = "On a TV", ["Started by"] = "Started by", ["Try"] = "Try", ["It failed after"] = "Failed after", ["The try took"] = "It took", ["Lost"] = "Lost", ["Connected again"] = "Back online", ["The picture"] = "The picture", ["Pressed Reload"] = "Reloaded" };
    /// <summary>What a report knows besides, in two halves: what anybody understands, and what only the code says.</summary>
    public static (List<(string, string)> Plainly, List<(string, string)> Code) Facts(Trouble p, ReportRow r)
    {
        var plain = new List<(string, string)>(); var code = new List<(string, string)>(); using var doc = JsonDocument.Parse(r.Props); if (doc.RootElement.ValueKind != JsonValueKind.Object) return (plain, code);
        if (p.Kind == ProblemKind.Freeze && Num(doc.RootElement, "ms") is double ms) plain.Add(("Stood still", "For " + Long(ms)));
        foreach (var (label, value) in Trail.Facts(r)) if (label is not ("How sure" or "Opened again after") && value.Length > 0) { if (Plain.TryGetValue(label, out var word)) plain.Add((word, value)); else code.Add((label, value)); }
        // every reading of the last seconds in full: which of the timers ran late says where to look (docs/problems.md)
        foreach (var s in Trail.Frames(r.Props)) code.Add((s.Before < .05 ? "At the end" : s.Before.ToString("0.0", CultureInfo.InvariantCulture) + " s before", string.Join(" · ", new[] { s.Text, s.More }.Where(x => !string.IsNullOrEmpty(x)))));
        return (plain, code);
    }
}
