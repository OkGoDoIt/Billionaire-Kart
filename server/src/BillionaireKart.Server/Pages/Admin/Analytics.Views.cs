using System.Globalization;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>A stat tile: a figure, how it moved against the span before, and a line of context under it.</summary>
public sealed record StatTile(string Label, string Value, double? Now = null, double? Before = null, bool Points = false, string? Spark = null, string? Note = null, bool LowerIsBetter = false, string Range = "");

/// <summary>One row of a list of named bars.</summary>
public sealed record BarRow(string Name, double N, string Figure, string? Small = null, string? Href = null, string? Picture = null, bool Quiet = false, string? Lead = null);
public sealed record BarList(IReadOnlyList<BarRow> Rows, string Empty = "Nothing recorded yet.", double? Top = null);

/// <summary>The Analytics page's sections beyond the overview. Each loads only what it shows.</summary>
public sealed partial class AnalyticsModel
{
    /// <summary>The same filters over the span before this one.</summary>
    public Slice Earlier { get; private set; } = null!;

    /// <param name="of">How many people or races are behind the figure, now and before. Left out, the figure is such a count itself.</param>
    public StatTile Tile(string label, string value, double? now = null, double? before = null, bool points = false, string? spark = null, string? note = null, bool lowerIsBetter = false, (double? Now, double? Before)? of = null) =>
        new(label, value, now, Beside(now, before, of, points), points, spark, note, lowerIsBetter, RangeName);

    /// <summary>Under a list or a table that shows its first <paramref name="shown"/> rows: how many more there are, or nothing.</summary>
    public static string AndMore(int all, int shown) => all <= shown ? "" : $"And {Fmt.Count(all - shown)}{(all >= Slice.MostRows ? " or more" : "")} more.";

    static string Ms(double? ms) => ms is double v ? (v < 950 ? $"{v:0} ms" : (v / 1000).ToString("0.0", CultureInfo.InvariantCulture) + " s") : "—";
    public static string Num(double? v) => v is double d ? Fmt.Count((int)Math.Round(d)) : "—";
    static double? Ratio(double? part, double? whole) => part is double p && whole is double w && w > 0 ? p / w : null;
    public static string Title(string id) => id.Length == 0 ? "Not recorded" : string.Join(' ', id.Split('-', '_').Select(w => w.Length > 0 ? char.ToUpperInvariant(w[0]) + w[1..] : w));

    // ---- Arriving ----

    public Cut Acq { get; private set; } = new();
    public Cut AcqBefore { get; private set; } = new();
    /// <summary>These three count everybody who came, also those who read the website and left.</summary>
    public List<Cut> Channels { get; private set; } = [];
    public List<Cut> Sources { get; private set; } = [];
    public List<Cut> CountryRows { get; private set; } = [];
    /// <summary>The narrowed-to country's states and regions; empty while the slice spans countries.</summary>
    public List<Cut> RegionRows { get; private set; } = [];
    public List<Cut> CityRows { get; private set; } = [];
    public List<Cut> Campaigns { get; private set; } = [];
    public List<Cut> Languages { get; private set; } = [];
    public List<Cut> LoadBuckets { get; private set; } = [];
    public List<Cut> SearchWords { get; private set; } = [];
    public Funnel NewFunnel { get; private set; } = new();
    public static readonly string[] LoadLabels = ["Left before it loaded", "Under 2 seconds", "2 to 4 seconds", "4 to 8 seconds", "8 to 15 seconds", "Over 15 seconds"];

    async Task LoadArriving()
    {
        Acq = await Slice.AcquisitionTotals(db);
        AcqBefore = await Earlier.AcquisitionTotals(db);
        Channels = await Slice.Arrivals(db, Slice.Arrival.Channel, everyone: true);
        Sources = await Slice.Arrivals(db, Slice.Arrival.Source, Slice.Arrival.Channel, everyone: true);
        CountryRows = await Slice.Arrivals(db, Slice.Arrival.Country);
        if (Filters.ContainsKey("country")) RegionRows = await Slice.Arrivals(db, Slice.Arrival.Region);
        CityRows = await Slice.Arrivals(db, Slice.Arrival.City);
        Campaigns = (await Slice.Arrivals(db, Slice.Arrival.Campaign, Slice.Arrival.Source, everyone: true)).Where(c => c.K.Length > 0).ToList();
        Languages = await Slice.Arrivals(db, Slice.Arrival.Language);
        LoadBuckets = await Slice.LoadTimes(db);
        SearchWords = await Slice.SearchWords(db);
        NewFunnel = await Slice.Funnel(db, newOnly: true);
    }

    // ---- Coming back ----

    public Cut Active { get; private set; } = new();
    public Cut ActiveBefore { get; private set; } = new();
    public List<Cut> Growth { get; private set; } = [];
    public string GrowthUnit { get; private set; } = "week";
    public sealed record CohortRow(DateTimeOffset At, int Size, IReadOnlyDictionary<int, (int Due, int Came)> Days);
    public List<CohortRow> Cohorts { get; private set; } = [];
    public string CohortUnit { get; private set; } = "week";
    public static readonly int[] CohortDays = [1, 3, 7, 14, 30];
    public int[] DaysPlayed { get; private set; } = new int[6];
    public int[] Gaps { get; private set; } = new int[6];
    public int[,] Hours { get; private set; } = new int[7, 24];
    public List<Cut> Staying { get; private set; } = [];
    public int[] RacesPerVisit { get; private set; } = new int[6];
    public string[] FrequencyLabels => Days == 1 ? ["1 visit", "2 visits", "3 or 4 visits", "5 to 7 visits", "8 to 14 visits", "15 visits or more"] : ["1 day", "2 days", "3 or 4 days", "5 to 7 days", "8 to 14 days", "15 days or more"];
    public static readonly string[] GapLabels = ["Within the hour", "The same day", "The next day", "Within a week", "Within a month", "Longer"];
    public static readonly string[] RacesLabels = ["No race", "1 race", "2 races", "3 to 5 races", "6 to 10 races", "More than 10"];
    public static readonly string[] Weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

    /// <summary>Of everyone old enough to be asked, the share who played on day <paramref name="day"/> after their first.</summary>
    public (int Due, int Came) CohortTotal(int day) => (Cohorts.Sum(c => c.Days.GetValueOrDefault(day).Due), Cohorts.Sum(c => c.Days.GetValueOrDefault(day).Came));

    static void Fill(int[] into, List<Cut> rows, int first)
    {
        foreach (var r in rows) if (int.TryParse(r.K, out int k) && k - first >= 0 && k - first < into.Length) into[k - first] = r.Count;
    }

    async Task LoadReturning()
    {
        Active = await Slice.Active(db);
        ActiveBefore = await Earlier.Active(db);
        GrowthUnit = Days == 1 ? "hour" : Days == 365 ? "week" : "day";
        Growth = await Slice.Growth(db, Step);
        var group = Days <= 7 ? TimeSpan.FromDays(1) : Days <= 90 ? TimeSpan.FromDays(7) : TimeSpan.FromDays(28);
        CohortUnit = Days <= 7 ? "day" : Days <= 90 ? "week" : "four weeks";
        Cohorts = (await Slice.Cohorts(db, group)).Where(c => c.T != null).GroupBy(c => c.T!.Value)
            .Select(g => new CohortRow(g.Key, g.Max(c => c.Count), g.Where(c => int.TryParse(c.K, out _)).ToDictionary(c => int.Parse(c.K, CultureInfo.InvariantCulture), c => ((int)(c.A ?? 0), (int)(c.B ?? 0)))))
            .OrderByDescending(c => c.At).ToList();
        Fill(DaysPlayed, await Slice.DaysPlayed(db), 1);
        Fill(Gaps, await Slice.Gaps(db), 1);
        foreach (var h in await Slice.Hours(db))
            if (int.TryParse(h.K, out int d) && int.TryParse(h.K2, out int hour) && d is >= 1 and <= 7 && hour is >= 0 and <= 23) Hours[d - 1, hour] = h.Count;
        Staying = await Slice.Staying(db);
        Fill(RacesPerVisit, await Slice.RacesPerVisit(db), 0);
    }

    /// <summary>The stacked bars' data: who played each period, as the charts script reads it.</summary>
    public string GrowthJson() => JsonSerializer.Serialize(new
    {
        title = $"Who opened the game each {GrowthUnit}",
        labels = Growth.Select(g => (GrowthUnit == "week" ? "Week of " : "") + AxisLabel(g.T ?? default)),
        series = new object[]
        {
            new { name = "New", values = Growth.Select(g => g.A ?? 0) },
            new { name = $"Also here the {GrowthUnit} before", values = Growth.Select(g => g.B ?? 0) },
            new { name = "Other returning people", values = Growth.Select(g => g.C ?? 0) },
        },
    });

    // ---- Sharing ----

    public Cut Shares { get; private set; } = new();
    public Cut SharesBefore { get; private set; } = new();
    public Cut Invites { get; private set; } = new();
    public Cut InvitesBefore { get; private set; } = new();
    public Cut Installs { get; private set; } = new();
    public List<Cut> TopShares { get; private set; } = [];
    public List<Cut> SharesByPlace { get; private set; } = [];

    async Task LoadSharing()
    {
        Shares = await Slice.ShareSteps(db);
        SharesBefore = await Earlier.ShareSteps(db);
        Invites = await Slice.InviteSteps(db);
        InvitesBefore = await Earlier.InviteSteps(db);
        Installs = await Slice.Installs(db);
        TopShares = await Slice.TopShares(db);
        SharesByPlace = await Slice.SharesByPlace(db);
    }

    // ---- Fun and balance ----

    public Cut Fun { get; private set; } = new();
    public Cut FunBefore { get; private set; } = new();
    public List<Cut> AfterRace { get; private set; } = [];
    public List<Cut> FirstRace { get; private set; } = [];
    public List<Cut> Difficulty { get; private set; } = [];
    public List<Cut> TrackBalance { get; private set; } = [];
    public List<Cut> RacerBalance { get; private set; } = [];
    public List<Cut> Items { get; private set; } = [];
    public List<Cut> Steering { get; private set; } = [];
    public List<Cut> ControlRows { get; private set; } = [];
    public List<Cut> LastThing { get; private set; } = [];
    public static readonly string[] Classes = ["50", "100", "150", "200"];
    public static readonly string[] Skills = ["easy", "normal", "hard"];

    public static string Leaving(string k) => k switch
    {
        "none" => "Before the game loaded",
        "loaded" => "The title screen",
        "racing" => "In the middle of a race",
        "results" => "Right at the finish",
        _ when k.StartsWith("screen:", StringComparison.Ordinal) => k[7..] switch
        {
            "title" => "The title screen", "main" => "The main menu", "players" => "Choosing players", "racers" => "Choosing a racer", "setup" => "Setting up a race",
            "cups" => "Choosing a cup", "tracks" => "Choosing a track", "pause" => "The pause menu", "results" => "The results", "cupResults" => "A cup’s results",
            "options" => "Options", "howto" => "How to play", "items" => "The items guide", "records" => "Records", "online" => "The online menu", "onlineRoom" => "An online room",
            var other => Title(other),
        },
        _ => Title(k),
    };

    async Task LoadRacing()
    {
        Fun = await Slice.FunTotals(db);
        FunBefore = await Earlier.FunTotals(db);
        AfterRace = await Slice.AfterRace(db);
        FirstRace = await Slice.FirstRace(db);
        Difficulty = await Slice.Difficulty(db);
        TrackBalance = await Slice.TrackBalance(db);
        RacerBalance = await Slice.RacerBalance(db);
        Items = await Slice.Items(db);
        ControlRows = await Slice.Controls(db);
        Steering = await Slice.Steering(db);
        // two ways of ending on the same screen (it had just drawn, or it was opened from a menu) are one row
        LastThing = (await Slice.LastThing(db)).GroupBy(l => Leaving(l.K))
            .Select(g => new Cut { K = g.Key, K2 = g.Any(l => l.K == "none") ? "none" : "", N = g.Sum(l => l.N) }).OrderByDescending(l => l.N).ToList();
    }

    // ---- Online ----

    public Cut Online { get; private set; } = new();
    public Cut OnlineBefore { get; private set; } = new();
    public Cut RaceDisconnects { get; private set; } = new();
    public Cut RaceDisconnectsBefore { get; private set; } = new();
    public List<Cut> Rooms { get; private set; } = [];
    public List<Cut> Humans { get; private set; } = [];
    public List<Cut> Pairs { get; private set; } = [];
    public Dictionary<string, Player> PairPlayers { get; private set; } = [];
    public List<Cut> OnlineAndReturning { get; private set; } = [];
    public List<Cut> Drops { get; private set; } = [];
    public int RatedRaces { get; private set; }

    async Task LoadOnline()
    {
        Online = await Slice.OnlineTotals(db);
        OnlineBefore = await Earlier.OnlineTotals(db);
        RaceDisconnects = await Slice.RaceDisconnects(db);
        RaceDisconnectsBefore = await Earlier.RaceDisconnects(db);
        Rooms = await Slice.Rooms(db);
        Humans = await Slice.HumansPerRace(db);
        Pairs = await Slice.Pairs(db);
        var ids = Pairs.SelectMany(p => new[] { p.K, p.K2 }).Select(s => Guid.TryParse(s, out var g) ? g : Guid.Empty).Where(g => g != Guid.Empty).Distinct().ToList();
        Book = await NameBook.Load(db);
        PairPlayers = (await db.Players.AsNoTracking().Where(p => ids.Contains(p.Id)).ToListAsync()).ToDictionary(p => p.Id.ToString());
        OnlineAndReturning = await Slice.OnlineAndReturning(db);
        Drops = await Slice.Drops(db);
        RatedRaces = await Slice.RatedRaces(db);
    }

    // ---- Health ----

    public Cut Health { get; private set; } = new();
    public Cut HealthBefore { get; private set; } = new();
    public Cut Frame { get; private set; } = new();
    public Cut FrameBefore { get; private set; } = new();
    public List<Cut> Frames { get; private set; } = [];
    public List<Cut> Chips { get; private set; } = [];
    public List<Cut> Loading { get; private set; } = [];
    public List<Cut> QualityDrops { get; private set; } = [];
    public List<Cut> Versions { get; private set; } = [];
    public List<Cut> BrowserRows { get; private set; } = [];
    public List<Cut> LoadFails { get; private set; } = [];

    async Task LoadHealth()
    {
        Health = await Slice.HealthTotals(db);
        HealthBefore = await Earlier.HealthTotals(db);
        Frame = await Slice.FrameTotals(db);
        FrameBefore = await Earlier.FrameTotals(db);
        Errors = await Slice.Errors(db, 25);
        Frames = await Slice.Frames(db);
        Chips = await Slice.Chips(db);
        Loading = await Slice.Loading(db);
        QualityDrops = await Slice.QualityDrops(db);
        Versions = await Slice.Versions(db);
        BrowserRows = await Slice.Browsers(db);
        LoadFails = await Slice.LoadFails(db);
    }

    public static string MsText(double? ms) => Ms(ms);
    public static double? Part(double? part, double? whole) => Ratio(part, whole);
}

/// <summary>Two sets of the same figures, one above the other (_Twins.cshtml). A row holds shares of a whole, or average places.</summary>
public sealed record TwinList(string A, string B, List<TwinRow> Rows);
public sealed record TwinRow(string Label, double? A, double? B, bool IsPlace = false);
