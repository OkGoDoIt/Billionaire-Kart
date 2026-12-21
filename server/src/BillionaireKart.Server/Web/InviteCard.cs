using System.Collections.Concurrent;
using System.Text;
using SkiaSharp;

namespace BillionaireKart.Server.Web;

/// <summary>
/// The picture on a room's link (Invites.cs): the host's racer in their kart, who invites, and the room's code. Everything but
/// the words is made ahead of time (tools/gen-invites.mjs, which has the same measures); the only thing on it that a player
/// can choose is the name, and that is drawn as letters, at the size that fits.
/// </summary>
public static class InviteCard
{
    const int Left = 56, NameWidth = 690, NameSize = 118;
    static readonly SKColor Ink = new(0x12, 0x14, 0x2b), Gold = new(0xff, 0xd2, 0x3c), Mint = new(0x2e, 0xe6, 0xa6);
    /// <summary>Made when first needed: it is the first thing here that asks for the drawing library itself.</summary>
    static readonly Lazy<SKTypeface> Letters = new(() => SKTypeface.FromStream(Resource("invite/LuckiestGuy.ttf")) ?? throw new InvalidOperationException("The invitation's font cannot be read."));
    static SKTypeface Face => Letters.Value;
    static readonly string[] Racers = [.. typeof(InviteCard).Assembly.GetManifestResourceNames().Where(n => n.StartsWith("invite/") && n.EndsWith(".jpg")).Select(n => n[7..^4]).Order()];
    /// <summary>The last card of each room, about 100 KB each: an app asks for the page and then for its picture, and several apps may ask.</summary>
    static readonly ConcurrentDictionary<string, (string Key, byte[] Jpeg)> Made = new();
    const int MostKept = 64;
    /// <summary>One at a time: the host is small, and races come first.</summary>
    static readonly SemaphoreSlim Drawing = new(1, 1);
    static readonly TimeSpan Patience = TimeSpan.FromSeconds(2);

    static Stream Resource(string name) => typeof(InviteCard).Assembly.GetManifestResourceStream(name)!;

    /// <summary>What a card shows, as a short code for its address: another name or racer is another picture.</summary>
    internal static string Version(string code, string name, string? racer, LinkLanguage language) =>
        Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes($"{code}\n{name}\n{racer}\n{language.Tag}\n{language.Text("WANTS TO RACE YOU")}\n{language.Text("COME AND RACE")}")))[..10];

    /// <summary>The card, drawn once and kept. Null when it cannot be had (the drawing library does not load here, or too many
    /// wait for it): the link then shows the site's own picture.</summary>
    internal static async Task<byte[]?> JpegAsync(string code, string name, string? racer, LinkLanguage language, ILogger log)
    {
        var key = Version(code, name, racer, language);
        byte[]? Kept() => Made.TryGetValue(code, out var last) && last.Key == key ? last.Jpeg : null;
        if (Kept() is { } ready) return ready;
        if (!await Drawing.WaitAsync(Patience)) return null;
        try
        {
            if (Kept() is { } meanwhile) return meanwhile;
            var jpeg = Draw(code, name, racer, language);
            if (Made.Count >= MostKept) Made.Clear();
            Made[code] = (key, jpeg);
            return jpeg;
        }
        catch (Exception e)
        {
            log.LogError(e, "A room's card was not drawn");
            return null;
        }
        finally { Drawing.Release(); }
    }

    static byte[] Draw(string code, string name, string? racer, LinkLanguage language)
    {
        // a host who has not chosen yet, or a racer newer than the pictures: anyone will do, and the same one each time
        if (racer == null || !Racers.Contains(racer)) racer = Racers[code.Sum(c => c) % Racers.Length];
        using var back = SKBitmap.Decode(Resource($"invite/{racer}.jpg"));
        using var surface = SKSurface.Create(new SKImageInfo(back.Width, back.Height));
        var canvas = surface.Canvas;
        canvas.DrawBitmap(back, 0, 0, new SKSamplingOptions());

        var shown = Drawable(name);
        if (shown != null)
        {
            float size = NameSize;
            while (size > 24 && Width(shown, size) > NameWidth) size -= 2;
            Write(canvas, shown, Left, 262, size, SKColors.White, 0.09f);
        }
        // When our display font cannot draw the name, the link's title still
        // carries it. The generic invitation also gets the requested language.
        if (language.Tag == "en")
        {
            if (shown != null) Write(canvas, "WANTS TO RACE YOU", Left, 336, 64, Mint, 0.12f);
            else Write(canvas, "COME AND RACE", Left, 320, 88, SKColors.White, 0.09f);
        }
        else
        {
            // Baked with shaping and fallback fonts in tools/i18n/cards.mjs.
            // Only embedded LinkLanguage tags reach this lookup.
            using var labels = SKBitmap.Decode(Resource($"invite/caption-{language.Tag}.png"));
            int top = shown != null ? 0 : 128;
            var source = SKRect.Create(0, top, labels.Width, 128);
            var target = SKRect.Create(Left - 24, (shown != null ? 319 : 285) - 64, labels.Width, 128);
            canvas.DrawBitmap(labels, source, target, new SKSamplingOptions());
        }
        for (int i = 0; i < code.Length; i++) Write(canvas, code[i..(i + 1)], Left + i * 154 + 68, 402 + 130, 128, Gold, 0.06f, SKTextAlign.Center);

        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Jpeg, 88);
        return data.ToArray();
    }

    static float Width(string text, float size) { using var font = new SKFont(Face, size); return font.MeasureText(text); }

    /// <summary>The part of a name that the game's lettering has (an emoji is left out), or null when that is not the name any more.</summary>
    internal static string? Drawable(string name)
    {
        using var font = new SKFont(Face);
        var sb = new StringBuilder();
        int letters = 0, all = 0;
        foreach (var rune in name.EnumerateRunes())
        {
            bool has = font.GetGlyph(rune.Value) != 0;
            if (Rune.IsLetterOrDigit(rune)) { all++; if (has) letters++; }
            if (has) sb.Append(rune.ToString());
        }
        return letters > 0 && letters == all ? string.Join(' ', sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries)) : null;
    }

    /// <summary>Outlined lettering, as on the result poster (stroked in src/ui/share.js).</summary>
    static void Write(SKCanvas canvas, string text, float x, float y, float size, SKColor fill, float edge, SKTextAlign align = SKTextAlign.Left)
    {
        using var font = new SKFont(Face, size) { Edging = SKFontEdging.Antialias };
        using var paint = new SKPaint { IsAntialias = true, Style = SKPaintStyle.Stroke, StrokeWidth = size * edge * 2, StrokeJoin = SKStrokeJoin.Round, Color = Ink };
        canvas.DrawText(text, x, y, align, font, paint);
        paint.Style = SKPaintStyle.Fill; paint.Color = fill;
        canvas.DrawText(text, x, y, align, font, paint);
    }
}
