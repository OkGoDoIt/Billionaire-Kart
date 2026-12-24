using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Pages.Admin;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>
/// Two people in the statistics who may be one: what speaks for it, and how much. Never acted on by itself, because all of
/// it can be true of two friends with the same phone on the same Wi-Fi. The admin says yes or no, and is not asked again.
/// Nothing is suggested about two who were in a room together or played at the same moment, or whom the admin told apart.
/// People travel, so where two devices were last does not tell them apart once they have shared a place, a carrier, or a
/// link. Being in two places within a time that nobody could travel does.
/// </summary>
public sealed partial record Likeness(Node A, Node B, int Score, IReadOnlyList<string> Reasons, string OnA, string OnB)
{
    /// <summary>Which of somebody's devices it is about: "Mac, in Chrome, Dec 16".</summary>
    public string On(Node n) => n == A ? OnA : OnB;
    /// <summary>Enough to ask. Two different devices in one home never get there: that is as likely two people as one.</summary>
    const int Enough = 5;
    /// <summary>With more people than this on one provider in one city, being there together says nothing.</summary>
    const int Crowd = 25;
    public string Word => Score >= 8 ? "Very likely" : Score >= 6 ? "Likely" : "Possibly";

    sealed class Row
    {
        public Guid Visitor { get; set; } public DateTimeOffset At { get; set; } public DateTimeOffset Last { get; set; } public int Active { get; set; } public string? Country { get; set; } public string? City { get; set; } public string? Provider { get; set; }
        public string? Model { get; set; } public string? System { get; set; } public string? Browser { get; set; } public bool Standalone { get; set; } public string? Screen { get; set; } public string? Dpr { get; set; } public string? Gpu { get; set; } public string? Tz { get; set; } public string? Lang { get; set; } public string? Via { get; set; } public string? Hw { get; set; } public string? Cores { get; set; } public string? Kind { get; set; } public string? View { get; set; } public string? Connection { get; set; } public double? Lat { get; set; } public double? Long { get; set; }
        /// <summary>Hours ahead of UTC on the device's clock, by the name of its time zone.</summary>
        public double? Ahead;
    }
    sealed record Visited(Node Who, List<Row> Visits, Row Device, HashSet<(string?, string?, string?)> Places, HashSet<string> Via);

    [GeneratedRegex(@"Apple M\d\w*(?: (?:Pro|Max|Ultra))?|GeForce[^,)]*|Radeon[^,)]*|Adreno[^,)]*|Mali[^,)]*|Intel[^,)]*Graphics[^,)]*")]
    private static partial Regex Chip();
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
    static string? Gpu(Row r) => r.Gpu != null && Chip().Match(r.Gpu) is { Success: true } m ? m.Value : null;
    static string Family(Row r) => r.System?.Split(' ')[0] switch { "iPadOS" => "iPadOS", "iOS" => "iOS", "macOS" => "macOS", { Length: > 0 } s when char.IsLetter(s[0]) => s, _ => "" };
    /// <summary>An Apple computer's own id ("Mac17,9") means nothing to a reader.</summary>
    static string Device(Row r) => r.Model is not { } m ? (r.Kind != null ? Dimension.ByKey["device"].NameOf(r.Kind) : "Unknown device") : m.StartsWith("Apple Mac", StringComparison.Ordinal) ? "Mac" : m;
    static string Describe(Visited v) => $"{Device(v.Device)}, {(v.Device.Browser == "app" ? "the app" : v.Device.Standalone ? "the installed game" : Dimension.ByKey["browser"].NameOf(v.Device.Browser ?? ""))}, {Fmt.When(v.Visits[0].Last)}";
    static string Where(Row r) => r.Browser == "app" ? "the app" : r.Standalone ? "the installed game" : "the browser";

    static async Task<List<Visited>> Read(KartDb db, Network net)
    {
        // Device details from an app are for diagnostics, never for inferring who is playing.
        // Filter before grouping so even one app visit cannot contribute to a browser profile.
        var rows = await net.Window.NetworkQuery<Row>(db, """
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

    static (int Score, List<string> Reasons)? Compare(Visited a, Visited b, Func<(string?, string?, string?), int> around)
    {
        var (x, y) = (a.Device, b.Device); var why = new List<string>(); int score = 0;
        // played at the same moment: two people, or one with two devices in hand, which no one can tell
        foreach (var v in a.Visits.Where(v => v.Active > 20)) foreach (var w in b.Visits.Where(w => w.Active > 20)) if ((v.Last < w.Last ? v.Last : w.Last) - (v.At > w.At ? v.At : w.At) > TimeSpan.FromSeconds(45)) return null;
        if (a.Visits.Any(v => b.Visits.Any(w => TooFar(v, w)))) return null;

        bool likeDevice = Screen(x) != null && Screen(x) == Screen(y) && (Family(x) == "" || Family(y) == "" || Family(x) == Family(y)) && !(x.Hw != null && y.Hw != null && x.Hw != y.Hw) && !(Gpu(x) != null && Gpu(y) != null && Gpu(x) != Gpu(y));
        if (!likeDevice) return null;
        score += 3;
        string said = new[] { x, y }.Where(r => r.Model != null).OrderByDescending(r => r.Hw != null).Select(Device).FirstOrDefault() ?? "device";
        if (x.System != null && x.System == y.System && x.System.Any(char.IsDigit)) { score++; why.Add($"Both look like the same {said}, on {x.System}"); } else why.Add($"Both look like the same {said}");
        if (Gpu(x) is { } chip && chip == Gpu(y)) { score++; why.Add($"The same {chip} chip"); }

        var together = a.Places.Where(p => p.Item3 != null && b.Places.Contains(p)).OrderBy(around).ToList();
        bool shared = together.Count > 0 && around(together[0]) <= Crowd, link = a.Via.Overlaps(b.Via);
        string? city = a.Places.Select(p => (p.Item1, p.Item2)).Intersect(b.Places.Select(p => (p.Item1, p.Item2))).FirstOrDefault().Item2;
        // a carrier's addresses say whose network it is, and not where the phone is
        string? carrier = a.Visits.Where(Roams).Select(r => r.Provider).OfType<string>().Intersect(b.Visits.Where(Roams).Select(r => r.Provider).OfType<string>()).FirstOrDefault();
        // Elsewhere: somebody else, or the same one on a journey. Only what they share speaks for the second. Half a country shares a
        // carrier, so that keeps the question open and counts for nothing: something else has to answer it.
        bool zones = x.Tz != null && y.Tz != null && x.Tz != y.Tz, elsewhere = zones || city == null && a.Places.Count > 0 && b.Places.Count > 0 && !a.Visits.Any(Roams) && !b.Visits.Any(Roams);
        if (elsewhere && !shared && carrier == null && !link) return null;
        if (shared)
        {
            int n = around(together[0]);
            score += 2; why.Add($"The same internet provider in {together[0].Item2}"); if (n <= 4) { score++; why.Add(n <= 2 ? "Nobody else plays from there" : $"Only {n} people play from there"); }
        }
        else if (together.Count == 0 && city != null) { score++; why.Add($"Both in {city}"); }
        else if (together.Count == 0 && carrier != null) { if (!zones) score++; why.Add($"Both on {carrier}"); }
        if (elsewhere) { score--; why.Add(zones ? "Last seen in different time zones" : "Never seen in the same city"); }

        if (link) { score += 2; why.Add("Both came by the very same link"); }
        // one ends where the other begins
        var next = (from v in a.Visits from w in b.Visits let gap = v.At > w.At ? v.At - w.Last : w.At - v.Last where gap > TimeSpan.FromMinutes(-2) && gap < TimeSpan.FromMinutes(15) orderby gap select (gap, From: v.At > w.At ? w : v, To: v.At > w.At ? v : w)).FirstOrDefault();
        if (next.From != null) { score += 2; int m = Math.Max(0, (int)next.gap.TotalMinutes); why.Add($"Left {Where(next.From)} and opened {Where(next.To)} {(m == 0 ? "within a minute" : m == 1 ? "a minute later" : $"{m} minutes later")}"); }
        return (score, why);
    }

    /// <summary>Everyone, or only <paramref name="one"/>'s side of it, likeliest first.</summary>
    static async Task<List<Likeness>> Find(KartDb db, Network net, Node? one)
    {
        var all = await Read(db, net);
        var apart = (await db.PersonLinks.AsNoTracking().Where(l => !l.Same).ToListAsync()).SelectMany(l => net.Of(l.A) is { } x && net.Of(l.B) is { } y ? new[] { (x, y), (y, x) } : []).ToHashSet();
        var crowd = all.SelectMany(v => v.Places.Select(p => (p, v.Who))).GroupBy(x => x.p, x => x.Who).ToDictionary(g => g.Key, g => g.Distinct().Count());
        var found = new Dictionary<(Node, Node), Likeness>();
        foreach (var alike in all.Where(v => Screen(v.Device) != null).GroupBy(v => Screen(v.Device)))
        {
            var them = alike.Take(400).ToList();
            for (int i = 0; i < them.Count; i++) for (int j = i + 1; j < them.Count; j++)
            {
                var (a, b) = (them[i], them[j]);
                if (a.Who == b.Who || one != null && a.Who != one && b.Who != one || apart.Contains((a.Who, b.Who)) || net.Between(a.Who, b.Who) is { } t && (t.Together || t.PublicRaces > 0)) continue;
                if (Compare(a, b, p => crowd.GetValueOrDefault(p)) is not { } c || c.Score < Enough) continue;
                var key = a.Who.Id.CompareTo(b.Who.Id) < 0 ? (a.Who, b.Who) : (b.Who, a.Who);
                if (!found.TryGetValue(key, out var was) || was.Score < c.Score) found[key] = key.Item1 == a.Who ? new(a.Who, b.Who, c.Score, c.Reasons, Describe(a), Describe(b)) : new(b.Who, a.Who, c.Score, c.Reasons, Describe(b), Describe(a));
            }
        }
        return found.Values.OrderByDescending(l => l.Score).ThenByDescending(l => l.A.Last > l.B.Last ? l.A.Last : l.B.Last).ToList();
    }

    /// <summary>The likeliest pairs, for the top of the People list.</summary>
    public static async Task<List<Likeness>> Best(KartDb db, Network net, int most) => (await Find(db, net, null)).Take(most).ToList();
    /// <summary>The same for the admin's To do: only those with at least so many points.</summary>
    public static async Task<List<Likeness>> Best(KartDb db, Network net, int points, int most) => (await Find(db, net, null)).Where(l => l.Score >= points).Take(most).ToList();
    public static async Task<List<Likeness>> For(KartDb db, Network net, Node who) => (await Find(db, net, who)).Take(6).ToList();
    public Node Other(Node n) => n == A ? B : A;

    /// <summary>Everyone somebody could be combined with by hand: the ones the admin named first, then those from the same city, then whoever was here last.</summary>
    public static List<(Node Who, string Label)> Choices(Network net, Node me) =>
        net.People.Where(p => p != me).OrderByDescending(p => p.Shown.Mine).ThenByDescending(p => p.City != null && p.City == me.City).ThenByDescending(p => p.Last).Take(300)
            .Select(p => (p, $"{p.Name}{(p.Player == null && !p.Shown.Mine ? " " + Pages.Admin.Who.Code(p.Visitor) : "")}{(p.Device is { } d ? ", " + d : "")}, {Fmt.When(p.Last)}")).ToList();
}
