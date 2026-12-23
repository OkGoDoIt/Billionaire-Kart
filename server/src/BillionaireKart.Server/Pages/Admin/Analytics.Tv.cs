using System.Globalization;
using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>The game on a TV, from our phone and tablet apps: what goes wrong, whether it confuses people, and how much it is used.</summary>
public sealed partial class AnalyticsModel
{
    public Cut Tv { get; private set; } = new();
    public Cut TvBefore { get; private set; } = new();
    public List<Cut> TvSeries { get; private set; } = [];
    public List<TvTrouble> TvTroubles { get; private set; } = [];
    public List<TvSign> TvSigns { get; private set; } = [];
    public Cut TvFunnel { get; private set; } = new();
    public List<Cut> TvEndings { get; private set; } = [];
    public ILookup<string, Cut> TvWhere { get; private set; } = Array.Empty<Cut>().ToLookup(c => c.K);
    public List<TvStay> TvLatest { get; private set; } = [];
    public List<Cut> Guides { get; private set; } = [];
    public List<Cut> GameCenter { get; private set; } = [];
    public List<Cut> AppOffers { get; private set; } = [];
    public List<Cut> GuideReaders { get; private set; } = [];
    public List<Cut> GuideChoices { get; private set; } = [];

    async Task LoadTv()
    {
        Tv = await Slice.TvTotals(db);
        TvBefore = await Earlier.TvTotals(db);
        TvTroubles = await Slice.TvTroubles(db);
        TvSigns = await Slice.TvSigns(db);
        TvFunnel = await Slice.TvFunnel(db);
        if (Tv.N > 0 || Tv.B > 0)
        {
            TvSeries = await Slice.TvSeries(db, Step);
            TvEndings = await Slice.TvEndings(db);
            TvWhere = (await Slice.TvWhere(db)).ToLookup(c => c.K);
            TvLatest = await Slice.TvLatest(db);
        }
        Guides = await Slice.Guides(db);
        GameCenter = await Slice.GameCenter(db);
        AppOffers = await Slice.AppOffers(db);
        GuideReaders = await Slice.GuideReaders(db);
        var choices = await Slice.GuideChoices(db);
        double Of(Func<Cut, bool> which) => choices.Where(which).Sum(c => c.N + (c.B ?? 0));
        GuideChoices = [.. choices.OrderByDescending(c => Of(x => x.K == c.K)).ThenBy(c => c.K).ThenByDescending(c => Of(x => x.K == c.K && x.K2 == c.K2)).ThenBy(c => c.K2).ThenBy(c => c.K3.Length > 0).ThenByDescending(c => c.N)];
    }

    public string SparkOf(IEnumerable<double> values) => string.Join(',', values.Select(v => v.ToString("0.###", CultureInfo.InvariantCulture)));

    public static string TroubleName(TvTrouble t) => t.Kind switch
    {
        "fail" => $"The game did not move: {TvWords.Failure(t.Why, t.App)}",
        "drops" => "The TV was disconnected three times in one visit",
        "off" => t.Why switch { "lost" => "The TV cut out", "closed" => "The system took the game off the TV", _ => "The controller stopped working while the game was on the TV" },
        _ => t.Why,
    };

    /// <summary>"TestFlight 3, Add to Home Screen": what was pressed in an offer of the app, by visits.</summary>
    public static string PressedIn(Cut offer) => string.Join(", ", offer.K3.Split(',', StringSplitOptions.RemoveEmptyEntries).GroupBy(k => k).OrderByDescending(g => g.Count()).Select(g => GuideWords.Offered(g.Key) + (g.Count() > 1 ? " " + Fmt.Count(g.Count()) : "")));

    /// <summary>What counts as cutting out (disconnecting is how people stop, too), and what an error of the game has to do with a TV.</summary>
    public static string TroubleNote(TvTrouble t) => t switch { { Kind: "off", Why: "lost" } => " · In the middle of a race, or back within 2 minutes", { Kind: "other" } => " · While the game was on a TV", _ => "" };

    /// <summary>"AirPlay 3, Cable 1", or "Not reported".</summary>
    public static string LinksOf(TvTrouble t)
    {
        var groups = t.Links.GroupBy(l => l).OrderByDescending(g => g.Count()).ToList();
        return groups.Count == 1 ? TvWords.Link(groups[0].Key) : string.Join(", ", groups.Select(g => $"{TvWords.Link(g.Key)} {Fmt.Count(g.Count())}"));
    }

    /// <summary>A sign's name, and what it counts, of how many chances.</summary>
    public static (string Name, string Counts) SignName(TvSign s)
    {
        string of = $"{Fmt.Count(s.Times)} of {Fmt.Count(Math.Max(s.Of, s.Times))}";
        return s.Key switch
        {
            "guide" => ("Left the guide without connecting", $"{of} times it was read in the phone and tablet apps with no TV there, and none came later in the visit." + (s.Seconds is double read ? $" Typically read for {Fmt.Duration(read)}." : "")),
            "help" => ("Asked for help", $"{of} times the guide was read."),
            "back" => ("Sent the game back within 30 seconds", $"{of} times on a TV."),
            "never" => ("A TV was there and the game never moved", $"{of} visits with a TV. Leaves out failed moves, and people who chose to keep mirroring." + (s.Mostly is { Length: > 0 } link ? $" Mostly connected with {TvWords.Link(link)}." : "")),
            "idle" => ("Nothing pressed for 45 seconds", $"{of} times on a TV, while a menu or a paused race waited." + (s.Mostly is { Length: > 0 } screen ? $" Mostly on {Story.ScreenName(screen)}." : "")),
            "tries" => ("Three or more tries", $"{of} visits that tried. Within 10 minutes, asked for by the player or failed."),
            _ => (Title(s.Key), ""),
        };
    }

    /// <summary>The latest few visits something was seen in, each once.</summary>
    public static IEnumerable<(Guid Visit, DateTimeOffset At)> LatestOf(Guid[] visits, DateTimeOffset[] ats) => visits.Zip(ats).DistinctBy(v => v.First).Take(4);

    /// <summary>How long the first two steps take.</summary>
    public static string Pace(Cut funnel) => (funnel.E is double ms ? $" A move typically takes {Ms(ms)}." : "") + (funnel.F is double first ? $" The first press typically comes after {Ms(first * 1000)}." : "");

    /// <summary>"iPhone 1.0.0 (3090)".</summary>
    public static string VersionName(Cut w) => w.K2.Length == 0 ? TvWords.Unknown : $"{Dimension.ByKey["app"].NameOf(w.K3)} {w.K2}";

    public static string EndingName(string key) => key switch { "none" => "Not recorded", "live" => "On the TV now", _ => TvWords.Ending(key) };

    public static string GameCenterView(string view) => view switch
    {
        "dashboard" => "Dashboard", "achievements" => "Achievements", "leaderboard" => "Leaderboard", "playTogether" => "Play together", "addFriends" => "Add friends", "challenge" => "Challenge a friend", _ => Title(view),
    };
}
