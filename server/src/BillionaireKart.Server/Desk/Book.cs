using System.Data.Common;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Problems;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace BillionaireKart.Server.Desk;

/// <summary>Something that happened at a moment: a visit, a race, or a problem's report. A race knows its visit, a report too where it has one, and
/// a visit its person, so anything known of one can narrow or arrange the others (Cube.cs).</summary>
public abstract class Fact
{
    public DateTimeOffset At { get; init; }
    /// <summary>On the owner's clock.</summary>
    public DateOnly Day { get; init; }
    public int Hour { get; init; }
    public Visit? V { get; init; }
    public Person? P { get; init; }
}

public sealed class Visit : Fact
{
    public Guid Id { get; init; }
    public Guid Visitor { get; init; }
    public Guid? Player { get; init; }
    public DateTimeOffset Last { get; init; }
    public double Minutes { get; init; }
    /// <summary>How long they read the website, on a visit that never got to the game.</summary>
    public double Reading { get; init; }
    public bool Opened { get; init; }
    /// <summary>The days it counts on: the one it began on, and any later one on which it still went on. So whoever plays after midnight has played today.</summary>
    public DateOnly[] Days { get; internal set; } = [];
    public bool On(DateOnly day) => Days.Length == 1 ? Days[0] == day : Array.IndexOf(Days, day) >= 0;
    public bool On(Span span) { foreach (var d in Days) if (span.Has(d)) return true; return false; }
    /// <summary>How much of its time was on the days on which it counts. What is known is the time in all, so a visit over midnight is parted as the clock parts it.</summary>
    internal double MinutesIn(Func<Visit, DateOnly, bool> there)
    {
        if (Days.Length == 1) return Minutes; double all = (Last - At).TotalMinutes, part = 0; if (all <= 0) return there(this, Day) ? Minutes : 0;
        foreach (var d in Days) if (there(this, d)) { DateTimeOffset from = DeskClock.Begins(d), to = DeskClock.Begins(d.AddDays(1)); part += Math.Max(0, ((to < Last ? to : Last) - (from > At ? from : At)).TotalMinutes); }
        return Minutes * Math.Min(1, part / all);
    }
    /// <summary>It began on a later day than the first on which its person opened the game. All others are new, also one that goes on after midnight.</summary>
    public bool Back { get; internal set; }
    public bool Resumed { get; init; }
    /// <summary>"iPhone 16 Pro", "Windows PC": what it is called everywhere. In Safari every iPhone says only "iPhone".</summary>
    public string Model { get; init; } = "";
    /// <summary>phone, tablet, computer, or tv.</summary>
    public string Kind { get; init; } = "computer";
    /// <summary>"our app", "Home Screen", or the browser's name.</summary>
    public string App { get; init; } = "";
    public string? System { get; init; }
    /// <summary>Of our app: "iPhone 1.0.0 (3140)".</summary>
    public string? Version { get; init; }
    /// <summary>ios, ipados, macos, android, windows, or linux.</summary>
    public string? Edition { get; init; }
    public bool Beta { get; init; }
    /// <summary>How finely the game was drawn: ultra, high, medium, or low.</summary>
    public string? Quality { get; init; }
    /// <summary>The release it ran, where that is on record.</summary>
    public Release? Release { get; init; }
    public string? Country { get; init; }
    public string? Region { get; init; }
    public string? City { get; init; }
    public bool Roams { get; init; }
    public string? Provider { get; init; }
    public string? Connection { get; init; }
    public string? Language { get; init; }
    /// <summary>The touch steering that a new player was given at random, said of a visit with a race by touch.</summary>
    public string? Given { get; init; }
    /// <summary>The page of the website it began on.</summary>
    public string? Landed { get; init; }
    /// <summary>The same, with which guide it was: "guide:davos", "download:mac".</summary>
    public string? Began { get; internal set; }
    /// <summary>Where the copy of our app came from: testflight, apple (either of the two, which older ones do not say), play, amazon, steam, direct, dev, or other.</summary>
    public string? Got { get; init; }
    /// <summary>How this visit came, as <see cref="Person.Came"/> says it of the first.</summary>
    public Came Came { get; private set; } = Came.Unknown;
    public Came CameBy { init => Came = value; }
    internal void Rename(string link) => Came = Came with { Label = link };
    /// <summary>Seconds until the title was up.</summary>
    public double? Load { get; internal set; }
    /// <summary>How many events are on record for it. While that stays, so does everything they tell.</summary>
    public int Events { get; init; }
    /// <summary>All that was done, in order, as the events tell it. This is most of what is on record, so it is kept once and small, and everything below is read from it.</summary>
    internal Moment[] Done { get; set; } = [];
    /// <summary>What was done besides racing, in order: "page:front", "share", "tv_on". <see cref="Tale"/> puts it in words.</summary>
    public IEnumerable<string> Did => Done.Where(m => !m.Of.Passing && m.Of.Key != Note.Loaded).Select(m => m.Of.Key).Distinct();
    /// <summary>The same with when it was and what it was about, and the moment the game was up.</summary>
    public IReadOnlyList<Note> Notes => [.. Done.Where(m => !m.Of.Passing).DistinctBy(m => m.Of).Select(m => new Note(m.Of.Key, m.At, m.Of.About))];
    /// <summary>The same with every time it was done, and a few things that only matter in their order: "play", "menu", "end" (a race's), "cup". <see cref="Deeds"/> reads them.</summary>
    public IEnumerable<(string What, DateTimeOffset At)> Moments => Done.Select(m => (m.Of.Key, (DateTimeOffset)m.At));
    public List<RaceRun> Races { get; } = [];
    public List<Report> Reports { get; } = [];
    public List<Stay> Stays { get; } = [];
    public List<TvTry> TvTries { get; } = [];
    /// <summary>Their app or page was heard of just now, when the book was made. It is made again when somebody comes or goes (<see cref="DeskBooks"/>).</summary>
    public bool Here { get; init; }
}

/// <summary>Something that can be done, and about what. All visits share these, as there are few different ones.</summary>
/// <param name="Passing">It says little by itself, and only matters in the order of things.</param>
public sealed record Doing(string Key, string? About, bool Passing);
/// <summary>One time that something was done.</summary>
public readonly record struct Moment(Doing Of, DateTime At);

/// <summary>Something done on a visit besides racing: once for each thing it was about. That is how a result was shared ("copied"), how somebody was invited and
/// through what ("shared Messages"), whose result was opened (the picture's id), which cup and its place ("dotcom 2"), or whose license was looked at.</summary>
public sealed record Note(string Key, DateTimeOffset At, string? About)
{
    public const string Loaded = "boot";
}

/// <summary>One try to get the game onto a TV: whether it got there, why not (TvWords.Failure), and how the TV was connected, where that is known.</summary>
/// <param name="Seconds">How long it was there, and <paramref name="Ending"/> why it left (TvWords.Ending). Null while that is not known.</param>
public sealed record TvTry(DateTimeOffset At, bool Worked, string? Why, string? Link, double? Seconds = null, string? Ending = null)
{
    /// <summary>It got there and was gone again within a minute, though nobody asked for that.</summary>
    public bool CutOut => Worked && Seconds < 60 && Ending is "lost" or "closed" or "controller";
    public bool Stayed => Worked && !CutOut;
}

/// <summary>A time in an online room, and who else was there meanwhile.</summary>
public sealed record Stay(string Code, bool Public, DateTimeOffset From, DateTimeOffset? To, List<Person> With);

public sealed class RaceRun : Fact
{
    public long Id { get; init; }
    public string? Track { get; init; }
    public string? Racer { get; init; }
    /// <summary>race, cup, or timetrial.</summary>
    public string Mode { get; init; } = "race";
    public string? Cc { get; init; }
    /// <summary>easy, normal, or hard, where there were AI racers.</summary>
    public string? Skill { get; init; }
    public bool Online { get; init; }
    public string? Room { get; init; }
    public string? Controls { get; init; }
    /// <summary>How the touch controls steered, as the game calls the setting: "classic", "smooth". "grip" is No drift, "tilt" was steered by tilting, and "mixed" changed on the way.</summary>
    public string? Steering { get; init; }
    public bool OnTv { get; init; }
    /// <summary>People in the race, with those who share a screen or are in the room.</summary>
    public int Humans { get; init; } = 1;
    public int Field { get; init; } = 8;
    public int Laps { get; init; } = 3;
    /// <summary>finished, restarted, quit, crashed (a crash is on record for it), closed (no end was heard of), or going (still being driven).</summary>
    public string End { get; internal set; } = "closed";
    public int? Place { get; init; }
    public double? Seconds { get; init; }
    /// <summary>What the race's clock said when it was last heard of, in seconds: it starts at GO and stands still in a pause.</summary>
    public double? Drove { get; init; }
    /// <summary>That was the very end. Of a game that crashed only the last mark on the way is known, and it went on for some time after it.</summary>
    public bool DroveAll { get; init; }
    /// <summary>How far it got, 0 to 1.</summary>
    public double Progress { get; init; }
    public double? Fps { get; init; }
    public double? Slow { get; init; }
    public double? Falls { get; init; }
    public double? Walls { get; init; }
    /// <summary>When its end was heard of.</summary>
    public DateTimeOffset? Ended { get; init; }
    public bool Finished => End == "finished";
    /// <summary>Given up, or the game crashed or was closed.</summary>
    public bool Early => End is "quit" or "crashed" or "closed";
    /// <summary>It has ended, and so is one of the starts that a share is taken of.</summary>
    public bool Over => End != "going";
    /// <summary>When it was finished, as far as that is known.</summary>
    public DateTimeOffset Until => Ended ?? At.AddSeconds(Seconds ?? 0);
    public int Lap => Math.Min(Laps, (int)(Progress * Laps) + 1);
    /// <summary>The person's next race, when it was on the same day.</summary>
    public RaceRun? Next { get; internal set; }
    /// <summary>The person's first race of all.</summary>
    public bool First { get; internal set; }
    /// <summary>The race online that this was one person's part of.</summary>
    public Meet? Meet { get; internal set; }
    /// <summary>The race itself: online, everybody's start in it is the same one.</summary>
    public object Race => (object?)Meet ?? this;
    /// <summary>How many races these starts were.</summary>
    public static int Races(IEnumerable<RaceRun> starts) => starts.Select(r => r.Race).Distinct().Count();
}

/// <summary>One race online, with everyone who drove in it, and the rated race on record that it was.</summary>
public sealed class Meet
{
    public DateTimeOffset At { get; init; }
    public DateOnly Day { get; init; }
    public string Room { get; init; } = "";
    public string? Track { get; init; }
    public bool Public { get; internal set; }
    public List<RaceRun> Runs { get; } = [];
    public Rated? Rated { get; internal set; }
    /// <summary>The address's name for it: the first of its runs, or the rated race where no run is on record.</summary>
    public string Key => Runs.Count > 0 ? "o" + Runs[0].Id : "x" + Rated!.Id;
}
public sealed record Rated(long Id, bool Voided, List<RaceResult> Results) { public int Cc { get; init; } public Rooms.CpuLevel Level { get; init; } public DateTimeOffset Ended { get; init; } }

public sealed class Report : Fact
{
    public long Id { get; init; }
    public required Trouble Problem { get; init; }
    public Release? Release { get; init; }
    public string? Track { get; init; }
    public bool OnTv { get; init; }
    public bool InRace { get; init; }
    public string? Sure { get; init; }
    public string Model { get; init; } = "";
    public string? System { get; init; }
    public string? Version { get; init; }
    public string? On { get; init; }
    /// <summary>What it was played in, as a visit says it: "our app", or the browser. A report without a visit says it by itself.</summary>
    public string? App => V?.App ?? (On?.EndsWith(" app", StringComparison.Ordinal) == true ? "our app" : On?.Split(" on ")[0] is { Length: > 0 } browser ? browser : null);
    /// <summary>The release it was on, or else the one that was live then.</summary>
    public Release? OnRelease => Release ?? V?.Release;
    /// <summary>A crash that is certain or likely, as the watch counts it. An app tells of its own a second time, with what only it knows, and a page that was never heard of again may only have been closed.</summary>
    public bool Crash => Problem.Kind == ProblemKind.Crash && Sure is "certain" or "likely";
}

/// <summary>A problem, with its reports from people (tests are apart, in <see cref="ProblemBook"/>).</summary>
public sealed class Trouble
{
    public long Id { get; init; }
    public ProblemKind Kind { get; init; }
    public string Title { get; init; } = "";
    public string? Where { get; init; }
    public ProblemStatus Status { get; internal set; }
    /// <summary>Fixed in every release from this moment on. A report from one of those opens it again.</summary>
    public DateTimeOffset? FixedFrom { get; internal set; }
    public DateTimeOffset? FixedAt { get; internal set; }
    public DateTimeOffset? ReopenedAt { get; internal set; }
    public DateTimeOffset Arrived { get; internal set; } = DateTimeOffset.MaxValue;
    public List<Report> Reports { get; } = [];
    public DateTimeOffset First => Reports[0].At;
    public DateTimeOffset Last => Reports[^1].At;
    /// <summary>crash, gone, start, error, file, picture, freeze, online, app, or tv: how the admin groups them. Only what counts as a crash is one: what an app tells of it afterwards is "app".</summary>
    public string Group => _group ??= Kind switch
    {
        ProblemKind.Crash => Reports.Count == 0 || Reports.Exists(r => r.Crash) ? "crash" : "app", ProblemKind.Vanished => "gone", ProblemKind.Start or ProblemKind.Late => "start", ProblemKind.Error => "error", ProblemKind.File => "file", ProblemKind.Picture or ProblemKind.Shader => "picture",
        ProblemKind.Freeze => "freeze", ProblemKind.Online or ProblemKind.Refused => "online", ProblemKind.App => "app", ProblemKind.Tv => "tv", _ => throw new ArgumentOutOfRangeException(nameof(Kind)),
    };
    string? _group;
    /// <summary>The release it was first seen in: the one that its first report ran, or else the one that was live then.</summary>
    public Release? Born { get; internal set; }
    /// <summary>First seen in the live release.</summary>
    public bool IsNew { get; internal set; }
    /// <summary>Open again after a fix, since the live release. It is counted as that, and not as new.</summary>
    public bool IsBack { get; internal set; }
    public bool Open => Status == ProblemStatus.Open;
}

/// <summary>A version of the site and when it went live. People know it by that time.</summary>
public sealed record Release(string Sha, DateTimeOffset At, bool Live, string Name)
{
    /// <summary>What the address calls it.</summary>
    public string Key => Sha.Length > 7 ? Sha[..7] : Sha;
}

/// <summary>How somebody came: a label that is the same everywhere, what kind of way it is, and the tag of a link that the owner posted.</summary>
public sealed record Came(string Label, string How, string? Link = null)
{
    public static readonly Came Unknown = new("Not known", "unknown"), App = new("Our app", "app");
}

public enum NameKind { Mine, Typed, Online, Label }
public sealed record OnlineName(Guid Id, string Name, double Mu, double Sigma, int Rated, DateTimeOffset Made, DateTimeOffset? BannedAt, DateTimeOffset LastSeen) { public bool Banned => BannedAt != null; }
/// <param name="Visits">In how many visits the game was opened on it.</param>
public sealed record Device(Guid Visitor, string Label, string Kind, string App, string? System, bool Beta, DateTimeOffset Last, int Visits);
public sealed record Spot(string? City, string? Country, DateTimeOffset From, DateTimeOffset To)
{
    public string CountryName => Country is { } c ? Countries.Name(c) : "";
    /// <summary>"Seattle, United States", as far as it is known.</summary>
    public string Full => string.Join(", ", new[] { City, CountryName }.Where(x => !string.IsNullOrEmpty(x)));
}

/// <summary>One human, with every device and online name known to be theirs (SamePerson.cs).</summary>
public sealed class Person
{
    public Guid Id { get; init; }
    /// <summary>The browser or app they were last seen in, by which the admin's own words about them are kept.</summary>
    public Guid Visitor { get; internal set; }
    /// <summary>What they are called everywhere: the owner's own name for them, the one they type with friends, their online name, or where and on what they first came. That last one never changes.</summary>
    public string Name { get; internal set; } = "";
    public NameKind NameIs { get; internal set; }
    public string Label { get; internal set; } = "";
    public bool Star => NameIs == NameKind.Mine;
    public IReadOnlyList<string> Typed { get; internal set; } = [];
    public IReadOnlyList<OnlineName> Online { get; internal set; } = [];
    public bool You { get; internal set; }
    public bool Banned => Online.Any(o => o.Banned);
    /// <summary>The racer they drive most.</summary>
    public string? Face { get; internal set; }
    /// <summary>Where the owner says they live.</summary>
    public (string? City, string? Country)? Home { get; internal set; }
    /// <summary>Where they are, and since when.</summary>
    public Spot? Now { get; internal set; }
    /// <summary>Where they have played, in order.</summary>
    public List<Spot> Places { get; } = [];
    public IReadOnlyList<Device> Devices { get; internal set; } = [];
    public List<Visit> Visits { get; } = [];
    /// <summary>Every start of theirs, in order.</summary>
    public List<RaceRun> Races { get; } = [];
    /// <summary>How many races those were: somebody on two devices is in a race once.</summary>
    public int Raced { get; internal set; }
    public DateTimeOffset First => Visits[0].At;
    public DateTimeOffset Last { get; internal set; }
    /// <summary>The days on which a visit began in which they opened the game.</summary>
    public SortedSet<DateOnly> Days { get; } = [];
    public DateOnly? FirstPlayed { get; internal set; }
    /// <summary>The touch steering that they were given at random when they were new, whatever they chose later. Null for whoever had raced by touch before, or never did.</summary>
    public string? Given { get; internal set; }
    public DateOnly FirstDay => FirstPlayed ?? Visits[0].Day;
    public bool Here { get; internal set; }
    public Came Came { get; internal set; } = Came.Unknown;
    public Person? By { get; internal set; }
    public Told ByHow { get; internal set; }
    public List<Person> Brought { get; } = [];
    public List<Bond> Bonds { get; } = [];
    /// <summary>The visits in which they opened the game, which every figure counts as visits, and the time in those. The others were only to the website.</summary>
    public int Played { get; internal set; }
    public double Minutes { get; internal set; }
    /// <summary>A friend of the owner's: named by them, brought by them, or on two days in a room with them.</summary>
    public bool Friend { get; internal set; }
    public string Key => Id.ToString();
}
/// <summary>Somebody they know from the game, and how.</summary>
public sealed record Bond(Person Who, Tie Tie)
{
    public bool Together => Tie.Together;
    /// <summary>Only a guess: the same city and provider.</summary>
    public bool Maybe => Tie.Maybe && !Tie.Real;
}

/// <param name="Opened">Everybody else who opened it.</param>
/// <param name="Brought">Those of them who had never been here before.</param>
/// <param name="Sent">The apps it was sent in, as far as they asked for its preview.</param>
public sealed record SharedPicture(string Id, Person? By, DateTimeOffset At, string Title, string? Track, string? Cup, int? Rank, List<Person> Opened, List<Person> Brought, IReadOnlyList<string> Sent);
/// <summary>A link of the owner's: what they made in the admin, or a tag that visits came with.</summary>
/// <param name="Label">What <see cref="Came"/> calls it: its name, unless a website or another link has that one.</param>
/// <param name="Site">Where it stands: "Reddit".</param>
/// <param name="At">When it was made, or first used.</param>
public sealed record PostedLink(string Tag, string Name, string Label, string Site, string Path, string Url, DateTimeOffset At, bool Made);

/// <summary>A machine, a test, or somebody the owner left out: in no figure, and no <see cref="Person"/>. All that is kept of one here is what the list of them says.</summary>
/// <param name="Why">A reason of Analytics/Testing.cs; "" from before reasons were kept.</param>
/// <param name="Name">What they are called, where there is a name for them.</param>
public sealed record LeftOut(Guid Id, Guid Visitor, string Why, int Visits, int Devices, DateTimeOffset Last, string Model, string Kind, string App, string? City, string? Country, string? Name, bool Star, string? Bot = null)
{
    public string Key => Id.ToString();
    /// <summary>"Mac, Chrome", or what a crawler calls itself.</summary>
    public string What => Bot ?? $"{Model}, {App}";
}

/// <summary>Everything on record at one moment, in memory. Every figure, list, and picture of the admin is counted from one of these, so they always agree.</summary>
public sealed class DeskBook
{
    /// <summary>Everybody who was heard of for the last time less than this ago is here now: a game or a page is heard of every half minute or so.</summary>
    public static readonly TimeSpan HereFor = TimeSpan.FromSeconds(150);
    /// <summary>A race that nobody heard the end of goes on for as long as this after its visit was heard of.</summary>
    public static readonly TimeSpan GoingFor = TimeSpan.FromMinutes(5);
    public DateTimeOffset Made { get; init; }
    /// <summary>Another number for every book, also after the server was started again: an open page knows by it that there is a newer one.</summary>
    public long Revision { get; private set; } = DateTimeOffset.UtcNow.Ticks;
    public DateOnly Begins { get; internal set; }
    public List<Person> People { get; } = [];
    public Dictionary<Guid, Person> ById { get; } = [];
    /// <summary>By person, browser or app, and online name.</summary>
    public Dictionary<Guid, Person> ByAny { get; } = [];
    public List<Visit> Visits { get; } = [];
    public Dictionary<Guid, Visit> VisitById { get; } = [];
    public List<RaceRun> Races { get; } = [];
    public Dictionary<long, RaceRun> RaceById { get; } = [];
    public List<Meet> Meets { get; } = [];
    /// <summary>Rated races that no visit on record drove in: only their results are known, and they have no runs. The latest first.</summary>
    public List<Meet> Unseen { get; } = [];
    /// <summary>What players in rated races are called who have no visit on record, and whether they are one of our tests.</summary>
    public Dictionary<Guid, (string Name, bool Test)> Strangers { get; } = [];
    /// <summary>When the owner last reset somebody's valuation, by online name.</summary>
    public Dictionary<Guid, DateTimeOffset> Resets { get; } = [];
    /// <summary>Every try to get into online play, and whether it worked. A lost connection that did not come back is no try.</summary>
    public List<(Visit V, DateOnly Day, bool Worked)> OnlineTries { get; } = [];
    public List<Report> Reports { get; } = [];
    public List<Trouble> Problems { get; } = [];
    /// <summary>The latest first.</summary>
    public List<Release> Releases { get; } = [];
    public Release? Live => Releases.Find(r => r.Live);
    public List<SharedPicture> Shares { get; } = [];
    public List<PostedLink> Links { get; } = [];
    /// <summary>What is in no figure (NotPlayers.cs), the latest first.</summary>
    public List<LeftOut> LeftOut { get; } = [];
    /// <summary>The website that a posted link stands on, by the link's label, for its small picture.</summary>
    public Dictionary<string, string> LinkSites { get; } = [];
    public Person? You { get; internal set; }
    /// <summary>Which of the server's own findings it has: who is one person (<see cref="SamePerson.Changes"/>), and who may be (<see cref="Twins.Changes"/>).</summary>
    internal int SameAsOf { get; init; }
    internal int AlikeAsOf { get; set; }
    /// <summary>What its visits, races, and reports have in common. The next book goes on with the same ones.</summary>
    internal Common Common { get; init; } = new();
    public Network Network { get; internal set; } = null!;
    /// <summary>Two people who are most likely one, and whom To do asks about.</summary>
    public IReadOnlyList<Twin> Alike { get; private set; } = [];
    /// <summary>How many more pairs are asked about once those are answered.</summary>
    public int AlikeLater { get; private set; }
    /// <summary>They have been looked for. Until then nobody can say how much there is to do.</summary>
    public bool AlikeKnown { get; private set; }
    /// <summary>Others may be one person than was known when it was made.</summary>
    internal void Suggest(IReadOnlyList<Twin> alike, int later, bool known) { (Alike, AlikeLater, AlikeKnown) = (alike, later, known); Anew(); }
    /// <summary>Something in it is different now: what was worked out from it is worked out again, and open pages hear of it.</summary>
    internal void Anew() => (_kept, Revision) = (new(), DateTimeOffset.UtcNow.Ticks);
    public TestFlightSnapshot? Beta { get; internal set; }
    public Dictionary<string, string> CityCountry { get; } = [];
    volatile System.Collections.Concurrent.ConcurrentDictionary<string, object> _kept = new();
    /// <summary>Something worked out from this book, kept as long as the book is.</summary>
    public T Keep<T>(string key, Func<T> make) where T : notnull => (T)_kept.GetOrAdd(key, _ => make());
    internal Handed HandOn() => new(Common, Visits.ToDictionary(v => v.Id, v => (v.Events, v.Done, v.Load)));
    public Person? Find(string? id) => Guid.TryParse(id, out var g) ? ByAny.GetValueOrDefault(g) : null;
}

/// <summary>What one book hands on to the next, so that only what is new has to be read, and the rest is not in memory twice.</summary>
sealed record Handed(Common Common, Dictionary<Guid, (int Events, Moment[] Done, double? Load)> Told);

/// <summary>Thousands of visits say "iPhone 16 Pro", "Seattle", or "page:front": each such thing is in memory once.</summary>
sealed class Common
{
    readonly Dictionary<string, string> _words = []; readonly Dictionary<Doing, Doing> _doings = []; readonly Dictionary<Came, Came> _ways = [];
    public string Word(string s) => One(_words, s);
    public Doing Doing(string key, string? about, bool passing) => One(_doings, new(key, about, passing));
    public Came Way(Came way) => One(_ways, way);
    static T One<T>(Dictionary<T, T> all, T x) where T : notnull { if (all.TryGetValue(x, out var one)) return one; all[x] = x; return x; }
}
