using System.Globalization;
using BillionaireKart.Server.Rooms;

namespace BillionaireKart.Server.Settings;

/// <summary>One immutable snapshot of every business number. Read it once per decision; the service swaps in a new one on save.</summary>
public sealed record KartSettings
{
    public int MaxRooms { get; init; }
    public int MaxMembersPerRoom { get; init; }
    public int NearbyRoomsMax { get; init; }
    public double TrackPickSeconds { get; init; }
    public double PrivateTrackPickSeconds { get; init; }
    public double ResultsSeconds { get; init; }
    public double PublicWaitSeconds { get; init; }
    public int PublicTrackOfferCount { get; init; }
    public int PublicCc { get; init; }
    public CpuLevel PublicLevel { get; init; }
    public double RaceStartLeadSeconds { get; init; }
    public double FinishGraceSeconds { get; init; }
    public double RaceMaxSeconds { get; init; }
    public double OwnerSilenceSeconds { get; init; }
    public double SeatHoldSeconds { get; init; }
    public double FriendsSeatHoldMinutes { get; init; }
    public double UpdateWaitSeconds { get; init; }
    public double RoomIdleMinutes { get; init; }
    public double HandoffMinutes { get; init; }
    public double AppSeenDays { get; init; }
    public double ShutdownDrainSeconds { get; init; }
    public double ValuationBaseDollars { get; init; }
    public double ValuationDoublingPoints { get; init; }
    public double CpuMuEasy { get; init; }
    public double CpuMuNormal { get; init; }
    public double CpuMuHard { get; init; }
    public double CpuSigma { get; init; }
    public IReadOnlyList<string> Tracks { get; init; } = [];
    public IReadOnlyDictionary<string, IReadOnlyList<string>> Cups { get; init; } = new Dictionary<string, IReadOnlyList<string>>();
    public IReadOnlyList<string> Racers { get; init; } = [];
    public IReadOnlyDictionary<string, double> TrackMinRaceSeconds { get; init; } = new Dictionary<string, double>();
    public int ShareKeepDays { get; init; }
    public int SharesPerHour { get; init; }
    public int ShareMaxKilobytes { get; init; }
    public int AnalyticsKeepDays { get; init; }
    public int AnalyticsEventsPerVisit { get; init; }
    public int AnalyticsBatchesPerAddress { get; init; }
    public TimeZoneInfo AdminTimeZone { get; init; } = TimeZoneInfo.Utc;
    public int ProblemKeepDays { get; init; }
    public int ProblemReportsPerVisit { get; init; }
    public double ProblemCrashFreePercent { get; init; }
    public double ProblemVanishedPercent { get; init; }
    public int ProblemMinVisits { get; init; }
    public int ProblemMinHitVisits { get; init; }
    public int ProblemMinHitPeople { get; init; }
    public int ProblemNewHours { get; init; }
    public int ProblemNewPeople { get; init; }
    public int FrontPageTotalsFrom { get; init; }
    public int MaxPairings { get; init; }
    public int WrongCodesPerAddress { get; init; }
    public double PairingIdleMinutes { get; init; }

    public double CpuMu(CpuLevel level) => level switch
    {
        CpuLevel.Easy => CpuMuEasy,
        CpuLevel.Normal => CpuMuNormal,
        CpuLevel.Hard => CpuMuHard,
        _ => throw new ArgumentOutOfRangeException(nameof(level)),
    };

    public long Valuation(double mu, double sigma) =>
        (long)Math.Round(ValuationBaseDollars * Math.Pow(2, (mu - 3 * sigma) / ValuationDoublingPoints));
}

public enum SettingKind { Integer, Number, Choice, TimeZone, List, Map, TrackSeconds }

/// <summary>How a setting looks in /admin and how its stored text is checked.</summary>
/// <param name="Applies">From when a change counts, as the code that reads it has it.</param>
/// <param name="Zero">What 0 means, where that is more than a number.</param>
public sealed record SettingDef(
    string Key, string Group, string Label, string Description, SettingKind Kind, string Default,
    double Min = 0, double Max = 0, string[]? Choices = null, string Unit = "", string Applies = "", string? Zero = null)
{
    /// <summary>Every track of the game (src/content/tracks.js). A room takes a pick of these only, so one that is missing can be tapped and never raced: a test compares the two lists.</summary>
    public static readonly string[] AllTracks =
    [
        "silicon-valley", "bliss-hills", "crypto-cove", "datacenter-dash", "capitol-hill", "burning-circuit",
        "mars-colony", "singularity-speedway", "davos", "international-waters", "wework-memorial", "boring-tunnel",
        "apple-park",
    ];

    /// <summary>systemd stops the service with TimeoutStopSec=30 (ops/systemd/billionaire-kart.service); the drain must end
    /// before that, with time left to close sockets. Raise both together.</summary>
    public const double MaxShutdownDrainSeconds = 25;

    const string Now = "Right away", Room = "From the next room", Vote = "From the next vote", Race = "From the next race";
    public static readonly IReadOnlyList<SettingDef> All =
    [
        new("MaxRooms", "Rooms", "Most rooms open at once", "With this many open, nobody can open another one.", SettingKind.Integer, "200", 1, 10000, Applies: Room),
        new("MaxMembersPerRoom", "Rooms", "Most racers in a room", "People who only watch do not count.", SettingKind.Integer, "8", 2, 8, Applies: "Right away, and nobody loses the seat they have"),
        new("NearbyRoomsMax", "Rooms", "Most friends’ rooms shown nearby", "People on the same network, such as at home, see each other’s rooms by name. With more open rooms than this on one network, as at a school or a hotel, nobody there sees any.", SettingKind.Integer, "3", 0, 50, Applies: Now, Zero: "Off"),
        new("SeatHoldSeconds", "Rooms", "Seat kept after a lost connection", "Somebody who drops out of a public race keeps their seat this long, and so does a phone that is used as a controller. In a full friends’ room, a newcomer can take the seat after this long.", SettingKind.Number, "120", 0, 3600, Unit: "seconds", Applies: Now),
        new("FriendsSeatHoldMinutes", "Rooms", "Seat kept in a friends’ room", "For somebody who is away for a moment, such as in Messages to invite a friend.", SettingKind.Number, "20", 0, 1440, Unit: "minutes", Applies: Now),
        new("UpdateWaitSeconds", "Rooms", "Wait for players after a release", "When a release goes live while a room is open, the room waits this long for its players to get it and come back.", SettingKind.Number, "30", 0, 600, Unit: "seconds", Applies: "From the next release"),
        new("RoomIdleMinutes", "Rooms", "Empty rooms close after", "This is for friends’ rooms, and for a screen that phones were connected to. An empty public room closes after 5 minutes at most.", SettingKind.Number, "30", 0, 1440, Unit: "minutes", Applies: Now),
        new("HandoffMinutes", "Rooms", "Room link kept for the Home Screen", "A room link opened in Safari waits this long for the game on the Home Screen to pick it up.", SettingKind.Number, "10", 0, 1440, Unit: "minutes", Applies: "From the next link that is opened"),
        new("AppSeenDays", "Rooms", "A phone is known to have the game for", "On a phone where the installed game was opened within this time, a room link offers to open it. On all others, it offers to install it.", SettingKind.Number, "30", 0, 3650, Unit: "days", Applies: Now),

        new("PrivateTrackPickSeconds", "Race timing", "Track vote in a friends’ room", "With more than one screen in the room, the vote ends this long after the first choice.", SettingKind.Number, "45", 0, 300, Unit: "seconds", Applies: Vote),
        new("TrackPickSeconds", "Race timing", "Track vote in a public race", "How long everybody has to choose. Friends’ rooms in older releases use it too.", SettingKind.Number, "20", 0, 300, Unit: "seconds", Applies: Vote),
        new("RaceStartLeadSeconds", "Race timing", "Time before the countdown", "For the result of the vote, loading the track, and the flight over it.", SettingKind.Number, "12", 0, 60, Unit: "seconds", Applies: Race),
        new("OwnerSilenceSeconds", "Race timing", "An AI racer takes over after", "When a device has been silent this long, an AI racer drives its kart until it is back.", SettingKind.Number, "2", 0.1, 60, Unit: "seconds", Applies: "Right away, also in races that are going on"),
        new("FinishGraceSeconds", "Race timing", "Time to finish after the first one", "The race ends this long after the first person crosses the line.", SettingKind.Number, "30", 0, 600, Unit: "seconds", Applies: "Right away, also in races that are going on"),
        new("RaceMaxSeconds", "Race timing", "Longest race", "A race ends this long after its start, whoever has finished.", SettingKind.Number, "480", 1, 3600, Unit: "seconds", Applies: "Right away, also in races that are going on"),
        new("ResultsSeconds", "Race timing", "Results stay up for", "In public races, and shorter when everybody is ready.", SettingKind.Number, "25", 0, 300, Unit: "seconds", Applies: Race),
        new("ShutdownDrainSeconds", "Race timing", "Wait for races before a release", "Races that are going on get this long to finish before the server restarts with the new release.", SettingKind.Number, "25", 0, MaxShutdownDrainSeconds, Unit: "seconds", Applies: "From the next release"),

        new("PublicWaitSeconds", "Public races", "Longest wait for more racers", "Once two people are there, the track vote begins after this long at most. A full room votes right away.", SettingKind.Number, "30", 0.1, 600, Unit: "seconds", Applies: "From the next two people who meet"),
        new("PublicTrackOfferCount", "Public races", "Tracks to vote between", "How many tracks a public race offers.", SettingKind.Integer, "3", 1, 12, Applies: Vote),
        new("PublicCc", "Public races", "Engine class", "How fast the karts are. The website shows the best times of this class.", SettingKind.Choice, "150", Choices: ["50", "100", "150", "200"], Unit: "cc", Applies: Room),
        new("PublicLevel", "Public races", "AI racers", "How hard they are to beat.", SettingKind.Choice, "normal", Choices: ["easy", "normal", "hard"], Applies: Room),

        new("ValuationBaseDollars", "Valuations", "Valuation of a new player", "What everybody starts with. All other valuations move with it.", SettingKind.Number, "1000000", 1, 1e12, Unit: "dollars", Applies: "For everybody, right away"),
        new("ValuationDoublingPoints", "Valuations", "Points that double a valuation", "Somebody with this many more rating points is worth twice as much.", SettingKind.Number, "4", 0.1, 100, Unit: "points", Applies: "For everybody, right away"),
        new("CpuMuEasy", "Valuations", "Rating of a Relaxed AI racer", "How good it counts as when the people who raced against it are rated. A new player starts at 25.", SettingKind.Number, "20", 0, 50, Unit: "points", Applies: Race),
        new("CpuMuNormal", "Valuations", "Rating of a Competitive AI racer", "How good it counts as when the people who raced against it are rated. A new player starts at 25.", SettingKind.Number, "24", 0, 50, Unit: "points", Applies: Race),
        new("CpuMuHard", "Valuations", "Rating of a Ruthless AI racer", "How good it counts as when the people who raced against it are rated. A new player starts at 25.", SettingKind.Number, "27", 0, 50, Unit: "points", Applies: Race),
        new("CpuSigma", "Valuations", "Doubt about AI ratings", "The smaller it is, the more a race against AI racers moves somebody’s rating.", SettingKind.Number, "1.5", 0.1, 10, Unit: "points", Applies: Race),
        new("TrackMinRaceSeconds", "Valuations", "Fastest race to believe", "An online finish faster than this does not count for the rating. With a track left empty, every time counts.", SettingKind.TrackSeconds, "", Unit: "seconds", Applies: Race),

        new("MaxPairings", "Phones as controllers", "Most screens at once", "With this many screens that have phones connected or show a code, no more can start.", SettingKind.Integer, "300", 1, 10000, Applies: "From the next screen"),
        new("WrongCodesPerAddress", "Phones as controllers", "Wrong codes in 10 minutes", "After this many, phones on the same network cannot join a screen until the 10 minutes are over.", SettingKind.Integer, "40", 1, 10000, Applies: Now),
        new("PairingIdleMinutes", "Phones as controllers", "A code without phones lasts", "A screen gets a new code after this long without a phone.", SettingKind.Number, "60", 0, 1440, Unit: "minutes", Applies: Now),

        new("ShareKeepDays", "Shared results", "Shared results are kept for", "After that, a shared result is deleted, and its link opens the website.", SettingKind.Integer, "60", 1, 3650, Unit: "days", Applies: "Within the hour"),
        new("SharesPerHour", "Shared results", "Most from one player in an hour", "More are refused.", SettingKind.Integer, "30", 1, 10000, Applies: Now),
        new("ShareMaxKilobytes", "Shared results", "Largest picture", "Bigger ones are refused. The game sends about 120 KB.", SettingKind.Integer, "400", 50, 5000, Unit: "KB", Applies: Now),

        new("AnalyticsKeepDays", "Visits", "Visits are kept for", "Counted from when a visit was last heard of. After that, it is deleted with its races.", SettingKind.Integer, "730", 1, 3650, Unit: "days", Applies: "Within the hour"),
        new("AnalyticsEventsPerVisit", "Visits", "Most entries in one visit", "What comes after that is not kept. A long visit has a few hundred.", SettingKind.Integer, "5000", 100, 100000, Applies: Now),
        new("AnalyticsBatchesPerAddress", "Visits", "Most messages from one network in 10 minutes", "More are refused. One game sends about 10.", SettingKind.Integer, "1200", 10, 100000, Applies: Now),

        new("ProblemCrashFreePercent", "Problems", "Visits without a crash, at least", "With fewer than this, the game counts as crashing.", SettingKind.Number, "99", 0, 100, Unit: "percent", Applies: Now),
        new("ProblemVanishedPercent", "Problems", "Visits that disappear, at most", "The page was open and was never heard of again. That can be a crash, a browser that was forced to quit, or an empty battery. With more than this, they stand in To do.", SettingKind.Number, "5", 0, 100, Unit: "percent", Applies: Now),
        new("ProblemMinVisits", "Problems", "Visits before these shares count", "Both are taken from the last 24 hours. With fewer visits than this, they are taken from the last 7 days, and with fewer in those too, they say nothing.", SettingKind.Integer, "20", 1, 100000, Applies: Now),
        new("ProblemMinHitVisits", "Problems", "Visits a problem has to hit", "With crashes in fewer visits than this, the game does not count as crashing. A problem that hit this many in the last 7 days stands in To do until it is dealt with.", SettingKind.Integer, "3", 1, 1000, Applies: Now),
        new("ProblemMinHitPeople", "Problems", "People a problem has to hit", "The same for people. Both have to be reached.", SettingKind.Integer, "2", 1, 1000, Applies: Now),
        new("ProblemNewHours", "Problems", "A new crash stands in To do for", "Counted from its first report, and the same for a game that did not start. After that, it stays only if it hit enough visits and people.", SettingKind.Integer, "24", 1, 720, Unit: "hours", Applies: Now),
        new("ProblemNewPeople", "Problems", "People before a new crash counts", "A new crash stands in To do once this many people had it.", SettingKind.Integer, "1", 1, 1000, Applies: Now),
        new("ProblemReportsPerVisit", "Problems", "Most reports in one visit", "What comes after that is not kept.", SettingKind.Integer, "40", 1, 1000, Applies: Now),
        new("ProblemKeepDays", "Problems", "Reports are kept for", "After that, a report is deleted, and so is what is needed to read the code in it. It goes earlier when its visit does.", SettingKind.Integer, "365", 1, 3650, Unit: "days", Applies: "Within the hour"),

        new("FrontPageTotalsFrom", "Website", "Totals show from", "The front page shows how much was raced, and the favorite track and racer, once there are this many finishes. A race that four people finish is four.", SettingKind.Integer, "1000", 0, 1000000000, Unit: "finishes", Applies: "Within five minutes", Zero: "Always"),

        new("Tracks", "Tracks, cups, and racers", "Tracks for online races", "The ones that can be chosen in a friends’ room, offered in a public race, or drawn at random.", SettingKind.List, string.Join(", ", AllTracks), Applies: "Right away, and in public races from the next vote"),
        new("Cups", "Tracks, cups, and racers", "Tracks of each online cup", "In the order they are raced.", SettingKind.Map,
            "seed: silicon-valley, bliss-hills, crypto-cove, datacenter-dash\nunicorn: capitol-hill, burning-circuit, mars-colony, singularity-speedway\noffshore: davos, international-waters, wework-memorial, boring-tunnel", Applies: "From the next cup"),
        new("Racers", "Tracks, cups, and racers", "Racers for online races", "The ones that people can choose and that AI racers drive as.", SettingKind.List,
            "elon, sam, zuck, bezos, jensen, satya, dario, demis, trump, cook, larrysergey, bill, thiel, holmes, ellison, murdoch", Applies: Race),

        new("AdminTimeZone", "This admin", "Your time zone", "Every time here is in it, and every day is counted by it.", SettingKind.TimeZone, OwnerTime.Default, Applies: Now),
    ];

    public static readonly IReadOnlyDictionary<string, SettingDef> ByKey = All.ToDictionary(d => d.Key);

    static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    /// <summary>Checks a value and returns it in its stored form, or an error a person can act on.</summary>
    public (string? Value, string? Error) Normalize(string? raw)
    {
        raw = (raw ?? "").Trim();
        switch (Kind)
        {
            case SettingKind.Integer:
                if (!int.TryParse(raw, NumberStyles.Integer, Inv, out var i)) return (null, "Enter a whole number.");
                if (i < Min || i > Max) return (null, $"Enter a number from {Min.ToString(Inv)} to {Max.ToString(Inv)}.");
                return (i.ToString(Inv), null);
            case SettingKind.Number:
                if (!double.TryParse(raw, NumberStyles.Float, Inv, out var d) || !double.IsFinite(d)) return (null, "Enter a number.");
                if (d < Min || d > Max) return (null, $"Enter a number from {Min.ToString(Inv)} to {Max.ToString(Inv)}.");
                return (d.ToString("R", Inv), null);
            case SettingKind.Choice:
                return Choices!.Contains(raw) ? (raw, null) : (null, "Pick one of the choices.");
            case SettingKind.TimeZone:
                return OwnerTime.Find(raw) != null ? (raw, null) : (null, "Pick one of the places.");
            case SettingKind.List:
            {
                var items = SplitList(raw);
                if (items.Count == 0) return (null, "Enter at least one id.");
                if (items.Any(x => !IsId(x))) return (null, "Ids use lowercase letters, digits, and dashes.");
                return (string.Join(", ", items.Distinct()), null);
            }
            case SettingKind.Map:
            {
                var map = ParseMap(raw, out var err);
                if (err != null) return (null, err);
                if (map.Count == 0) return (null, "Enter at least one cup.");
                if (map.Values.Any(v => v.Count != 4)) return (null, "Each cup needs exactly four tracks.");
                return (string.Join("\n", map.Select(kv => $"{kv.Key}: {string.Join(", ", kv.Value)}")), null);
            }
            case SettingKind.TrackSeconds:
            {
                var map = ParseMap(raw, out var err);
                if (err != null) return (null, err);
                var parts = new List<string>();
                foreach (var (track, vals) in map)
                {
                    if (vals.Count != 1 || !double.TryParse(vals[0], NumberStyles.Float, Inv, out var s) || !(s is >= 0 and <= 3600))
                        return (null, $"Enter seconds from 0 to 3600 for {Analytics.Names.Track(track)}.");
                    parts.Add($"{track}: {s.ToString("R", Inv)}");
                }
                return (string.Join("\n", parts), null);
            }
            default:
                throw new ArgumentOutOfRangeException(nameof(Kind));
        }
    }

    public static List<string> SplitList(string raw) =>
        raw.Split([',', '\n', ' ', '\t', '\r'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();

    public static bool IsId(string s) => s.Length is > 0 and <= 64 && s.All(c => c is >= 'a' and <= 'z' or >= '0' and <= '9' or '-');

    public static Dictionary<string, List<string>> ParseMap(string raw, out string? error)
    {
        error = null;
        var map = new Dictionary<string, List<string>>();
        foreach (var line0 in raw.Split('\n'))
        {
            var line = line0.Trim();
            if (line.Length == 0) continue;
            var colon = line.IndexOf(':');
            if (colon <= 0) { error = $"Put a colon after the id in \"{line}\"."; return map; }
            var key = line[..colon].Trim();
            if (!IsId(key)) { error = $"\"{key}\" is not a valid id."; return map; }
            var vals = SplitList(line[(colon + 1)..]);
            if (vals.Count == 0) continue;
            map[key] = vals;
        }
        return map;
    }

    public static KartSettings Build(IReadOnlyDictionary<string, string> v)
    {
        string S(string k) => v.TryGetValue(k, out var s) ? s : ByKey[k].Default;
        int I(string k) => int.Parse(S(k), Inv);
        double D(string k) => double.Parse(S(k), Inv);
        return new KartSettings
        {
            MaxRooms = I("MaxRooms"),
            MaxMembersPerRoom = I("MaxMembersPerRoom"),
            NearbyRoomsMax = I("NearbyRoomsMax"),
            TrackPickSeconds = D("TrackPickSeconds"),
            PrivateTrackPickSeconds = D("PrivateTrackPickSeconds"),
            ResultsSeconds = D("ResultsSeconds"),
            PublicWaitSeconds = D("PublicWaitSeconds"),
            PublicTrackOfferCount = I("PublicTrackOfferCount"),
            PublicCc = I("PublicCc"),
            PublicLevel = Enum.Parse<CpuLevel>(S("PublicLevel"), ignoreCase: true),
            RaceStartLeadSeconds = D("RaceStartLeadSeconds"),
            FinishGraceSeconds = D("FinishGraceSeconds"),
            RaceMaxSeconds = D("RaceMaxSeconds"),
            OwnerSilenceSeconds = D("OwnerSilenceSeconds"),
            SeatHoldSeconds = D("SeatHoldSeconds"),
            FriendsSeatHoldMinutes = D("FriendsSeatHoldMinutes"),
            UpdateWaitSeconds = D("UpdateWaitSeconds"),
            RoomIdleMinutes = D("RoomIdleMinutes"),
            HandoffMinutes = D("HandoffMinutes"),
            AppSeenDays = D("AppSeenDays"),
            ShutdownDrainSeconds = D("ShutdownDrainSeconds"),
            ValuationBaseDollars = D("ValuationBaseDollars"),
            ValuationDoublingPoints = D("ValuationDoublingPoints"),
            CpuMuEasy = D("CpuMuEasy"),
            CpuMuNormal = D("CpuMuNormal"),
            CpuMuHard = D("CpuMuHard"),
            CpuSigma = D("CpuSigma"),
            Tracks = SplitList(S("Tracks")),
            Cups = ParseMap(S("Cups"), out _).ToDictionary(kv => kv.Key, kv => (IReadOnlyList<string>)kv.Value),
            Racers = SplitList(S("Racers")),
            ShareKeepDays = I("ShareKeepDays"),
            SharesPerHour = I("SharesPerHour"),
            ShareMaxKilobytes = I("ShareMaxKilobytes"),
            AnalyticsKeepDays = I("AnalyticsKeepDays"),
            AnalyticsEventsPerVisit = I("AnalyticsEventsPerVisit"),
            AnalyticsBatchesPerAddress = I("AnalyticsBatchesPerAddress"),
            AdminTimeZone = OwnerTime.Find(S("AdminTimeZone")) ?? TimeZoneInfo.Utc,
            ProblemKeepDays = I("ProblemKeepDays"),
            ProblemReportsPerVisit = I("ProblemReportsPerVisit"),
            ProblemCrashFreePercent = D("ProblemCrashFreePercent"),
            ProblemVanishedPercent = D("ProblemVanishedPercent"),
            ProblemMinVisits = I("ProblemMinVisits"),
            ProblemMinHitVisits = I("ProblemMinHitVisits"),
            ProblemMinHitPeople = I("ProblemMinHitPeople"),
            ProblemNewHours = I("ProblemNewHours"),
            ProblemNewPeople = I("ProblemNewPeople"),
            FrontPageTotalsFrom = I("FrontPageTotalsFrom"),
            MaxPairings = I("MaxPairings"),
            WrongCodesPerAddress = I("WrongCodesPerAddress"),
            PairingIdleMinutes = D("PairingIdleMinutes"),
            TrackMinRaceSeconds = ParseMap(S("TrackMinRaceSeconds"), out _)
                .ToDictionary(kv => kv.Key, kv => double.Parse(kv.Value[0], Inv)),
        };
    }
}
