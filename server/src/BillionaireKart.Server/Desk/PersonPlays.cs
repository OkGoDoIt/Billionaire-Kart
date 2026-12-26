using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>On somebody's page: what they play on, with the version of the app, and how they play, each choice as one bar in parts.</summary>
public static partial class PersonPage
{
    // ---- what they play on ----
    [GeneratedRegex(@"^(.+?) (\d\S*)(?: \((\d+)\))?$")]
    private static partial Regex VersionOf();
    /// <summary>"1.0.0 (3140)": the version, and the number of its build.</summary>
    static string? Number(string? version) => version == null ? null : VersionOf().Match(version) is { Success: true } m ? version[(m.Groups[1].Length + 1)..] : version;
    static (Version, int)? Rank(string? version) => version != null && VersionOf().Match(version) is { Success: true } m && Version.TryParse(m.Groups[2].Value, out var v) ? (v, int.TryParse(m.Groups[3].Value, NumberStyles.None, CultureInfo.InvariantCulture, out int build) ? build : 0) : null;
    /// <summary>The newest version of the same app from the same place that anybody has been seen with.</summary>
    static string? Newest(DeskBook b, Visit v) => b.Keep("newest-versions", () => b.Visits.Where(x => Rank(x.Version) != null).GroupBy(x => (x.Edition, x.Beta)).ToDictionary(g => g.Key, g => g.MaxBy(x => Rank(x.Version))!.Version)).GetValueOrDefault((v.Edition, v.Beta));
    static double? Usually(IEnumerable<double?> all) { var x = all.OfType<double>().Order().ToList(); return x.Count == 0 ? null : x[x.Count / 2]; }

    static Markup PlaysOn(Screen d, Person p)
    {
        const int Most = 3; var all = p.Devices.Where(x => x.Visits > 0).ToList(); if (all.Count == 0) return Markup.Empty;
        Markup One(Device x)
        {
            var visits = p.Visits.Where(v => v.Visitor == x.Visitor && v.Opened).ToList(); var v = visits[^1]; var newest = Newest(d.Book, v); bool older = Rank(v.Version) is { } mine && Rank(newest) is { } top && mine.CompareTo(top) < 0;
            var app = v.App == "our app" ? Markup.Of($"Our app{(Number(v.Version) is { } n ? " " + n : "")}{(v.Beta ? ", from TestFlight" : "")}{(older ? $", and {Number(newest)} is out" : "")}") : Markup.Of($"{Say.Cap(InApp(x.App))}");
            var release = v.Release is { } r ? Markup.Of($"<a class=\"lk\" href=\"{d.To(r)}\">{r.Name}</a>{(r.Live ? ", live now" : "")}") : null;
            var fps = Usually(visits.SelectMany(y => y.Races).Select(y => y.Fps)); var load = Usually(visits.Select(y => y.Load));
            var runs = string.Join(", ", new[] { fps is double f ? $"{Say.Num(Math.Round(f))} frames a second" : null, load is double l ? $"loads in {l.ToString("0.0", CultureInfo.InvariantCulture)} s" : null, v.Quality is { } q ? $"{q} picture quality" : null }.OfType<string>());
            return Markup.Of($"<div class=\"on-d\">{Glyphs.Of(d.Book, "model", x.Label)}<div><p class=\"big\"><a class=\"hv\" href=\"{d.ToDevice(x.Label)}\"><b>{x.Label}</b></a>{(x.System != null ? $", {x.System}" : "")}</p><p>{app}</p><p class=\"m s\">{(release != null ? Markup.Of($"Game release of {release}") : null)}{(release != null && runs.Length > 0 ? Markup.Raw("<br>") : null)}{Say.Cap(runs)}</p></div></div>");
        }
        return Markup.Of($"{all.Take(Most).Select(One)}{(all.Count > Most ? Markup.Of($"<p class=\"m s\">{Say.Cap(Say.Word(all.Count - Most))} more below, in {(p.You ? "Your browsers and apps" : "Devices")}</p>") : null)}");
    }
    /// <summary>The version that a browser or app of theirs has now, and the ones it had before.</summary>
    static string Versions(Person p, Device x)
    {
        var all = p.Visits.Where(v => v.Visitor == x.Visitor).Select(v => Number(v.Version)).OfType<string>().Reverse().Distinct().ToList(); if (all.Count == 0) return "";
        return all[0] + (all.Count == 1 ? "" : $", before that {Say.List(all.Count > 4 ? [.. all.Skip(1).Take(3), $"{Say.Num(all.Count - 4)} more"] : all.Skip(1))}");
    }

    // ---- how they play ----
    static readonly (string Key, bool Is, string Said)[] Settings = [("auto_go", true, "automatic accelerate"), ("tilt", true, "tilt to steer"), ("smart_steer", true, "smart steering"), ("flick", true, "flick to trick"), ("auto_trick", true, "automatic tricks"), ("shake", false, "no screen shake"), ("map", false, "no map")];
    /// <summary>"Smart steering and flick to trick, held upright": what is not as the game comes, and how a phone was held.</summary>
    static string? Set(string? props)
    {
        if (props == null) return null; using var doc = JsonDocument.Parse(props); if (doc.RootElement.ValueKind != JsonValueKind.Object || !doc.RootElement.TryGetProperty("settings", out var s) || s.ValueKind != JsonValueKind.Object) return null;
        bool Is(string key, bool value) => s.TryGetProperty(key, out var v) && v.ValueKind == (value ? JsonValueKind.True : JsonValueKind.False); bool touch = s.TryGetProperty("steering", out var t) && t.ValueKind == JsonValueKind.String;
        List<string> all = [.. Settings.Where(x => Is(x.Key, x.Is)).Select(x => x.Said)]; var held = !touch ? "" : Is("portrait", true) ? "held upright" : Is("portrait", false) ? "held sideways" : "";
        return all.Count == 0 && held.Length == 0 ? null : Say.Cap(all.Count == 0 ? held : Say.List(all) + (held.Length > 0 ? ", " + held : "")) + ",";
    }
    static readonly (string Dim, string Name)[] Choices = [("steering", "Touch steering"), ("controls", "Controls"), ("racer", "Racer"), ("cc", "Engine class"), ("skill", "AI racers"), ("mode", "Mode"), ("online", "Online or not"), ("tv", "On a TV")];
    /// <summary>What they chose for their races, the most frequent first. A choice they always make the same is one word, and only what differs has a bar.</summary>
    static Markup HowTheyPlay(Screen d, Person p)
    {
        const int Most = 4; if (p.Races.Count < 2) return Markup.Empty; var rows = new List<Markup>();
        foreach (var (key, name) in Choices)
        {
            var dim = Dims.All[key]; var known = p.Races.SelectMany(r => Dims.Values(dim, r)).ToList(); if (known.Count == 0) continue; var by = known.CountBy(x => x).OrderByDescending(x => x.Value).ThenBy(x => x.Key, StringComparer.Ordinal).ToList();
            // that nobody plays on a TV, and that a race is a race, goes without saying
            if (by.Count == 1 && (key is "tv" && by[0].Key == "no" || key is "mode" && by[0].Key == "race")) continue;
            Markup Value(string v) => Markup.Of($"<a class=\"hv\" href=\"{RacesOf(d, p).With(key, v)}\">{dim.Label(d.Book, v)}</a>");
            if (by.Count == 1) { rows.Add(Markup.Of($"<div class=\"hab\"><dt>{name}</dt><dd>{(key == "racer" ? Glyphs.Of(d.Book, key, by[0].Key) : null)}{Value(by[0].Key)} <span class=\"m\">{(known.Count == 2 ? "both times" : "every time")}</span></dd></div>")); continue; }
            var top = by.Take(by.Count > Most + 1 ? Most : Most + 1).ToList(); int others = known.Count - top.Sum(x => x.Value);
            Markup Paint(string v) => key == "racer" && Names.Paint(v) is { } c ? Markup.Of($";--h:{c}") : Markup.Empty;
            rows.Add(Markup.Of($"<div class=\"hab\"><dt>{name}</dt><dd><span class=\"hab-b\" aria-hidden=\"true\">{top.Select((x, i) => Markup.Of($"<i class=\"p{i}\" style=\"flex:{x.Value}{Paint(x.Key)}\"></i>"))}{(others > 0 ? Markup.Of($"<i class=\"p9\" style=\"flex:{others}\"></i>") : null)}</span><span class=\"hab-v\">{top.Select((x, i) => Markup.Of($"<span><i class=\"dot p{i}\" style=\"{Paint(x.Key)}\"></i>{Value(x.Key)} <b class=\"n\">{Say.Num(x.Value)}</b></span>"))}{(others > 0 ? Markup.Of($"<span class=\"m\"><i class=\"dot p9\"></i>{Say.Num(by.Count - top.Count)} others <b class=\"n\">{Say.Num(others)}</b></span>") : null)}</span></dd></div>"));
        }
        if (Set(d.Ready<More>()?.Settings) is { } set) rows.Add(Markup.Of($"<div class=\"hab\"><dt>Settings</dt><dd>{set} <span class=\"m\">in the latest race</span></dd></div>"));
        return rows.Count == 0 ? Markup.Empty : Markup.Of($"<dl class=\"habs\">{rows}</dl>");
    }
}
