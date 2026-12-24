using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>What the search looks through, made ready once for each book.</summary>
static class FinderBook
{
    /// <summary>Everybody, with their name and all else that is known of them as plain words: the same words that narrow the list of people.</summary>
    public static IReadOnlyList<(Person P, string Name, string More)> People(DeskBook b) => b.Keep("find:people", () => (IReadOnlyList<(Person, string, string)>)[.. b.People.Select(p => (p, Plain.Of(Draw.Name(p)), Plain.Of(string.Join("  ",
        new[] { p.Name, p.Now?.City, p.Now?.CountryName, p.Home?.City, p.Came.Label, p.You ? "you me" : null }.Concat(p.Typed).Concat(p.Online.Select(o => o.Name)).Concat(p.Devices.SelectMany(x => new[] { x.Label, x.App, x.System })).Where(x => !string.IsNullOrEmpty(x))))))]);

    /// <summary>Something that several people have in common, and that the list of people can be narrowed to: "in Germany", "on iPhone 13".</summary>
    public sealed record Shared(string Dim, string Key, string Phrase, string Plain, string More, int N);
    static readonly string[] By = ["where", "city", "on", "model", "system", "app", "came", "language"];
    /// <summary>Only who played is counted, as the list does.</summary>
    public static IReadOnlyList<Shared> Common(DeskBook b, bool you) => b.Keep($"find:common:{you}", () =>
    {
        var all = new List<Shared>();
        foreach (var dim in By.Select(k => Dims.All[k]))
        {
            var found = new Dictionary<string, HashSet<Person>>();
            foreach (var v in b.Visits) if (v.Opened && (you || !v.P!.You)) foreach (var key in Dims.Values(dim, v)) { if (!found.TryGetValue(key, out var who)) found[key] = who = []; who.Add(v.P!); }
            // the value alone is what it goes by, so that "Germany" is its very name
            all.AddRange(found.Select(x => new Shared(dim.Key, x.Key, dim.Say(b, x.Key), Desk.Plain.Of(dim.Label(b, x.Key)), Desk.Plain.Of($"everybody everyone people {dim.Name} {dim.Say(b, x.Key)}"), x.Value.Count)));
        }
        return (IReadOnlyList<Shared>)all;
    });

    /// <summary>Tracks or racers with how often they were raced, also those that nobody has yet.</summary>
    public static IReadOnlyList<(string Id, int N)> Raced(DeskBook b, bool you, Func<RaceRun, string?> of, string key, IEnumerable<string> known) => b.Keep($"find:{key}:{you}", () =>
    {
        var n = b.Races.Where(r => of(r) != null && (you || !r.P!.You)).GroupBy(r => of(r)!).ToDictionary(g => g.Key, g => RaceRun.Races(g));
        return (IReadOnlyList<(string, int)>)[.. known.Union(n.Keys).Select(id => (id, n.GetValueOrDefault(id)))];
    });
    /// <summary>Every device, with how many people play on it.</summary>
    public static IReadOnlyList<(string Name, int N)> Models(DeskBook b, bool you) => b.Keep($"find:models:{you}", () => (IReadOnlyList<(string, int)>)[.. b.Visits.Where(v => v.Opened && (you || !v.P!.You)).GroupBy(v => v.Model).Select(g => (g.Key, g.Select(v => v.P).Distinct().Count()))]);

    public sealed record Room(List<Meet> Meets, List<Person> People) { public DateTimeOffset At { get; set; } }
    public static IReadOnlyDictionary<string, Room> Rooms(DeskBook b) => b.Keep("find:rooms", () =>
    {
        var all = new Dictionary<string, Room>(StringComparer.OrdinalIgnoreCase); Room Of(string code) => all.TryGetValue(code, out var r) ? r : all[code] = new([], []);
        foreach (var m in b.Meets) if (m.Room.Length > 0) Of(m.Room).Meets.Add(m);
        foreach (var v in b.Visits) foreach (var s in v.Stays) { var r = Of(s.Code); if (!r.People.Contains(v.P!)) r.People.Add(v.P!); if (s.From > r.At) r.At = s.From; }
        return (IReadOnlyDictionary<string, Room>)all;
    });
}
