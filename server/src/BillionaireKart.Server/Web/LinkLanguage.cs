using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.WebUtilities;

namespace BillionaireKart.Server.Web;

/// <summary>The few words a social preview can show before any JavaScript runs.
/// The recipient's game still chooses its own language, independently of the sender.</summary>
internal sealed partial class LinkLanguage(string tag, Dictionary<string, string> words)
{
    public string Tag { get; } = tag;
    public string Text(string source, string? field = null, string? value = null)
    {
        var text = words.GetValueOrDefault(source, source);
        return field == null ? text : text.Replace("{" + field + "}", value, StringComparison.Ordinal);
    }

    static readonly LinkLanguage English = new("en", []);
    static readonly Dictionary<string, LinkLanguage> Locales = Load();

    static Dictionary<string, LinkLanguage> Load()
    {
        var locales = new Dictionary<string, LinkLanguage>(StringComparer.OrdinalIgnoreCase) { ["en"] = English };
        var assembly = typeof(LinkLanguage).Assembly;
        foreach (var file in assembly.GetManifestResourceNames().Where(n => n.StartsWith("i18n/") && n.EndsWith("/links.json")))
        {
            using var stream = assembly.GetManifestResourceStream(file)!;
            var id = file.Split('/')[1];
            locales.Add(id, new LinkLanguage(id, JsonSerializer.Deserialize<Dictionary<string, string>>(stream)!));
        }
        return locales;
    }

    static LinkLanguage? Match(string? tag)
    {
        if (string.IsNullOrEmpty(tag) || tag.Length > 64) return null;
        if (Locales.TryGetValue(tag, out var exact)) return exact;
        string[] parts = tag.ToLowerInvariant().Split('-');
        return parts[0] switch
        {
            "zh" => Locales.GetValueOrDefault(parts.ElementAtOrDefault(1) is "hant" or "tw" or "hk" or "mo" ? "zh-Hant" : "zh-Hans"),
            "pt" => Locales.GetValueOrDefault("pt-BR"),
            _ => Locales.GetValueOrDefault(parts[0])
        };
    }

    // Preserve a requested language, script and region so the game can apply its
    // normal locale matching. Never forward a sender's preview hint or browser headers.
    [GeneratedRegex(@"\A[A-Za-z]{2}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?\z")]
    private static partial Regex LanguageTag();

    public static string ForwardChoice(HttpRequest request, string destination)
    {
        if (request.Query["lang"] is not { Count: 1 } choice || choice[0] is not { Length: > 0 and <= 11 } value)
            return destination;
        var tag = value.Replace('_', '-');
        if (tag != "auto" && (!LanguageTag().IsMatch(tag) || Match(tag) == null)) return destination;
        return QueryHelpers.AddQueryString(destination, "lang", tag);
    }

    public static LinkLanguage For(HttpRequest request)
    {
        if (Match(request.Query["hl"].ToString()) is { } preview) return preview;
        var preferences = request.GetTypedHeaders().AcceptLanguage;
        if (preferences != null)
            foreach (var entry in preferences.Where(a => a.Quality != 0).OrderByDescending(a => a.Quality ?? 1))
                if (Match(entry.Value.Value) is { } match) return match;
        return English;
    }
}
