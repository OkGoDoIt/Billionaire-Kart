using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>What the search looks through, made ready once for each book.</summary>
static class FinderBook
{
    /// <summary>Everybody, with their name and all else that is known of them as plain words: the same words that narrow the list of people.</summary>
    public static IReadOnlyList<(Person P, string Name, string More)> People(DeskBook b) => b.Keep("find:people", () => (IReadOnlyList<(Person, string, string)>)[.. b.People.Select(p => (p, Plain.Of(Draw.Name(p)), Plain.Of(string.Join("  ",
        new[] { p.Name, p.Now?.City, p.Now?.CountryName, p.Home?.City, p.Came.Label, p.You ? "you me" : null, p.Banned ? "banned" : null }.Concat(p.Typed).Concat(p.Online.Select(o => o.Name)).Concat(p.Devices.SelectMany(x => new[] { x.Label, x.App, x.System })).Where(x => !string.IsNullOrEmpty(x))))))]);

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

    /// <summary>The rows of the lists of Growth that no person, link, or picture stands for: each way in, first page, and app.</summary>
    public static IReadOnlyList<(string List, string Dim, string Key, string Name)> Ways(DeskBook b, bool you) => b.Keep($"find:ways:{you}", () =>
        (IReadOnlyList<(string, string, string, string)>)[.. new[] { ("from", GrowthPlace.BySource), ("pages", GrowthPlace.ByPage), ("apps", GrowthPlace.ByApp) }.SelectMany(x =>
        {
            var d = Dims.All[x.Item2.Dim]; var of = x.Item2.Of(new Screen(b, new() { Place = Place.Growth, ListKey = x.Item1, You = you }, new(400, 600), new(), null!).View);
            return b.Visits.Where(v => (you || !v.P!.You) && of(v)).SelectMany(v => Dims.Values(d, v)).Distinct().Select(k => (x.Item1, d.Key, k, d.Label(b, k)));
        })]);

    /// <summary>What else an app is called: by its system, and an iPad's is an iOS app to most.</summary>
    public static string[] AlsoApp(string edition) => edition == "ipados" ? ["ipados app", "ios app"] : [$"{edition} app"];

    /// <summary>What else people call the lists and pictures.</summary>
    static readonly Dictionary<string, string> Others = new()
    {
        ["today/all"] = "home start dashboard now", ["todo/all"] = "tasks waiting merge duplicates", ["settings/all"] = "options configuration",
        ["people/all"] = "players users visitors everybody ban banned", ["people/here"] = "live online active right now", ["people/today"] = "active users", ["people/new"] = "signups first time", ["people/back"] = "retention returning regulars", ["people/friends"] = "stars starred favorites", ["people/not"] = "agents bots tests testers excluded",
        ["racing/all"] = "matches", ["racing/online"] = "multiplayer rooms", ["racing/tracks"] = "maps circuits courses", ["racing/left"] = "quit abandoned gave up dropout", ["racing/rated"] = "rating ranking valuation leaderboard",
        ["growth/links"] = "utm campaign marketing posts", ["growth/from"] = "source referrer traffic acquisition marketing channel", ["growth/friends"] = "invite referral viral", ["growth/shared"] = "share cards results screenshots", ["growth/pages"] = "landing website entrance seo guide", ["growth/apps"] = "install download app store android ios testflight steam amazon version",
        ["problems/current"] = "bugs errors crashes issues", ["problems/new"] = "bugs errors crashes regressions", ["problems/fixed"] = "solved resolved closed", ["problems/devices"] = "lag laggy fps frame rate performance", ["problems/tv"] = "airplay cast casting", ["problems/releases"] = "versions deploys updates builds changelog", ["problems/tests"] = "agents bots",
        ["explore/people"] = "dau daily active users", ["explore/most"] = "playtime top leaderboard time played", ["explore/countries"] = "geography nations location", ["explore/cities"] = "geography location towns", ["explore/devices"] = "phones models hardware", ["explore/apps"] = "chrome safari", ["explore/hours"] = "heatmap busiest time of day schedule", ["explore/stay"] = "session length duration", ["explore/map"] = "social network graph friends",
        ["explore/sources"] = "referrer traffic acquisition channel", ["explore/far"] = "funnel conversion steps", ["explore/return"] = "retention cohort churn week over week day by day", ["explore/days"] = "retention frequency", ["explore/road"] = "funnel conversion drop off", ["explore/steps"] = "funnel conversion", ["explore/next"] = "flow path after before",
        ["explore/races"] = "matches", ["explore/tracks"] = "maps circuits popular", ["explore/ends"] = "quit abandoned laps", ["explore/hard"] = "win rate ai balance", ["explore/racers"] = "characters drivers popular", ["explore/controls"] = "touch keyboard controller gamepad input", ["explore/places"] = "podium position",
        ["explore/broke"] = "bugs errors crashes problems", ["explore/crashes"] = "crash rate stability version", ["explore/frames"] = "fps frame rate performance lag", ["explore/loading"] = "speed startup performance", ["explore/where-broke"] = "bugs errors crashes heatmap", ["explore/patience"] = "speed startup bounce", ["explore/own"] = "chart graph report custom csv export download table spreadsheet",
    };
    public static string Other(DeskList l) => Others.GetValueOrDefault($"{l.Place}/{l.Key}".ToLowerInvariant(), "");

    public sealed record Room(List<Meet> Meets, List<Person> People) { public DateTimeOffset At { get; set; } }
    public static IReadOnlyDictionary<string, Room> Rooms(DeskBook b) => b.Keep("find:rooms", () =>
    {
        var all = new Dictionary<string, Room>(StringComparer.OrdinalIgnoreCase); Room Of(string code) => all.TryGetValue(code, out var r) ? r : all[code] = new([], []);
        foreach (var m in b.Meets) if (m.Room.Length > 0) Of(m.Room).Meets.Add(m);
        foreach (var v in b.Visits) foreach (var s in v.Stays) { var r = Of(s.Code); if (!r.People.Contains(v.P!)) r.People.Add(v.P!); if (s.From > r.At) r.At = s.From; }
        return (IReadOnlyDictionary<string, Room>)all;
    });
}
