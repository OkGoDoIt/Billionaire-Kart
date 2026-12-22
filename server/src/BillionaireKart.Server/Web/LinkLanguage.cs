using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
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

    // Match src/i18n/handles.js for generated names. Never parse a typed
    // private-room name, even when it happens to match a preset.
    public string Handle(int id, int number)
    {
        var title = Handles.Title(id) ?? "Racer";
        if (id < Handles.TitleCount)
            title = words.GetValueOrDefault("@title " + title, title);
        else if (title.Split(' ', 2) is [var first, var last])
            title = Text("{first} {last}")
                .Replace("{first}", words.GetValueOrDefault("@first " + first, first))
                .Replace("{last}", words.GetValueOrDefault("@last " + last, last));
        return $"{title} #{number}";
    }

    static readonly LinkLanguage English = new("en", []);
    static readonly Dictionary<string, LinkLanguage> Locales = Load();

    static Dictionary<string, LinkLanguage> Load()
    {
        var locales = new Dictionary<string, LinkLanguage>(StringComparer.OrdinalIgnoreCase) { ["en"] = English };
        var assembly = typeof(LinkLanguage).Assembly;
        var catalogs = assembly.GetManifestResourceNames().Where(n => n.StartsWith("i18n/"))
            .GroupBy(file => file.Replace('\\', '/').Split('/')[1]);
        foreach (var catalog in catalogs)
        {
            var entries = new Dictionary<string, string>();
            foreach (var file in catalog)
            {
                using var stream = assembly.GetManifestResourceStream(file)!;
                foreach (var (key, value) in JsonSerializer.Deserialize<Dictionary<string, string>>(stream)!)
                    entries.Add(key, value);
            }
            locales.Add(catalog.Key, new LinkLanguage(catalog.Key, entries));
        }
        return locales;
    }

    static LinkLanguage? Match(string? tag)
    {
        if (string.IsNullOrEmpty(tag) || tag.Length > 100) return null;
        if (Locales.TryGetValue(tag, out var exact)) return exact;
        string[] parts = tag.ToLowerInvariant().Split('-');
        return parts[0] switch
        {
            "zh" => Locales.GetValueOrDefault(parts.ElementAtOrDefault(1) is "hant" or "tw" or "hk" or "mo" ? "zh-Hant" : "zh-Hans"),
            "pt" => Locales.GetValueOrDefault("pt-BR"),
            _ => Locales.GetValueOrDefault(parts[0])
        };
    }

    // A supported language, optional script and region, and one Unicode locale
    // extension. Keep the client's 100-character limit and exclude private use.
    [GeneratedRegex(@"\A([A-Za-z]{2}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?)(?:-[uU](?:-([A-Za-z0-9]{2,8}))+)?\z")]
    private static partial Regex LanguageTag();

    [GeneratedRegex(@"\A[a-z]{2}[a-z0-9]{1,4}\z")]
    private static partial Regex RegionOverride();

    static bool ValidChoice(string tag)
    {
        var match = LanguageTag().Match(tag);
        if (!match.Success || Match(match.Groups[1].Value) == null) return false;
        var fields = match.Groups[2].Captures;
        if (fields.Count == 0) return true;

        // UTS #35: distinct attributes, then distinct two-character keys with
        // zero or more type subtags. Only the speed preferences need interpretation.
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int i = 0;
        while (i < fields.Count && fields[i].Length > 2)
            if (!seen.Add(fields[i++].Value)) return false;
        while (i < fields.Count)
        {
            var key = fields[i++].Value.ToLowerInvariant();
            if (!char.IsAsciiLetter(key[1]) || !seen.Add(key)) return false;
            int start = i;
            while (i < fields.Count && fields[i].Length > 2) i++;
            if (key is "ms" or "rg")
            {
                if (i != start + 1) return false;
                var type = fields[start].Value.ToLowerInvariant();
                if (key == "ms" && type is not ("metric" or "ussystem" or "uksystem")) return false;
                if (key == "rg" && !RegionOverride().IsMatch(type)) return false;
            }
        }
        return true;
    }

    static string? Choice(HttpRequest request, string key)
    {
        if (request.Query[key] is not { Count: 1 } choice || choice[0] is not { Length: > 0 and <= 100 } value)
            return null;
        var tag = value.Replace('_', '-');
        return tag == "auto" || ValidChoice(tag) ? tag : null;
    }

    // Never forward a sender's preview hint or browser headers.
    public static string ForwardChoice(HttpRequest request, string destination) =>
        Choice(request, "lang") is { } tag ? QueryHelpers.AddQueryString(destination, "lang", tag) : destination;

    public static LinkLanguage For(HttpRequest request)
    {
        var preview = Match(Choice(request, "hl")) ?? Match(Choice(request, "lang"));
        if (preview != null) return preview;
        var preferences = request.GetTypedHeaders().AcceptLanguage;
        if (preferences != null)
            foreach (var entry in preferences.Where(a => a.Quality != 0).OrderByDescending(a => a.Quality ?? 1))
                if (Match(entry.Value.Value) is { } match) return match;
        return English;
    }
}
