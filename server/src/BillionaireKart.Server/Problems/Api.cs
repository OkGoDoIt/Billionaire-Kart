using System.Net;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;
using BillionaireKart.Server.Web;

namespace BillionaireKart.Server.Problems;

public static class ProblemApi
{
    const int MaxReports = 20, MaxProps = 12_000;

    public static void Map(WebApplication app)
    {
        // Reports that cannot come with a visit (docs/problems.md): { sent, app?, list: [{ id, n, t, p }] }. Best effort, like the tally.
        app.MapPost("/api/problem", async (HttpContext ctx, KartDb db, Intake intake, ReleaseWatch releases, SettingsService settings, TallyLimit limit, ILogger<Intake> log) =>
        {
            if (!limit.TryCount(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown", settings.Current.AnalyticsBatchesPerAddress)) return Results.StatusCode(StatusCodes.Status429TooManyRequests);
            if (ctx.Request.ContentLength > TallyApi.MaxBodyBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            JsonDocument doc;
            try
            {
                using var body = new MemoryStream();
                var buffer = new byte[8192];
                int read;
                while ((read = await ctx.Request.Body.ReadAsync(buffer, ctx.RequestAborted)) > 0) { if (body.Length + read > TallyApi.MaxBodyBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge); body.Write(buffer, 0, read); }
                doc = JsonDocument.Parse(body.GetBuffer().AsMemory(0, (int)body.Length));
            }
            catch (JsonException) { return Results.BadRequest(new { error = "Send one JSON object." }); }
            using var _ = doc;
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("list", out var list) || list.ValueKind != JsonValueKind.Array) return Results.BadRequest(new { error = "The list is missing." });
            var from = From(root, ctx.Request.Headers.UserAgent.ToString(), releases.Current);
            double sent = Number(root, "sent") ?? 0;
            foreach (var r in list.EnumerateArray().Take(MaxReports))
            {
                if (r.ValueKind != JsonValueKind.Object || Text(r, "n", 48) is not { } name || !r.TryGetProperty("p", out var p) || p.ValueKind != JsonValueKind.Object) continue;
                var raw = p.GetRawText();
                if (raw.Length > MaxProps || raw.Contains("\\u0000", StringComparison.OrdinalIgnoreCase)) continue;
                var at = DateTimeOffset.UtcNow - TimeSpan.FromMilliseconds(sent > 0 && Number(r, "t") is { } t ? Math.Clamp(sent - t, 0, TimeSpan.FromDays(30).TotalMilliseconds) : 0);
                try { await intake.TakeAsync(db, from, ReportData.Id(Text(r, "id", 64)), at, name, raw, ctx.RequestAborted); }
                catch (Exception e) when (e is not OperationCanceledException) { log.LogWarning(e, "A problem report could not be taken in ({Name})", name); return Results.StatusCode(503); }
            }
            return Results.NoContent();
        });

        // For tools/problems.mjs and scheduled checks, on the machine itself.
        // nginx passes nothing on to /ops, and a request that came through it would carry the header it adds.
        app.MapGet("/ops/problems", async (HttpContext ctx, ProblemBook book, int? days, bool? all, bool? tests) =>
        {
            if (ctx.Connection.RemoteIpAddress is not { } ip || !IPAddress.IsLoopback(ip) || ctx.Request.Headers.ContainsKey("X-Forwarded-For") || ctx.Request.Headers.ContainsKey("X-Original-For")) return Results.NotFound();
            if (ctx.Request.Host.Host != "127.0.0.1" || ctx.Request.Headers.ContainsKey("Origin") || ctx.Request.Headers["X-BK-Command"] != "problems") return Results.NotFound();
            var span = new ProblemSpan(Math.Clamp(days ?? 7, 1, 365), tests == true);
            return Results.Json(await book.OverviewAsync(span, all == true, ctx.RequestAborted), Json);
        });
    }
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true, DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull, Converters = { new System.Text.Json.Serialization.JsonStringEnumConverter(JsonNamingPolicy.CamelCase) } };

    /// <summary>An app says what it is. A browser is read from its user agent, and runs what the site serves now.</summary>
    static Origin From(JsonElement root, string userAgent, string? current)
    {
        if (root.TryGetProperty("app", out var a) && a.ValueKind == JsonValueKind.Object)
        {
            var os = Text(a, "os", 16);
            using var like = JsonDocument.Parse(JsonSerializer.Serialize(new { app = os, device = Text(a, "form", 16), hw = new { model = Text(a, "model", 80), maker = Text(a, "maker", 40), osVersion = Text(a, "osVersion", 40) } }));
            var known = Devices.Read(like.RootElement, "", false);
            return new(os, Text(a, "version", 40), Text(a, "edition", 16), Text(a, "build", 64), os is "ios" or "ipados" ? "ios" : os == "android" ? "android" : "desktop", "app", Text(a, "form", 16), known.Model, known.System,
                a.TryGetProperty("emulator", out var e) && e.ValueKind == JsonValueKind.True);
        }
        using var empty = JsonDocument.Parse("{}");
        var facts = Devices.Read(empty.RootElement, userAgent, false);
        bool apple = userAgent.Contains("iPhone", StringComparison.Ordinal) || userAgent.Contains("iPad", StringComparison.Ordinal), droid = userAgent.Contains("Android", StringComparison.Ordinal);
        return new(null, null, null, current, apple ? "ios" : droid ? "android" : "desktop", Devices.Browser(userAgent), apple || droid ? "phone" : "desktop", facts.Model, facts.System, Testing.Is(empty.RootElement, userAgent, null));
    }
    static string? Text(JsonElement o, string name, int max) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String && p.GetString()?.Trim() is { Length: > 0 } s && s.Length <= max && !s.Contains('\0') ? s : null;
    static double? Number(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Number && p.TryGetDouble(out var d) && double.IsFinite(d) ? d : null;
}
