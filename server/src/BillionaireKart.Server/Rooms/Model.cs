namespace BillionaireKart.Server.Rooms;

public enum Phase { Lobby, Track, Race, Results }
public enum RaceMode { Single, Cup }
public enum CpuLevel { Easy, Normal, Hard }
/// <summary>Which other versions of the game a device can load (hello's "move"): only the one the site serves now (also
/// any page or app that does not say), any the site has, or none (a store build).</summary>
public enum Moves { Current, Any, None }

public static class Wire
{
    public static string Name(Phase p) => p switch
    {
        Phase.Lobby => "lobby",
        Phase.Track => "track",
        Phase.Race => "race",
        Phase.Results => "results",
        _ => throw new ArgumentOutOfRangeException(nameof(p)),
    };

    public static string Name(RaceMode m) => m switch
    {
        RaceMode.Single => "single",
        RaceMode.Cup => "cup",
        _ => throw new ArgumentOutOfRangeException(nameof(m)),
    };

    public static string Name(CpuLevel l) => l switch
    {
        CpuLevel.Easy => "easy",
        CpuLevel.Normal => "normal",
        CpuLevel.Hard => "hard",
        _ => throw new ArgumentOutOfRangeException(nameof(l)),
    };

    public static bool TryMode(string? s, out RaceMode m) => TryParse(s, out m);
    public static bool TryLevel(string? s, out CpuLevel l) => TryParse(s, out l);

    /// <summary>Wire names are the enum names in lowercase; only exact lowercase names are accepted.</summary>
    static bool TryParse<T>(string? s, out T value) where T : struct, Enum
    {
        value = default;
        if (s == null || s.Length == 0 || s != s.ToLowerInvariant() || s.Any(char.IsDigit)) return false;
        return Enum.TryParse(s, ignoreCase: true, out value) && Enum.IsDefined(value);
    }

    public static readonly int[] CcChoices = [50, 100, 150, 200];
    public static readonly int[] CupPoints = [15, 12, 10, 8, 6, 4, 2, 1];
    public const string RoomCodeLetters = "BCDFGHJKLMNPQRSTVWXZ";
    public const int Proto = 1;
    /// <summary>The oldest client protocol still accepted: the one before the current, so a cached client survives a deploy.</summary>
    public const int MinProto = 1;   // becomes Proto - 1 at the first protocol change
    public const int MaxTextBytes = 4096;
    public const int MaxBinaryBytes = 256;
    public const int MaxFramesPerSecond = 400;
}

public sealed class Rules
{
    public RaceMode Mode { get; set; } = RaceMode.Single;
    public string? Cup { get; set; }
    public int Cc { get; set; } = 150;
    public CpuLevel Level { get; set; } = CpuLevel.Normal;
    public bool Cpus { get; set; } = true;
    public bool Nearby { get; set; } = true;
}

public sealed class Member
{
    public required PlayerInfo Player { get; set; }
    public Guid Id => Player.Id;
    // Extra people sharing a device keep separate karts but have only one socket and player account between them.
    public Guid? LocalTo { get; init; }
    public string? Local { get; init; }
    public Guid Device => LocalTo ?? Id;
    public bool DisplayOnly { get; set; }
    public string? Kind { get; set; }
    public string? Label { get; set; }
    public string? ScreenHint { get; set; }
    public string? Racer { get; set; }
    /// <summary>A typed name, private rooms only. The room shows it; the admin's pages read it from the stay (RoomLog). Never logged.</summary>
    public string? Name { get; set; }
    // Null: own view. Self: offering split screen. Other member: viewing my own kart there.
    public Guid? Screen { get; set; }
    public bool Showing { get; set; }
    /// <summary>That screen can show the hints of the phones that steer on it. An older copy of the game cannot.</summary>
    public bool Hints { get; set; }
    public bool Ready { get; set; }
    public Connection? Conn { get; set; }
    public bool Connected => Conn != null;
    /// <summary>The socket stayed open but stopped answering between races.</summary>
    public bool Idle { get; set; }
    public bool Spectating { get; set; }
    public string? Track { get; set; }
    public long JoinedAt { get; set; }
    /// <summary>This stay in the room log, and the room's races driven in it.</summary>
    public Guid Stay { get; set; }
    public List<int> Raced { get; } = [];
    public long ConnectedSince { get; set; }
    public long DisconnectedAt { get; set; }
    public long LastFrameAt { get; set; }
    /// <summary>The race version of their copy of the game, and which others it can load, as their latest connection said.</summary>
    public string Version { get; set; } = "";
    public Moves Moves { get; set; }
    /// <summary>Told to load this version, and not back with it yet: the room waits for them until <see cref="MoveBy"/>.</summary>
    public string? MovingTo { get; set; }
    public long MoveBy { get; set; }
    /// <summary>The connection that was told: a new one (a page that came back on yet another version) is told again.</summary>
    public Connection? Told { get; set; }
    /// <summary>In a race with their pause menu open (or the game in the background): their kart drives itself. Shown to the others.</summary>
    public bool Away { get; set; }
}

public sealed class Slot
{
    public int Index { get; init; }
    public required string Racer { get; init; }
    public Guid? Member { get; init; }
    public Guid? Device { get; init; }
    public CpuLevel? Level { get; init; }
    public Guid Owner { get; set; }
    public bool HasSnapshot { get; set; }
    public float Distance { get; set; }
    public uint Step { get; set; }
    /// <summary>The latest snapshot as it arrived, for a device that comes into the race later.</summary>
    public byte[]? Frame { get; set; }
}

public sealed record FinishEntry(int Slot, double Time)
{
    public int Rank { get; set; }
}

public sealed class RaceState
{
    public int N { get; init; }
    public required string TrackId { get; init; }
    public bool RandomPick { get; init; }
    public int Seed { get; init; }
    public long StartAt { get; init; }
    public bool SoloFill { get; init; }
    public List<Slot> Slots { get; } = [];
    public List<FinishEntry> Finished { get; } = [];
    public long? FirstHumanFinishAt { get; set; }
}

public sealed class CupState
{
    // A local cup can have fewer than eight karts. Preserve the same field across the handoff.
    public int? LocalFieldSize { get; set; }
    public int Index { get; set; }
    public required List<string> Tracks { get; init; }
    public Dictionary<string, int> Totals { get; } = [];
    /// <summary>Each racer's finish in every race of the cup (index = race; 0 = did not race), for the countback on a points tie.</summary>
    public Dictionary<string, int[]> Places { get; } = [];
    /// <summary>The cup stopped before its last race because everyone else left a room without CPUs.</summary>
    public bool Ended { get; set; }
    /// <summary>Kept for the whole cup so the CPU field (and its totals) stays the same. Not sent.</summary>
    public List<string> CpuRacers { get; } = [];
}

public sealed record ResultRow(int Slot, string Racer, Guid? Member, int Rank, double? Time, bool Estimated, int Points,
    long? Before, long? After);

public sealed record LastResults(string TrackId, List<ResultRow> Results);
