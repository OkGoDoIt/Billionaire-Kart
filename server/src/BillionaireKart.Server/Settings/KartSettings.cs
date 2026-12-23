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
public sealed record SettingDef(
    string Key, string Group, string Label, string Description, SettingKind Kind, string Default,
    double Min = 0, double Max = 0, string[]? Choices = null, string Unit = "")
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

    public static readonly IReadOnlyList<SettingDef> All =
    [
        new("MaxRooms", "Rooms", "Most rooms at once", "New rooms are refused once this many are open.", SettingKind.Integer, "200", 1, 10000),
        new("MaxMembersPerRoom", "Rooms", "Most racers in a room", "People who only watch do not take a seat.", SettingKind.Integer, "8", 2, 8),
        new("NearbyRoomsMax", "Rooms", "Rooms nearby", "Friends' rooms show by name to others on the same network, such as at home. With more open rooms than this on one network (a campus, a hotel, a phone carrier), none show there. 0 turns it off.", SettingKind.Integer, "3", 0, 50),
        new("SeatHoldSeconds", "Rooms", "Seat hold after a drop", "How long someone who lost their connection keeps their place in a public room. In a full friends' room, a newcomer can take their place after this long.", SettingKind.Number, "120", 0, 3600, Unit: "seconds"),
        new("FriendsSeatHoldMinutes", "Rooms", "Seat hold in a friends' room", "How long someone who is away, such as in Messages to invite a friend, keeps their place in a friends' room.", SettingKind.Number, "20", 0, 1440, Unit: "minutes"),
        new("UpdateWaitSeconds", "Rooms", "Wait for updates between races", "When the game is updated while a room is open, the room waits this long for its players to get the new version and come back.", SettingKind.Number, "30", 0, 600, Unit: "seconds"),
        new("RoomIdleMinutes", "Rooms", "Empty room lifetime", "An empty friends' room is closed after this long. An empty public room closes after 5 minutes at most.", SettingKind.Number, "30", 0, 1440, Unit: "minutes"),
        new("HandoffMinutes", "Rooms", "Room link handoff", "A room link opened in Safari waits this long for the game on the Home Screen to pick it up.", SettingKind.Number, "10", 0, 1440, Unit: "minutes"),
        new("AppSeenDays", "Rooms", "Installed game memory", "A room link opened in the browser offers to open the installed game, not to install it, if the game was opened on that phone within this long.", SettingKind.Number, "30", 0, 3650, Unit: "days"),

        new("PrivateTrackPickSeconds", "Timers", "Private track vote", "Time after the first pick in a private race on multiple screens.", SettingKind.Number, "45", 0, 300, Unit: "seconds"),
        new("TrackPickSeconds", "Timers", "Track pick time", "How long everyone has to pick in public and legacy rooms.", SettingKind.Number, "20", 0, 300, Unit: "seconds"),
        new("ResultsSeconds", "Timers", "Results time", "How long the results stay up before the next race.", SettingKind.Number, "25", 0, 300, Unit: "seconds"),
        new("RaceStartLeadSeconds", "Timers", "Time before the countdown", "Time for the track vote result, loading, and the opening flyover.", SettingKind.Number, "12", 0, 60, Unit: "seconds"),
        new("FinishGraceSeconds", "Timers", "Time after the first finish", "The race ends this long after the first person crosses the line.", SettingKind.Number, "30", 0, 600, Unit: "seconds"),
        new("RaceMaxSeconds", "Timers", "Longest race", "A race ends this long after its start, whoever has finished.", SettingKind.Number, "480", 1, 3600, Unit: "seconds"),
        new("ShutdownDrainSeconds", "Timers", "Wait for races before an update", "When the server restarts for an update, races in progress get this long to finish first.", SettingKind.Number, "25", 0, MaxShutdownDrainSeconds, Unit: "seconds"),
        new("OwnerSilenceSeconds", "Timers", "Silence before an AI racer takes over", "A kart whose device has been quiet this long is driven by an AI racer until it comes back.", SettingKind.Number, "2", 0.1, 60, Unit: "seconds"),

        new("PublicWaitSeconds", "Public races", "Maximum wait for more racers", "Once two players are here, wait up to this long before the track vote. A full room votes right away.", SettingKind.Number, "30", 0.1, 600, Unit: "seconds"),
        new("PublicTrackOfferCount", "Public races", "Tracks on offer", "How many tracks a public room votes between.", SettingKind.Integer, "3", 1, 12),
        new("PublicCc", "Public races", "Engine class", "The engine class for public races.", SettingKind.Choice, "150", Choices: ["50", "100", "150", "200"], Unit: "cc"),
        new("PublicLevel", "Public races", "AI skill", "How well the AI racers drive in public races.", SettingKind.Choice, "normal", Choices: ["easy", "normal", "hard"]),

        new("ValuationBaseDollars", "Ratings", "Starting valuation", "The valuation of a brand-new player.", SettingKind.Number, "1000000", 1, 1e12, Unit: "dollars"),
        new("ValuationDoublingPoints", "Ratings", "Points per doubling", "How many rating points double a valuation.", SettingKind.Number, "4", 0.1, 100, Unit: "points"),
        new("CpuMuEasy", "Ratings", "Easy AI rating", "The fixed skill an easy AI racer counts as.", SettingKind.Number, "20", 0, 50),
        new("CpuMuNormal", "Ratings", "Normal AI rating", "The fixed skill a normal AI racer counts as.", SettingKind.Number, "24", 0, 50),
        new("CpuMuHard", "Ratings", "Hard AI rating", "The fixed skill a hard AI racer counts as.", SettingKind.Number, "27", 0, 50),
        new("CpuSigma", "Ratings", "AI uncertainty", "How unsure the rating is about an AI racer. Smaller is surer.", SettingKind.Number, "1.5", 0.1, 10),
        new("TrackMinRaceSeconds", "Ratings", "Fastest believable race", "A finish faster than this on a track is left out of the rating. Leave a track empty for no check.", SettingKind.TrackSeconds, "", Unit: "seconds"),

        new("MaxPairings", "Phone controllers", "Most screens at once", "New screens are refused once this many have phones paired or a code showing.", SettingKind.Integer, "300", 1, 10000),
        new("WrongCodesPerAddress", "Phone controllers", "Wrong codes in 10 minutes", "After this many wrong codes, phones on one network cannot join a screen until the 10 minutes are up.", SettingKind.Integer, "40", 1, 10000),
        new("PairingIdleMinutes", "Phone controllers", "Code lifetime with no phones", "A screen gets a new code after this long without a phone.", SettingKind.Number, "60", 0, 1440, Unit: "minutes"),

        new("ShareKeepDays", "Sharing", "Share link lifetime", "A shared result's link and picture are kept this long. Older links open the game's home.", SettingKind.Integer, "60", 1, 3650, Unit: "days"),
        new("SharesPerHour", "Sharing", "Shares per player per hour", "More shares than this from one player in an hour are refused.", SettingKind.Integer, "30", 1, 10000),
        new("ShareMaxKilobytes", "Sharing", "Largest share picture", "Bigger pictures are refused. The game sends about 120 KB.", SettingKind.Integer, "400", 50, 5000, Unit: "KB"),

        new("AnalyticsKeepDays", "Analytics", "Analytics lifetime", "Visits and their events are kept this long after the visit was last seen.", SettingKind.Integer, "730", 1, 3650, Unit: "days"),
        new("AnalyticsEventsPerVisit", "Analytics", "Events per visit", "Events past this many in one visit are not stored. A long visit sends a few hundred.", SettingKind.Integer, "5000", 100, 100000),
        new("AnalyticsBatchesPerAddress", "Analytics", "Reports per address in 10 minutes", "More reports than this from one network address are refused. One game sends about 10.", SettingKind.Integer, "1200", 10, 100000),
        new("AdminTimeZone", "Analytics", "Your time zone", "Every date in the admin is in this time zone, and so is every day that is counted.", SettingKind.TimeZone, OwnerTime.Default),

        new("ProblemCrashFreePercent", "Problems", "Crash-free visits, at least", "With fewer visits than this free of crashes in the last 24 hours, the game counts as crashing: on the Problems page, in the problems command, and for the server's watch.", SettingKind.Number, "99", 0, 100, Unit: "percent"),
        new("ProblemVanishedPercent", "Problems", "Visits that end without a word, at most", "A page that was on the screen and is never heard of again may be a crash, a browser forced to quit, or an empty battery. More than this in 24 hours counts as a problem.", SettingKind.Number, "5", 0, 100, Unit: "percent"),
        new("ProblemMinVisits", "Problems", "Visits before a rate counts", "With fewer visits than this in the last 24 hours, the two rates above are taken from the last 7 days. With fewer in those too, they say nothing.", SettingKind.Integer, "20", 1, 100000),
        new("ProblemMinHitVisits", "Problems", "Visits it has to happen in", "However high the rate, crashes in fewer visits than this are no alarm, and neither are visits that end without a word.", SettingKind.Integer, "3", 1, 1000),
        new("ProblemMinHitPeople", "Problems", "People it has to happen to", "Nor are they an alarm while they happened to fewer people than this.", SettingKind.Integer, "2", 1, 1000),
        new("ProblemNewHours", "Problems", "A problem is new for", "A problem that nobody had before, or that is back after it was fixed, is pointed out for this long.", SettingKind.Integer, "24", 1, 720, Unit: "hours"),
        new("ProblemNewPeople", "Problems", "People before it is pointed out", "A new problem is pointed out once this many people had it.", SettingKind.Integer, "1", 1, 1000),
        new("ProblemReportsPerVisit", "Problems", "Reports per visit", "Reports past this many from one visit are not kept.", SettingKind.Integer, "40", 1, 1000),
        new("ProblemKeepDays", "Problems", "Problem lifetime", "Reports, and what is needed to read the code they name, are kept this long. A report goes earlier when its visit does.", SettingKind.Integer, "365", 1, 3650, Unit: "days"),

        new("FrontPageTotalsFrom", "Website", "Show race totals from", "The front page shows its totals, and the most raced track and mogul, once this many races have been finished. Until then it leaves them out. A change takes up to five minutes to show.", SettingKind.Integer, "1000", 0, 1000000000, Unit: "finishes"),

        new("Tracks", "Content", "Tracks", "Track ids, separated by commas. The ones that can be raced online: picked in a friends’ room, offered in a public one, or drawn at random.", SettingKind.List, string.Join(", ", AllTracks)),
        new("Cups", "Content", "Cups", "One cup per line: the cup id, a colon, and its four track ids.", SettingKind.Map,
            "seed: silicon-valley, bliss-hills, crypto-cove, datacenter-dash\nunicorn: capitol-hill, burning-circuit, mars-colony, singularity-speedway\noffshore: davos, international-waters, wework-memorial, boring-tunnel"),
        new("Racers", "Content", "Racers", "Racer ids, separated by commas.", SettingKind.List,
            "elon, sam, zuck, bezos, jensen, satya, dario, demis, trump, cook, larrysergey, bill, thiel, holmes, ellison, murdoch"),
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
                    if (vals.Count != 1 || !double.TryParse(vals[0], NumberStyles.Float, Inv, out var s) || s < 0 || s > 3600)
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
