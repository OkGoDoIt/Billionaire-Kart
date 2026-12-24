using System.Globalization;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Desk;

/// <summary>Saves one setting. What cannot be taken is said beside its field, with everything that was typed still there.</summary>
public static partial class SettingsActs
{
    static readonly CultureInfo Us = CultureInfo.InvariantCulture;
    public static void Add() => Acts.Add("setting", SaveAsync);

    static async Task<Done> SaveAsync(Act a)
    {
        if (a["id"] is not { } id || !SettingDef.ByKey.TryGetValue(id, out var s)) return Done.No("This setting is not here any more.");
        var service = a.Get<SettingsService>(); var was = s.Normalize(service.ValueOf(id)).Value ?? service.ValueOf(id); var page = $"/admin/settings/all/{id}";
        Done No(string field, string why, string? agree = null) => new("") { GoTo = page, Wrong = new(id, field, why, Typed(a), agree) };

        // "raw" is a value as it is stored: from Undo, and from the button that puts it back
        var (raw, field, wrong) = a.Form.ContainsKey("raw") ? (a.Form["raw"].ToString(), "value", null) : Read(s, a, service.ValueOf(id));
        if (wrong != null) return No(field, wrong);
        var (value, error) = s.Normalize(raw); if (error != null) return No(field, Friendly(s, error));
        if (value == was) return Done.No($"Nothing changed: {s.Label} was {Low(s, was)} already.");
        if (Loses(a.Book, s, value!) is { } loss && a["agree"] != value) return No("value", loss, value);
        var errors = await service.SaveAsync(new Dictionary<string, string> { [id] = value! }, CancellationToken.None); if (errors.Count > 0) return No(field, errors.Values.First());

        var said = s.Kind is SettingKind.Integer or SettingKind.Number or SettingKind.Choice or SettingKind.TimeZone or SettingKind.List ? $"{s.Label}: {Low(s, value!)}. It was {Low(s, was)}." : $"Saved: {s.Label}.";
        return new(said, new Undo("setting", new() { ["id"] = id, ["raw"] = was, ["agree"] = was })) { Light = !id.StartsWith("Problem", StringComparison.Ordinal) && s.Kind != SettingKind.TimeZone };
    }
    static string Low(SettingDef s, string v) => SettingsPlace.Said(s, v) is var t && s.Kind == SettingKind.List || s.Zero == t ? Say.Low(t) : t;
    static Dictionary<string, string> Typed(Act a) => a.Form.Where(f => f.Key is "value" || f.Key.Contains(':')).ToDictionary(f => f.Key, f => f.Value.ToString());

    /// <summary>The fields of its form as one value to store, or which of them is wrong and why.</summary>
    static (string Raw, string Field, string? Wrong) Read(SettingDef s, Act a, string now)
    {
        IEnumerable<string> Named(string start) => a.Form.Keys.Where(k => k.StartsWith(start, StringComparison.Ordinal)).Select(k => k[start.Length..]);
        switch (s.Kind)
        {
            case SettingKind.Integer or SettingKind.Number:
                var (n, why) = Number(a["value"] ?? "", s.Unit); return (n, "value", why);
            case SettingKind.Choice or SettingKind.TimeZone:
                return (a["value"] ?? "", "value", null);
            case SettingKind.List:
                // in the game's own order, whatever order the boxes came in
                var on = Named("on:").ToHashSet(); var list = SettingDef.SplitList(s.Default).Union(SettingDef.SplitList(now)).Where(on.Contains).ToList(); int least = s.Key == "Racers" ? 8 : 1;
                return (string.Join(", ", list), "value", list.Count >= least ? null : least == 1 ? "Choose at least one." : $"Choose at least {least}, so that every kart in a race has a driver.");
            case SettingKind.Map:
                var cups = SettingDef.ParseMap(now, out _); var lines = new List<string>();
                foreach (var (cup, was) in cups)
                {
                    var four = was.Select((t, i) => a[$"cup:{cup}:{i}"] ?? t).ToList();
                    if (four.GroupBy(t => t).FirstOrDefault(g => g.Count() > 1) is { } twice) return ("", $"cup:{cup}:{four.LastIndexOf(twice.Key)}", $"{Names.Track(twice.Key)} is in the {Names.Cup(cup)} twice.");
                    lines.Add($"{cup}: {string.Join(", ", four)}");
                }
                return (string.Join('\n', lines), "value", null);
            case SettingKind.TrackSeconds:
                var map = SettingDef.ParseMap(now, out _).ToDictionary(x => x.Key, x => x.Value[0]);
                foreach (var track in Named("track:").Where(SettingDef.IsId))
                {
                    var typed = a["track:" + track]?.Trim() ?? ""; if (typed.Length == 0) { map.Remove(track); continue; }
                    var (v, bad) = Clock().Match(typed) is { Success: true } m ? ((60 * int.Parse(m.Groups[1].Value, Us) + decimal.Parse(m.Groups[2].Value, Us)).ToString(Us), null) : Number(typed, "s"); if (bad == null && (!double.TryParse(v, NumberStyles.Float, Us, out var x) || x is < 0 or > 3600)) bad = "Enter a time, such as 1:52.0.";
                    if (bad != null) return ("", "track:" + track, $"{Names.Track(track)}: {Say.Low(bad)}");
                    map[track] = v;
                }
                // in the game's own order, so that the same numbers are the same value
                return (string.Join('\n', SettingDef.AllTracks.Union(map.Keys).Where(map.ContainsKey).Select(t => $"{t}: {map[t]}")), "value", null);
            default: throw new ArgumentOutOfRangeException(nameof(s));
        }
    }

    [GeneratedRegex(@"^-?\d{1,3}(,\d{3})+(\.\d+)?$")] private static partial Regex Grouped();
    [GeneratedRegex(@"^(\d{1,2}):([0-5]\d(?:\.\d+)?)$")] private static partial Regex Clock();
    /// <summary>A number as people write them: "1,000", "$500", "30 seconds". A comma that is not between thousands could mean either, so it is asked about.</summary>
    static (string Value, string? Wrong) Number(string typed, string unit)
    {
        var t = typed.Trim().TrimStart('$').Trim();
        foreach (var end in new[] { unit, unit.TrimEnd('s'), "%", "s" }) if (end.Length > 0 && t.EndsWith(end, StringComparison.OrdinalIgnoreCase)) { t = t[..^end.Length].Trim(); break; }
        if (t.Length == 0) return ("", "Enter a number."); if (Grouped().IsMatch(t)) t = t.Replace(",", "");
        if (t.Contains(',')) return ("", "Write it with a dot, such as 1.5."); return (t, null);
    }
    /// <summary>The same limits with their thousands parted.</summary>
    static string Friendly(SettingDef s, string error) => error.StartsWith("Enter a number from", StringComparison.Ordinal) ? $"Enter a number from {s.Min.ToString("#,0.###", Us)} to {s.Max.ToString("#,0.###", Us)}." : error;

    /// <summary>What a shorter time would delete for good. The button then says so.</summary>
    static string? Loses(DeskBook b, SettingDef s, string value)
    {
        if (s.Key is not ("AnalyticsKeepDays" or "ShareKeepDays" or "ProblemKeepDays") || !int.TryParse(value, out int days)) return null;
        var old = DeskClock.Now.AddDays(-days);
        var (n, one) = s.Key switch { "AnalyticsKeepDays" => (b.Visits.Count(v => v.Last < old), "visit"), "ShareKeepDays" => (b.Shares.Count(x => x.At < old), "shared result"), _ => (b.Reports.Count(r => r.At < old), "report") };
        return n == 0 ? null : $"{Say.Many(n, one)} from before {Say.Date(old)} would be deleted for good.";
    }
}
