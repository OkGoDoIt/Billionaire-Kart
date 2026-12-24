using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// Two people in the statistics who may be one: what speaks for it, and how much. Never acted on by itself, because all of
/// it can be true of two friends with the same phone on the same Wi-Fi. The admin says yes or no, and is not asked again.
/// Nothing is suggested about two who were in a room together or played at the same moment, or whom the admin told apart.
/// People travel, so where two devices were last does not tell them apart once they have shared a place, a carrier, or a
/// link. Being in two places within a time that nobody could travel does.
/// </summary>
/// <param name="A">The browser or app they were last seen in, as of <paramref name="B"/>.</param>
/// <param name="Reasons">What speaks for it, each a sentence without its end, the strongest first.</param>
public sealed partial record Likeness(Guid A, Guid B, int Score, IReadOnlyList<string> Reasons)
{
    /// <summary>One device was seen to go from one to the other: one of them ended where the other began, on the same small network or by the same
    /// friend's link. Only this is worth a question. All else is as true of two friends with the same phone.</summary>
    public bool Strong { get; init; }
    /// <summary>Enough to suggest. Two different devices in one home never get there: that is as likely two people as one.</summary>
    const int Enough = 5;
    /// <summary>With more people than this on one provider in one city, being there together says nothing.</summary>
    const int Crowd = 25;

    sealed class Row
    {
        public Guid Visitor { get; set; } public DateTimeOffset At { get; set; } public DateTimeOffset Last { get; set; } public int Active { get; set; } public string? Country { get; set; } public string? City { get; set; } public string? Provider { get; set; }
        public string? Model { get; set; } public string? System { get; set; } public string? Browser { get; set; } public bool Standalone { get; set; } public string? Screen { get; set; } public string? Dpr { get; set; } public string? Gpu { get; set; } public string? Tz { get; set; } public string? Lang { get; set; } public string? Via { get; set; } public string? Hw { get; set; } public string? Cores { get; set; } public string? Kind { get; set; } public string? View { get; set; } public string? Connection { get; set; } public double? Lat { get; set; } public double? Long { get; set; }
        /// <summary>Hours ahead of UTC on the device's clock, by the name of its time zone.</summary>
        public double? Ahead;
    }
    sealed record Visited(Node Who, List<Row> Visits, Row Device, HashSet<(string?, string?, string?)> Places, HashSet<string> Via)
    {
        // read out once, as everybody is compared with hundreds of others
        public string? Screen { get; } = Likeness.Screen(Device);
        public string Family { get; } = Likeness.Family(Device);
        public string? Gpu { get; } = Likeness.Gpu(Device);
        public (string?, string?)[] Cities { get; } = [.. Places.Select(p => (p.Item1, p.Item2)).Distinct()];
        /// <summary>The phone carriers they were on: whose network it is, and not where the phone is.</summary>
        public string[] Carriers { get; } = [.. Visits.Where(Roams).Select(r => r.Provider).OfType<string>().Distinct()];
    }

    [GeneratedRegex(@"Apple M\d\w*(?: (?:Pro|Max|Ultra))?|GeForce[^,)]*|Radeon[^,)]*|Adreno[^,)]*|Mali[^,)]*|Intel[^,)]*Graphics[^,)]*")]
    private static partial Regex Chip();
    [GeneratedRegex(@"\s*\((?:TM|R)\)", RegexOptions.IgnoreCase)]
    private static partial Regex Mark();
    /// <summary>What a Windows browser says after the chip's name: which driver draws, and with which shaders.</summary>
    [GeneratedRegex(@"\s+(?:Direct3D|OpenGL|Vulkan|vs_|ps_|\(0x).*$")]
    private static partial Regex Driver();
    /// <summary>The screen whichever way it is held: "402x874@3".</summary>
    static string? Screen(Row r)
    {
        if (r.Screen == null) return null;
        using var doc = JsonDocument.Parse($"{{\"screen\":{r.Screen},\"view\":{r.View ?? "null"},\"dpr\":{r.Dpr ?? "1"}}}");
        return Devices.Screen(doc.RootElement);
    }
    /// <summary>On a phone carrier's network, whose addresses can be placed cities away (a phone in one state can show as a town in the next).</summary>
    static bool Roams(Row r) => r.Connection?.StartsWith("cellular", StringComparison.Ordinal) == true;
    /// <summary>A graphics chip that names itself. "Apple GPU" is every iPhone and Mac in Safari.</summary>
    static string? Gpu(Row r) => Gpu(r.Gpu);
    /// <summary>"Adreno 830" from "ANGLE (Qualcomm, Adreno (TM) 830, OpenGL ES 3.2)".</summary>
    internal static string? Gpu(string? said) => said != null && Chip().Match(Mark().Replace(said, "")) is { Success: true } m ? Driver().Replace(m.Value, "").Trim() : null;
    static string Family(Row r) => r.System?.Split(' ')[0] switch { "iPadOS" => "iPadOS", "iOS" => "iOS", "macOS" => "macOS", { Length: > 0 } s when char.IsLetter(s[0]) => s, _ => "" };
    /// <summary>An Apple computer's own id ("Mac17,9") means nothing to a reader, and an iPhone that can be one of four is an iPhone.</summary>
    static string Device(Row r) => r.Model!.StartsWith("Apple Mac", StringComparison.Ordinal) ? "Mac" : r.Model.Contains(" or ", StringComparison.Ordinal) ? r.Model.Split(' ')[0] : r.Model;
    static string Where(Row r) => r.Browser == "app" ? "the app" : r.Standalone ? "the installed game" : r.Browser switch { "chrome" => "Chrome", "safari" => "Safari", "firefox" => "Firefox", "edge" => "Edge", "inapp" => "a browser inside another app", _ => "a browser" };

    static async Task<List<Visited>> Read(KartDb db, Network net)
    {
        // Device details from an app are for diagnostics, never for inferring who is playing.
        // Filter before grouping so even one app visit cannot contribute to a browser profile.
        var rows = await Network.Ask<Row>(db, """
            SELECT visitor_id AS "Visitor", started_at AS "At", last_seen_at AS "Last", active_seconds AS "Active", country AS "Country", city AS "City", provider AS "Provider", model AS "Model", system AS "System", browser AS "Browser", standalone AS "Standalone",
                   context->>'screen' AS "Screen", context->>'dpr' AS "Dpr", context->>'gpu' AS "Gpu", context->>'tz' AS "Tz", context->>'lang' AS "Lang", nullif(context->>'via', '') AS "Via", context->'hw'->>'model' AS "Hw", context->>'cores' AS "Cores", device AS "Kind", context->>'view' AS "View", connection AS "Connection", latitude AS "Lat", longitude AS "Long"
            FROM visits
            WHERE browser IS DISTINCT FROM 'app' AND context->>'app' IS NULL AND context->>'edition' IS DISTINCT FROM 'store'
            ORDER BY started_at DESC LIMIT 20000
            """).ToListAsync();
        foreach (var r in rows) if (r.Tz != null && TimeZoneInfo.TryFindSystemTimeZoneById(r.Tz, out var zone)) r.Ahead = zone.GetUtcOffset(r.At).TotalHours;
        return rows.GroupBy(r => r.Visitor).Where(g => net.Of(g.Key) != null).Select(g =>
        {
            var all = g.ToList();
            // what each of its visits said about the device, put together: an older one may not have said everything
            string? First(Func<Row, string?> f) => all.Select(f).FirstOrDefault(x => !string.IsNullOrEmpty(x));
            var device = new Row { Model = First(r => r.Model), System = First(r => r.System), Browser = all[0].Browser, Standalone = all[0].Standalone, Screen = First(r => r.Screen), View = all.FirstOrDefault(r => r.Screen != null)?.View, Dpr = First(r => r.Dpr), Gpu = First(r => Gpu(r) != null ? r.Gpu : null), Tz = First(r => r.Tz), Lang = First(r => r.Lang), Hw = First(r => r.Hw), Cores = First(r => r.Cores), Kind = First(r => r.Kind) };
            return new Visited(net.Of(g.Key)!, all, device, all.Where(r => r.City != null).Select(r => (r.Country, r.City, r.Provider)).ToHashSet(), all.Select(r => r.Via).OfType<string>().ToHashSet());
        }).ToList();
    }

    /// <summary>One person cannot have made both: the two are further apart than an airliner flies in the time between them. An address can
    /// be placed a few towns away, and a carrier's anywhere, so near is no evidence; a device's own clock is, at an hour for each time zone.</summary>
    static bool TooFar(Row v, Row w)
    {
        double hours = Math.Max(0, (v.At > w.At ? v.At - w.Last : w.At - v.Last).TotalHours);
        if (hours > 24) return false;
        if (v.Tz != w.Tz && v.Ahead is { } a && w.Ahead is { } b && Math.Min(Math.Abs(a - b), 24 - Math.Abs(a - b)) is >= 1 and var zones && hours < zones) return true;
        if (Roams(v) || Roams(w) || v is not { Lat: { } lat1, Long: { } long1 } || w is not { Lat: { } lat2, Long: { } long2 }) return false;
        static double Rad(double d) => d * Math.PI / 180;
        double h = Math.Pow(Math.Sin(Rad(lat2 - lat1) / 2), 2) + Math.Cos(Rad(lat1)) * Math.Cos(Rad(lat2)) * Math.Pow(Math.Sin(Rad(long2 - long1) / 2), 2), km = 2 * 6371 * Math.Asin(Math.Sqrt(Math.Min(1, h)));
        return km > 300 && hours < km / 900;
    }

    static (int Score, bool Strong, List<string> Reasons)? Compare(Visited a, Visited b, Func<(string?, string?, string?), int> around)
    {
        var (x, y) = (a.Device, b.Device);
        // another device, as most are: this comes first, as it takes the least
        if (a.Family != b.Family && a.Family != "" && b.Family != "" || x.Hw != null && y.Hw != null && x.Hw != y.Hw || a.Gpu != null && b.Gpu != null && a.Gpu != b.Gpu) return null;
        foreach (var v in a.Visits) foreach (var w in b.Visits)
        {
            // played at the same moment: two people, or one with two devices in hand, which no one can tell
            if (v.Active > 20 && w.Active > 20 && (v.Last < w.Last ? v.Last : w.Last) - (v.At > w.At ? v.At : w.At) > TimeSpan.FromSeconds(45)) return null;
            if (TooFar(v, w)) return null;
        }

        // the place they share where the fewest others play
        (string?, string? City, string?)? place = null; int near = 0;
        foreach (var p in a.Places) if (p.Item3 != null && b.Places.Contains(p) && around(p) is var n && (place == null || n < near)) (place, near) = (p, n);
        bool shared = place != null && near <= Crowd, link = a.Via.Overlaps(b.Via);
        string? city = a.Cities.FirstOrDefault(c => Array.IndexOf(b.Cities, c) >= 0).Item2, carrier = a.Carriers.FirstOrDefault(c => Array.IndexOf(b.Carriers, c) >= 0);
        // Elsewhere: somebody else, or the same one on a journey. Only what they share speaks for the second. Half a country shares a
        // carrier, so that keeps the question open and counts for nothing: something else has to answer it.
        bool zones = x.Tz != null && y.Tz != null && x.Tz != y.Tz, elsewhere = zones || city == null && a.Places.Count > 0 && b.Places.Count > 0 && !a.Visits.Any(Roams) && !b.Visits.Any(Roams);
        if (elsewhere && !shared && carrier == null && !link) return null;
        // one ends where the other begins
        var least = TimeSpan.FromMinutes(15); Row? from = null, to = null;
        foreach (var v in a.Visits) foreach (var w in b.Visits)
        {
            var (first, then) = v.At > w.At ? (w, v) : (v, w);
            if (then.At - first.Last is var gap && gap > TimeSpan.FromMinutes(-2) && gap < least) (least, from, to) = (gap, first, then);
        }

        bool system = x.System != null && x.System == y.System && x.System.Any(char.IsDigit), chip = a.Gpu != null && a.Gpu == b.Gpu, town = place == null && city != null, phones = place == null && city == null && carrier != null;
        int score = 3 + (system ? 1 : 0) + (chip ? 1 : 0) + (shared ? near <= 4 ? 3 : 2 : 0) + (town || phones && !zones ? 1 : 0) - (elsewhere ? 1 : 0) + (link ? 2 : 0) + (from != null ? 2 : 0);
        if (score < Enough) return null;

        string said = new[] { x, y }.Where(r => r.Model != null).OrderByDescending(r => r.Hw != null).Select(Device).FirstOrDefault() ?? "device";
        var why = new List<string>();
        if (from != null) { int m = Math.Max(0, (int)least.TotalMinutes); string left = Where(from), opened = Where(to!); why.Add($"One left {left}, and the other opened {(left == opened ? "it" : opened)} {(m == 0 ? "within a minute" : m == 1 ? "a minute later" : $"{m} minutes later")}"); }
        if (link) why.Add("Both came by the very same link");
        if (shared) why.Add($"Both have the same internet provider in {place!.Value.City}{(near <= 2 ? ", where nobody else plays" : near <= 4 ? $", where only {near} people play" : "")}");
        if (town) why.Add($"Both are in {city}");
        if (phones) why.Add($"Both are on {carrier}");
        why.Add($"Both look like the same {said}{(system ? $", on {x.System}" : "")}{(chip ? $", with the same {a.Gpu} chip" : "")}");
        if (elsewhere) why.Add(zones ? "They were last seen in different time zones" : "They were never seen in the same city");
        return (score, from != null && !elsewhere && (system || chip) && (shared || link), why);
    }

    /// <summary>The likeliest pairs first.</summary>
    public static async Task<List<Likeness>> Best(KartDb db, Network net, int most)
    {
        var all = await Read(db, net);
        var apart = (await db.PersonLinks.AsNoTracking().Where(l => !l.Same).ToListAsync()).SelectMany(l => net.Of(l.A) is { } x && net.Of(l.B) is { } y ? new[] { (x, y), (y, x) } : []).ToHashSet();
        var crowd = all.SelectMany(v => v.Places.Select(p => (p, v.Who))).GroupBy(x => x.p, x => x.Who).ToDictionary(g => g.Key, g => g.Distinct().Count());
        var found = new Dictionary<(Node A, Node B), (int Score, bool Strong, List<string> Reasons)>();
        foreach (var alike in all.Where(v => v.Screen != null).GroupBy(v => v.Screen))
        {
            var them = alike.Take(400).ToList();
            for (int i = 0; i < them.Count; i++) for (int j = i + 1; j < them.Count; j++)
            {
                var (a, b) = (them[i], them[j]);
                if (a.Who == b.Who || apart.Contains((a.Who, b.Who)) || net.Between(a.Who, b.Who) is { } t && (t.Together || t.PublicRaces > 0)) continue;
                if (Compare(a, b, p => crowd.GetValueOrDefault(p)) is not { } c) continue;
                var key = a.Who.Id.CompareTo(b.Who.Id) < 0 ? (a.Who, b.Who) : (b.Who, a.Who);
                if (!found.TryGetValue(key, out var was) || was.Score < c.Score) found[key] = c;
            }
        }
        return found.OrderByDescending(l => l.Value.Score).ThenByDescending(l => l.Key.A.Last > l.Key.B.Last ? l.Key.A.Last : l.Key.B.Last).Take(most)
            .Select(l => new Likeness(l.Key.A.Visitor, l.Key.B.Visitor, l.Value.Score, l.Value.Reasons) { Strong = l.Value.Strong }).ToList();
    }
}
