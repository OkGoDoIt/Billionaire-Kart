using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Problems;

/// <summary>What a report ran on and in which version, as far as it is known.</summary>
public sealed record Origin(string? App, string? AppVersion, string? Edition, string? Build, string? Platform, string? Browser, string? Device, string? Model, string? System, bool Automated)
{
    /// <summary>Where a crash happened: one on iPhones and one in a browser on computers are two problems.</summary>
    public string Family => App switch
    {
        "ios" => "iPhone app", "ipados" => "iPad app", "tvos" => "Apple TV app", "android" => "Android app", "macos" => "Mac app", "windows" => "Windows app", "linux" => "Linux app",
        _ => Platform switch { "ios" => "iPhone and iPad browsers", "android" => "Android browsers", _ => "computer browsers" },
    };
}

/// <summary>
/// Turns what the game and the apps report into problems (docs/problems.md): decides which events say that something is
/// wrong, reads the stack back into the repository's files, and puts each with the others of its kind by a signature that
/// stays the same from one version to the next. A failed store leaves the batch unacknowledged for a retry.
/// </summary>
public sealed partial class Intake(SourceMaps maps, SettingsService settings, ILogger<Intake> log)
{
    sealed record Facts(ProblemKind Kind, string Title, string? Place, string Signature, string? Message, string? Stack, string? Sure, bool InRace);

    [GeneratedRegex(@"[a-z][\w+.-]*://[^\s)]+", RegexOptions.IgnoreCase)]
    private static partial Regex Address();
    [GeneratedRegex(@"\b(?:0x)?[0-9a-f]{8,}\b|\d+", RegexOptions.IgnoreCase)]
    private static partial Regex Numbers();
    [GeneratedRegex(@"\b[A-Za-z_$]{1,2}(?=\.\w)")]
    private static partial Regex ShortNames();

    [GeneratedRegex(@"^\w*(Error|Exception): ")]
    private static partial Regex ErrorName();

    /// <summary>The problems among a visit's events. A report that is here already is left alone.</summary>
    public async Task TakeAsync(KartDb db, AnalyticsVisit visit, JsonElement context, IEnumerable<(int Seq, DateTimeOffset At, string Name, string Props)> events, CancellationToken ct)
    {
        Origin? from = null;
        // longer than there is room for, it is nothing that one of our apps says
        string? Fits(string name, int most) => Text(context, name) is { } s && s.Length <= most ? s : null;
        int? room = null;
        foreach (var e in events)
        {
            if (!Reported.Contains(e.Name)) continue;
            try
            {
                from ??= new(Fits("app", 16), Fits("app_version", 40), Fits("edition", 16), visit.Build, visit.Platform, visit.Browser, visit.Device, visit.Model, visit.System, visit.Automated);
                room ??= settings.Current.ProblemReportsPerVisit - await db.ProblemReports.CountAsync(r => r.VisitId == visit.Id, ct);
                if (room <= 0) return;
                if (await StoreAsync(db, from, visit.Id, e.Seq, null, e.At, e.Name, e.Props, ct)) room--;
            }
            catch (JsonException error) { log.LogWarning(error, "Malformed problem report ({Name})", e.Name); }
        }
    }

    /// <summary>A report that came by itself: from a page that did not start, a worker, or an app whose page never came up.</summary>
    public Task<bool> TakeAsync(KartDb db, Origin from, string? uid, DateTimeOffset at, string name, string props, CancellationToken ct) =>
        Reported.Contains(name) ? StoreAsync(db, from, null, null, uid, at, name, props, ct) : Task.FromResult(false);

    internal static readonly HashSet<string> Reported = ["crash", "vanished", "error", "load_fail", "boot_fail", "gl_lost", "gl_gone", "shader_fail", "race_late", "freeze", "online_lost", "online_refused", "app_problem", "tv_fail", "tv_drops"];

    async Task<bool> StoreAsync(KartDb db, Origin from, Guid? visit, int? seq, string? uid, DateTimeOffset at, string name, string raw, CancellationToken ct)
    {
        raw = visit == null ? ReportData.Clean(name, raw) : raw;
        using var doc = JsonDocument.Parse(raw);
        var p = doc.RootElement;
        if (p.ValueKind != JsonValueKind.Object) return false;
        var build = new[] { Text(p, "build"), Text(p, "ran"), from.Build }
            .FirstOrDefault(value => value is { Length: >= 7 and <= 64 } && value.All(char.IsAsciiHexDigitLower));
        string? appVersion = Text(p, "app_version") is { Length: <= 40 } version ? version : from.AppVersion;
        if (Read(name, p, from, build) is not { } f) return false;
        uid ??= Text(p, "uid") is { Length: <= 64 } u ? u : null;
        var now = DateTimeOffset.UtcNow;
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO problems (signature, kind, title, place, created_at, status) VALUES ({f.Signature}, {f.Kind.ToString()}, {Cut(f.Title, 300)}, {Cut(f.Place, 200)}, {now}, {nameof(ProblemStatus.Open)})
            ON CONFLICT (signature) DO NOTHING
            """, ct);
        long problem = await db.Problems.Where(x => x.Signature == f.Signature).Select(x => x.Id).SingleAsync(ct);
        bool flag(string key) => p.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.True;
        var track = Text(p, "track") is { Length: <= 64 } t ? t : null;
        // The same thing by two ways (the failed start reports itself, and the next page that works says how often it was
        // tried) is one report, and belongs to the visit once there is one.
        int stored = await db.Database.ExecuteSqlAsync($"""
            INSERT INTO problem_reports (problem_id, visit_id, seq, uid, at, received_at, build, sure, track, online, in_race, message, stack, props, app, app_version, edition, device, model, system, browser, automated)
            SELECT {problem}, {visit}, {seq}, {uid}, {at}, {now}, {build}, {f.Sure}, {track}, {flag("online") && name != "load_fail"}, {f.InRace}, {Cut(f.Message, 600)}, {f.Stack}, {raw}::jsonb,
                   {from.App}, {appVersion}, {from.Edition}, {from.Device}, {from.Model}, {from.System}, {from.Browser}, {from.Automated}
            WHERE NOT EXISTS (SELECT 1 FROM problem_reports WHERE visit_id = {visit} AND seq = {seq})
            ON CONFLICT (uid) DO UPDATE SET visit_id = excluded.visit_id, seq = excluded.seq, props = excluded.props,
                problem_id = excluded.problem_id, build = coalesce(excluded.build, problem_reports.build), sure = excluded.sure,
                track = excluded.track, online = excluded.online, in_race = excluded.in_race,
                message = excluded.message, stack = excluded.stack, automated = excluded.automated
            WHERE problem_reports.visit_id IS NULL AND excluded.visit_id IS NOT NULL
            """, ct);
        if (stored > 0 && !from.Automated && build != null) await ReopenAsync(db, problem, build, now, ct);
        return stored > 0;
    }

    /// <summary>A problem that was marked as fixed and is seen in a version that went live after that is not fixed.</summary>
    static async Task ReopenAsync(KartDb db, long problem, string build, DateTimeOffset now, CancellationToken ct)
    {
        // a version the server has not served itself (an app built from another commit) counts from its first visit
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO site_releases (sha, seen_at) SELECT {build}, coalesce((SELECT min(started_at) FROM analytics_visits WHERE build = {build}), {now}) ON CONFLICT (sha) DO NOTHING
            """, ct);
        await db.Database.ExecuteSqlAsync($"""
            UPDATE problems SET status = {nameof(ProblemStatus.Open)}, reopened_at = {now}
            WHERE id = {problem} AND status = {nameof(ProblemStatus.Fixed)} AND fixed_from <= (SELECT seen_at FROM site_releases WHERE sha = {build})
            """, ct);
    }

    // ---------- which problem it is ----------

    Facts? Read(string name, JsonElement p, Origin from, string? build)
    {
        string doing = Text(p, "doing") ?? "", message = Text(p, "message") ?? "";
        bool inRace = doing is "building" or "grid" or "racing" || Flag(p, "racing");
        Facts Make(ProblemKind kind, string title, string? place, string key, string? stack = null, string? sure = null) =>
            new(kind, title, place, Sign($"{kind}|{key}"), message.Length > 0 ? message : null, stack, sure, inRace);
        Facts Interruption(ProblemKind kind, string action, string? sure = null)
        {
            // The site and the controller share the recorder's initial phase. Follow the
            // page in this trail, as a visit can continue from the site into a game.
            var page = doing == "starting" ? PageInTrail(p) : null;
            var title = page switch
            {
                "front" => $"The front page {action}",
                "pad" => $"The phone controller {action}",
                _ => $"The game {action} {While(doing)}",
            };
            return Make(kind, title, from.Family, $"{from.Family}|{page ?? Group(doing)}", sure: sure);
        }
        switch (name)
        {
            case "crash":
                return Interruption(ProblemKind.Crash, "ended", Text(p, "sure") ?? "likely");
            case "vanished":
                // somebody closed the website's tab: nothing of the game had begun
                return doing == "starting" && PageInTrail(p) == "front" ? null : Interruption(ProblemKind.Vanished, "was gone", "possible");
            case "error":
            {
                // Chrome and its relatives say "Uncaught TypeError: …" where the others only say the rest
                if (message.StartsWith("Uncaught ", StringComparison.Ordinal)) message = message[9..];
                var frames = maps.Parse(Text(p, "stack"), build, from.Edition);
                var top = frames.FirstOrDefault(f => f.File != null && !f.File.StartsWith("vendor/", StringComparison.Ordinal)) ?? frames.FirstOrDefault(f => f.File != null);
                var where = top != null ? $"{top.File}{(top.Function.Length > 0 ? " · " + top.Function : "")}" : Text(p, "where") is { } w ? w.Split(':')[0] : null;
                var plain = Plain(ErrorName().Replace(message, ""));
                return Make(ProblemKind.Error, message is "" or "Error" ? "A script failed" : message, where, $"{Text(p, "on")}|{plain}|{where}", frames.Count > 0 ? string.Join('\n', frames) : null);
            }
            case "load_fail":
            {
                if (p.TryGetProperty("online", out var online) && online.ValueKind == JsonValueKind.False) return null;   // no connection, no files
                var file = Text(p, "src") ?? "a file";
                // one bad moment of a connection loses many files: they are one problem, and each report says which file it was
                return Make(ProblemKind.File, "Files did not load", null, "files") with { Message = file };
            }
            case "boot_fail":
                var why = Text(p, "reason") ?? "";
                if (why == "webgl") return Make(ProblemKind.Start, "The game could not start because WebGL 2 was unavailable", from.Family, $"webgl|{from.Family}");
                return why == "silence"
                    ? Make(ProblemKind.Start, "The game did not finish loading: nothing came for 20 seconds", from.Family, "silence")
                    : Make(ProblemKind.Start, message.Length > 0 ? $"The game did not start: {message}" : "The game did not start: one of its files did not load or did not run", from.Family, "script|" + Plain(message)) with { Message = message.Length > 0 ? message : Text(p, "src") is { } lost ? $"{lost} did not come" : null };
            case "gl_lost": return Make(ProblemKind.Picture, $"The device took the picture away {While(doing)}", from.Family, $"lost|{from.Family}|{Group(doing)}");
            case "gl_gone": return Make(ProblemKind.Picture, $"The picture was gone for at least 10 seconds {While(doing)}", from.Family, $"gone|{from.Family}|{Group(doing)}");
            case "shader_fail": return Make(ProblemKind.Shader, "A shader would not build" + (message.Length > 0 ? ": " + message.Split('\n')[0] : ""), Text(p, "where"), $"{Text(p, "where")}|{Plain(message)}");
            case "race_late": return Make(ProblemKind.Late, doing == "grid" ? "A race was built and did not begin" : "A race took more than a minute to build", from.Family, $"{from.Family}|{Group(doing)}");
            case "freeze": return Interruption(ProblemKind.Freeze, "stood still for seconds");
            case "online_lost":
                // A phone that was just put away lost its connection there, as every phone does.
                return !Flag(p, "racing") || p.TryGetProperty("back", out _) ? null : Make(ProblemKind.Online, "The connection broke in an online race", from.Family, from.Family);
            case "online_refused": return Make(ProblemKind.Refused, $"The server turned an online player away: {message}", null, Plain(message));
            case "tv_fail":
                var reason = Text(p, "why") ?? "unknown";
                // a controller that fails long after the move: the game was on the TV, and the player lost it there
                if (TvWords.Broke(reason, p.TryGetProperty("ms", out var ms) && ms.ValueKind == JsonValueKind.Number ? ms.GetDouble() : null)) return Make(ProblemKind.Tv, $"The {TvWords.Device(from.App)}’s controller stopped working while the game was on the TV", from.Family, $"broke|{from.Family}");
                return Make(ProblemKind.Tv, $"The game did not move to the TV: {TvWords.Failure(reason, from.App)}", from.Family, $"move|{reason}|{from.Family}");
            case "tv_drops": return Make(ProblemKind.Tv, "The TV was disconnected three times in one visit", from.Family, $"drops|{from.Family}");
            case "app_problem": return App(p, from, message, Make);
            default: return null;
        }
    }

    /// <summary>What the apps saw outside the page (docs/problems.md, "From the apps").</summary>
    Facts? App(JsonElement p, Origin from, string message, Func<ProblemKind, string, string?, string, string?, string?, Facts> make)
    {
        var stack = Text(p, "stack");
        var top = Text(p, "top") ?? stack?.Split('\n').FirstOrDefault(l => l.Trim().Length > 0)?.Trim();
        var about = message.Length > 0 ? ": " + message.Split('\n')[0] : "";
        return Text(p, "kind") switch
        {
            // (no degree of certainty: the page's own report of that end is the one that counts in the rate, this one brings the stack)
            "app_crash" => make(ProblemKind.Crash, $"The app itself crashed{about}", from.Family, $"app|{from.Family}|{Plain(message)}|{Plain(top ?? "")}", stack, null),
            "app_hang" => make(ProblemKind.Freeze, $"The app itself stood still{about}", from.Family, $"app|{from.Family}|{Plain(top ?? "")}", stack, null),
            "start_failed" => make(ProblemKind.Start, $"The app could not start the game{about}", from.Family, $"app|{from.Family}|{Plain(message)}", null, null),
            "stopped" => make(ProblemKind.Start, "The app gave up starting the game, and showed Try again", from.Family, $"stopped|{from.Family}", null, null),
            "part_gone" => make(ProblemKind.App, $"A part of the app ended{about}", from.Family, $"part|{from.Family}|{Plain(message)}", null, null),
            _ => null,   // counts and reloads: in the visit's events, and no problem by themselves
        };
    }

    static string? PageInTrail(JsonElement p)
    {
        if (!p.TryGetProperty("steps", out var steps) || steps.ValueKind != JsonValueKind.Array) return null;
        string? page = null;
        foreach (var step in steps.EnumerateArray())
        {
            if (step.ValueKind != JsonValueKind.Array || step.GetArrayLength() < 2 || step[1].ValueKind != JsonValueKind.String) continue;
            if (step[1].GetString() is "boot" or "screen" or "race" or "build") page = null;
            else if (step[1].GetString() == "page") page = step.GetArrayLength() > 2 && Text(step[2], "name") is string name && name is "front" or "pad" ? name : null;
        }
        return page;
    }

    static string While(string doing) => doing switch
    {
        "starting" => "while it was starting", "building" => "while a race was being built", "grid" or "racing" => "during a race",
        "online" => "in the online screens", "results" => "on the results", "menu" or "title" => "in the menus", _ => "",
    };
    static string Group(string doing) => doing switch { "grid" => "racing", "title" => "menu", _ => doing };

    /// <summary>A message without what differs from one time to the next.</summary>
    static string Plain(string text) => Cut(Numbers().Replace(ShortNames().Replace(Address().Replace(text, "…"), "_"), "#"), 200)!.Trim();
    static string Sign(string key) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(key)))[..32];
    static string? Cut(string? s, int max) => s is { } t && t.Length > max ? t[..max] : s;
    static bool Flag(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.True;
    static string? Text(JsonElement o, string name) => o.ValueKind == JsonValueKind.Object && o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String && p.GetString() is { } s && !string.IsNullOrWhiteSpace(s) && !s.Contains('\0') ? s.Trim() : null;
}
