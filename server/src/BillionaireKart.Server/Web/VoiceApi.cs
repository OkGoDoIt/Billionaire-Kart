namespace BillionaireKart.Server.Web;

// The web game reads these files directly. Native apps use the existing
// credential-free API origin policy, including on a non-updating Store build.
internal static class VoiceApi
{
    public static void Map(WebApplication app)
    {
        var root = (app.Configuration["Kart:SiteRoot"] is { Length: > 0 } dir ? dir : app.Configuration["Kart:StaticRoot"]);
        if (string.IsNullOrWhiteSpace(root)) return;
        var folder = Path.Combine(Path.GetFullPath(root, app.Environment.ContentRootPath), "i18n", "packs", "voices");
        app.MapGet("/api/voices/{hash}", (HttpContext ctx, string hash) =>
        {
            if (hash.Length != 64 || !hash.All(char.IsAsciiHexDigitLower)) return Results.NotFound();
            var file = Path.Combine(folder, hash + ".json");
            if (!File.Exists(file)) return Results.NotFound();
            ctx.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
            return Results.File(file, "application/json");
        });
    }
}
