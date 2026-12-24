using System.Globalization;
using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>Who knows a value: anything that happened (its day), the person, the visit, the race, or the report.</summary>
public enum Knows { Row, Person, Visit, Race, Report }

/// <summary>Something that figures can be arranged and narrowed by. Values are short keys that stand in addresses; <see cref="Label"/> puts one in words.</summary>
public sealed record Dim(string Key, string Name, Knows At, Func<Fact, string?> Of)
{
    /// <summary>For a tab, where there is no room for the name.</summary>
    public string? Short { get; init; }
    public string Tab => Short ?? Name;
    /// <summary>Where it stands in a list of things to choose from: When, Who, Device, Race, or Problem.</summary>
    public string Group { get; init; } = "When";
    /// <summary>Its values follow each other in time, and a gap is shown as a gap.</summary>
    public bool Time { get; init; }
    /// <summary>Values that have an order of their own. The others go by how much there is of each.</summary>
    public Func<DeskBook, IReadOnlyList<string>>? Order { get; init; }
    /// <summary>Its values stand side by side as columns, and not below each other as rows.</summary>
    public bool Upright { get; init; }
    /// <summary>All of <see cref="Order"/> is shown, also where there is nothing.</summary>
    public bool Whole { get; init; }
    public Func<DeskBook, string, string> Label { get; init; } = (_, v) => v;
    /// <summary>How a value sounds in a sentence about people or races: "in the United States", "on phones".</summary>
    public Func<DeskBook, string, string>? Phrase { get; init; }
    public string Say(DeskBook b, string v) => Phrase?.Invoke(b, v) ?? Label(b, v);
}

public static class Dims
{
    static readonly string[] Hours = [.. Enumerable.Range(0, 24).Select(h => h.ToString(CultureInfo.InvariantCulture))], Week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    static Func<DeskBook, IReadOnlyList<string>> Fixed(params string[] all) => _ => all;
    static string Word(string v, params (string, string)[] words) => words.FirstOrDefault(w => w.Item1 == v).Item2 ?? v;
    static string Clock(string h) => int.TryParse(h, out int n) ? n switch { 0 => "12 AM", < 12 => $"{n} AM", 12 => "12 PM", _ => $"{n - 12} PM" } : h;
    public static string Day(DateOnly d) => Span.Key1(d);
    public static DateOnly? DayOf(string v) => DateOnly.TryParseExact(v, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;
    public static DateOnly Monday(DateOnly d) => d.AddDays(-(((int)d.DayOfWeek + 6) % 7));
    static string WeekOf(string v) => DayOf(v) is { } d ? "Week of " + Desk.Say.Date(d) : v;
    static readonly HashSet<string> The = ["US", "GB", "NL", "PH", "AE", "DO", "MV", "BS", "KY", "FK", "SC", "SB", "MH", "CF", "CD", "CG", "GM", "CC", "CK", "FO", "VG", "VI", "TC"];

    public static string? CityKey(Visit v) => v.City == null ? null : v.Region == null ? $"{v.City}|{v.Country}" : $"{v.City}|{v.Region}|{v.Country}";
    /// <summary>The city alone, and with its region where another one has the same name ("Portland, Oregon").</summary>
    static string City(DeskBook b, string v)
    {
        var p = v.Split('|'); bool twice = b.CityCountry.Keys.Any(k => k != v && k.StartsWith(p[0] + "|", StringComparison.Ordinal));
        return !twice || p.Length < 2 ? p[0] : $"{p[0]}, {(p.Length > 2 ? p[1] : Countries.Name(p[^1]))}";
    }
    static string Language(string v) => Languages.GetValueOrDefault(v, v.ToUpperInvariant());
    static readonly Dictionary<string, string> Languages = new()
    {
        ["en"] = "English", ["es"] = "Spanish", ["pt"] = "Portuguese", ["fr"] = "French", ["de"] = "German", ["it"] = "Italian", ["nl"] = "Dutch", ["pl"] = "Polish", ["sv"] = "Swedish", ["da"] = "Danish", ["nb"] = "Norwegian", ["no"] = "Norwegian", ["fi"] = "Finnish", ["cs"] = "Czech", ["sk"] = "Slovak", ["hu"] = "Hungarian", ["ro"] = "Romanian", ["bg"] = "Bulgarian",
        ["el"] = "Greek", ["tr"] = "Turkish", ["ru"] = "Russian", ["uk"] = "Ukrainian", ["he"] = "Hebrew", ["ar"] = "Arabic", ["fa"] = "Persian", ["hi"] = "Hindi", ["bn"] = "Bengali", ["ta"] = "Tamil", ["ur"] = "Urdu", ["id"] = "Indonesian", ["ms"] = "Malay", ["fil"] = "Filipino", ["tl"] = "Filipino", ["vi"] = "Vietnamese", ["th"] = "Thai", ["km"] = "Khmer", ["zh"] = "Chinese", ["ja"] = "Japanese", ["ko"] = "Korean",
        ["hr"] = "Croatian", ["sr"] = "Serbian", ["sl"] = "Slovenian", ["et"] = "Estonian", ["lv"] = "Latvian", ["lt"] = "Lithuanian", ["ca"] = "Catalan", ["is"] = "Icelandic", ["af"] = "Afrikaans", ["sw"] = "Swahili",
    };

    // steps on the way in, and how long, how often, how many
    public const string FoundIt = "found", Opened = "opened", Started = "started", FinishedOne = "finished", Again = "again";
    public static readonly string[] Steps = [FoundIt, Opened, Started, FinishedOne, Again];
    /// <summary>How far somebody got in these visits: only the website, the game, a race, the finish, another race.</summary>
    public static int Far(IEnumerable<Visit> visits)
    {
        bool opened = false, done = false; int races = 0;
        foreach (var v in visits) { opened |= v.Opened; foreach (var r in v.Races) { races++; done |= r.Finished; } }
        return !opened && races == 0 ? 0 : races == 0 ? 1 : !done ? 2 : races < 2 ? 3 : 4;
    }
    static string? Among(double n, params (string Key, double Most)[] steps) => steps.First(s => n <= s.Most).Key;
    static readonly (string, double)[] ManyRaces = [("0", 0), ("1", 1), ("2", 2), ("3-5", 5), ("6-10", 10), ("11-", double.MaxValue)], ManyDays = [("1", 1), ("2", 2), ("3", 3), ("4-7", 7), ("8-", double.MaxValue)], Loads = [("0-2", 2), ("2-4", 4), ("4-7", 7), ("7-12", 12), ("12-", double.MaxValue)];
    static string Range(string v, string more) => v.EndsWith('-') ? $"More than {int.Parse(v[..^1], CultureInfo.InvariantCulture) - 1}{more}" : v.Contains('-') ? v.Replace("-", " to ") + more : v + more;
    static string LoadWord(string v) => v switch { "0-2" => "Under 2 s", "12-" => "Over 12 s", _ => v.Replace("-", " to ") + " s" };
    static string FarWord(string v) => Word(v, (FoundIt, "Only the website"), (Opened, "Did not race"), (Started, "Did not finish"), (FinishedOne, "Finished one"), (Again, "Raced again"));

    static string TrackName(string v) => Names.Track(v);
    public static string Page(string v) => v.Split(':') is ["guide", var track] ? $"{Names.Track(track)} guide" : v.Split(':') is ["download", var system] ? $"{Word(system, ("windows", "Windows"), ("linux", "Linux"), ("android", "Android"), ("ios", "iPhone and iPad"), ("mac", "Mac"), ("steam", "Steam Deck"))} download guide" : Entrance.Name(v);
    public static string OurApp(string v) => v == "other" ? "Unknown app" : BookLoader.EditionName(v) + " app";
    static string GotWord(string v) => Word(v, ("testflight", "TestFlight"), ("apple", "The App Store or TestFlight"), ("play", "Google Play"), ("amazon", "The Amazon Appstore"), ("steam", "Steam"), ("direct", "A download"), ("dev", "A test build"), ("other", "Somewhere else"));
    static string Release(DeskBook b, string v) => b.Releases.FirstOrDefault(r => r.Key == v)?.Name ?? v;
    static Person? Who(DeskBook b, string v) => b.Find(v);
    static string? TrackOf(Fact f) => f switch { RaceRun r => r.Track, Report x => x.Track, _ => null };

    public static readonly IReadOnlyList<Dim> List =
    [
        new("day", "Day", Knows.Row, f => Day(f.Day)) { Time = true, Upright = true, Label = (_, v) => DayOf(v) is { } d ? Desk.Say.DayName(d) : v, Phrase = (_, v) => DayOf(v) is { } d ? Desk.Say.OnDay(d) : v },
        new("week", "Week", Knows.Row, f => Day(Monday(f.Day))) { Time = true, Upright = true, Label = (_, v) => WeekOf(v), Phrase = (_, v) => "in the w" + WeekOf(v)[1..] },
        new("hour", "Hour of the day", Knows.Row, f => Hours[f.Hour]) { Short = "Hour", Upright = true, Whole = true, Order = Fixed(Hours), Label = (_, v) => Clock(v), Phrase = (_, v) => "around " + Clock(v) },
        new("weekday", "Day of the week", Knows.Row, f => Week[((int)f.Day.DayOfWeek + 6) % 7]) { Short = "Weekday", Upright = true, Whole = true, Order = Fixed(Week), Phrase = (_, v) => $"on {v}s" },

        new("where", "Country", Knows.Visit, f => (f as Visit)?.Country) { Group = "Who", Label = (_, v) => Countries.Name(v), Phrase = (_, v) => $"in {(The.Contains(v) ? "the " : "")}{Countries.Name(v)}" },
        new("region", "State or region", Knows.Visit, f => f is Visit { Region: not null } v ? $"{v.Region}|{v.Country}" : null) { Short = "Region", Group = "Who", Label = (_, v) => Countries.PlaceName(v), Phrase = (_, v) => "in " + Countries.PlaceName(v) },
        new("city", "City", Knows.Visit, f => f is Visit v ? CityKey(v) : null) { Group = "Who", Label = City, Phrase = (b, v) => "in " + City(b, v) },
        new("language", "Language", Knows.Visit, f => (f as Visit)?.Language) { Group = "Who", Label = (_, v) => Language(v), Phrase = (_, v) => $"with the game in {Language(v)}" },
        new("came", "Where they came from", Knows.Person, f => f.P?.Came.Label) { Short = "Source", Group = "Who", Phrase = (_, v) => v switch { "Our app" => "from our app", "Not known" => "from an unknown place", _ => "from " + (v.StartsWith("A ", StringComparison.Ordinal) ? "a" + v[1..] : v) } },
        new("landed", "First page", Knows.Person, f => f.P?.Visits[0].Began) { Group = "Who", Label = (_, v) => Page(v), Phrase = (_, v) => $"who began on “{Page(v)}”" },
        new("back", "New or came back", Knows.Row, f => f.P == null ? null : f.P.FirstPlayed is { } d && f.Day > d ? "back" : "new") { Short = "New or back", Group = "Who", Order = Fixed("back", "new"), Label = (_, v) => v == "back" ? "Came back" : "New", Phrase = (_, v) => v == "back" ? "who came back" : "who are new" },
        new("far", "How far they got", Knows.Person, f => f.P is { } p ? Steps[Far(p.Visits)] : null) { Short = "Step", Group = "Who", Order = Fixed(Steps), Label = (_, v) => FarWord(v), Phrase = (_, v) => Word(v, (FoundIt, "who only saw the website"), (Opened, "who did not race"), (Started, "who did not finish"), (FinishedOne, "who finished one race and stopped"), (Again, "who raced again")) },
        new("began", "First day", Knows.Person, f => f.P is { } p ? Day(p.FirstDay) : null) { Group = "Who", Time = true, Label = (_, v) => DayOf(v) is { } d ? Desk.Say.DayName(d) : v, Phrase = (_, v) => "first here " + (DayOf(v) is { } d ? Desk.Say.OnDay(d) : v) },
        new("first", "First week", Knows.Person, f => f.P is { } p ? Day(Monday(p.FirstDay)) : null) { Group = "Who", Time = true, Label = (_, v) => WeekOf(v), Phrase = (_, v) => "first here in the w" + WeekOf(v)[1..] },
        new("days", "Days played", Knows.Person, f => f.P is { Days.Count: > 0 } p ? Among(p.Days.Count, ManyDays) : null) { Group = "Who", Order = Fixed([.. ManyDays.Select(x => x.Item1)]), Label = (_, v) => v == "1" ? "1 day" : Range(v, " days"), Phrase = (_, v) => "who played on " + (v == "1" ? "one day" : Range(v, " days").ToLowerInvariant()) },
        new("many", "Races so far", Knows.Person, f => f.P is { } p ? Among(p.Races.Count, ManyRaces) : null) { Group = "Who", Order = Fixed([.. ManyRaces.Select(x => x.Item1)]), Label = (_, v) => v == "0" ? "None" : Range(v, ""), Phrase = (_, v) => v switch { "0" => "with no races", "1" => "with one race", _ => $"with {Range(v, " races").ToLowerInvariant()}" } },
        new("who", "Person", Knows.Person, f => f.P?.Key) { Group = "Who", Label = (b, v) => Who(b, v) is { } p ? p.You ? "You" : p.Name : "Somebody removed", Phrase = (b, v) => "by " + (Who(b, v) is { } p ? p.You ? "you" : p.Name : "somebody removed") },
        new("by", "Brought by", Knows.Person, f => f.P?.By?.Key) { Group = "Who", Label = (b, v) => Who(b, v) is { } p ? p.You ? "Brought by you" : $"Brought by {p.Name}" : "Brought by somebody", Phrase = (b, v) => "brought by " + (Who(b, v) is { } p ? p.You ? "you" : p.Name : "somebody") },

        new("on", "Kind of device", Knows.Visit, f => (f as Visit)?.Kind) { Short = "Kind", Group = "Device", Order = Fixed("phone", "computer", "tablet", "tv"), Label = (_, v) => Word(v, ("phone", "Phones"), ("computer", "Computers"), ("tablet", "Tablets"), ("tv", "TVs")), Phrase = (_, v) => "on " + Word(v, ("phone", "phones"), ("computer", "computers"), ("tablet", "tablets"), ("tv", "TVs")) },
        new("model", "Device", Knows.Visit, f => f switch { Visit v => v.Model, Report { V: null } x => x.Model, _ => null }) { Group = "Device", Phrase = (_, v) => "on " + v },
        new("system", "System", Knows.Visit, f => f switch { Visit v => v.System, Report { V: null } x => x.System, _ => null }) { Group = "Device", Phrase = (_, v) => "on " + v },
        new("app", "App or browser", Knows.Visit, f => (f as Visit)?.App) { Short = "Plays in", Group = "Device", Label = (_, v) => v == "our app" ? "Our app" : v, Phrase = (_, v) => v switch { "our app" => "in our app", "Home Screen" => "from the Home Screen", "Another browser" => "in another browser", "Inside another app" => "inside another app", _ => "in " + v } },
        new("version", "App version", Knows.Visit, f => f switch { Visit v => v.Version, Report { V: null } x => x.Version, _ => null }) { Short = "Version", Group = "Device", Phrase = (_, v) => "on " + v },
        new("ours", "Which of our apps", Knows.Visit, f => f is Visit { App: "our app" } v ? v.Edition ?? "other" : null) { Short = "Our app", Group = "Device", Label = (_, v) => OurApp(v), Phrase = (_, v) => $"in {(v == "other" ? "an" : "the")} {(v == "other" ? "unknown app" : OurApp(v))}" },
        new("got", "Where the app is from", Knows.Visit, f => (f as Visit)?.Got) { Short = "App from", Group = "Device", Label = (_, v) => GotWord(v), Phrase = (_, v) => "with the app from " + Desk.Say.Low(GotWord(v)) },
        new("beta", "TestFlight", Knows.Visit, f => f is Visit v ? v.Beta ? "yes" : "no" : null) { Group = "Device", Order = Fixed("yes", "no"), Label = (_, v) => v == "yes" ? "TestFlight" : "Not TestFlight", Phrase = (_, v) => v == "yes" ? "in TestFlight" : "not in TestFlight" },
        new("quality", "Picture quality", Knows.Visit, f => (f as Visit)?.Quality) { Short = "Quality", Group = "Device", Order = Fixed("ultra", "high", "medium", "low"), Label = (_, v) => Desk.Say.Cap(v), Phrase = (_, v) => $"at {v} picture quality" },
        new("release", "Release", Knows.Visit, f => f switch { Visit v => v.Release?.Key, Report x => x.Release?.Key, _ => null }) { Group = "Device", Order = b => [.. b.Releases.Select(r => r.Key)], Label = Release, Phrase = (b, v) => "on the release of " + Release(b, v) },
        new("load", "Loading time", Knows.Visit, f => f is Visit { Load: double s } ? Among(s, Loads) : null) { Group = "Device", Upright = true, Order = Fixed([.. Loads.Select(x => x.Item1)]), Label = (_, v) => LoadWord(v), Phrase = (_, v) => "loading in " + Desk.Say.Low(LoadWord(v)) },
        new("connection", "Connection", Knows.Visit, f => (f as Visit)?.Connection) { Group = "Device", Label = (_, v) => Word(v, ("wifi", "Wi-Fi"), ("cellular", "Mobile data"), ("cellular?", "Probably mobile data"), ("wired", "Wired")), Phrase = (_, v) => "on " + Word(v, ("wifi", "Wi-Fi"), ("cellular", "mobile data"), ("cellular?", "what is probably mobile data"), ("wired", "a wire")) },
        new("provider", "Internet provider", Knows.Visit, f => (f as Visit)?.Provider) { Group = "Device", Phrase = (_, v) => "through " + v },

        new("track", "Track", Knows.Race, TrackOf) { Group = "Race", Label = (_, v) => TrackName(v), Phrase = (_, v) => "on " + TrackName(v) },
        new("racer", "Racer", Knows.Race, f => (f as RaceRun)?.Racer) { Group = "Race", Label = (_, v) => Names.Racer(v), Phrase = (_, v) => "as " + Names.Racer(v) },
        new("skill", "Difficulty", Knows.Race, f => (f as RaceRun)?.Skill) { Group = "Race", Order = Fixed("easy", "normal", "hard"), Label = (_, v) => Skill(v), Phrase = (_, v) => $"against {Skill(v)} AI racers" },
        new("cc", "Engine class", Knows.Race, f => (f as RaceRun)?.Cc) { Short = "Engine", Group = "Race", Order = b => [.. b.Races.Select(r => r.Cc).OfType<string>().Distinct().OrderBy(c => c.Length).ThenBy(c => c, StringComparer.Ordinal)], Label = (_, v) => v + " cc", Phrase = (_, v) => $"at {v} cc" },
        new("end", "How it ended", Knows.Race, f => (f as RaceRun)?.End) { Short = "Ending", Group = "Race", Order = Fixed("finished", "restarted", "quit", "closed", "going"), Label = (_, v) => EndWord(v), Phrase = (_, v) => Word(v, ("finished", "finished"), ("restarted", "started over"), ("quit", "given up"), ("closed", "ended by closing the game"), ("going", "going on now")) },
        new("place", "Place", Knows.Race, f => (f as RaceRun)?.Place?.ToString(CultureInfo.InvariantCulture)) { Group = "Race", Upright = true, Whole = true, Order = Fixed("1", "2", "3", "4", "5", "6", "7", "8"), Label = (_, v) => int.TryParse(v, out int n) ? Desk.Say.Ordinal(n) : v, Phrase = (_, v) => "finished " + (int.TryParse(v, out int n) ? Desk.Say.Ordinal(n) : v) },
        // three laps of four quarters each, however many laps the race had
        new("spot", "Where it ended", Knows.Race, f => f is RaceRun { Early: true } r ? Math.Min(11, (int)(r.Progress * 12)).ToString(CultureInfo.InvariantCulture) : null) { Short = "Where", Group = "Race", Upright = true, Whole = true, Order = Fixed([.. Enumerable.Range(0, 12).Select(i => i.ToString(CultureInfo.InvariantCulture))]), Label = (_, v) => Desk.Say.Cap(SpotWord(v)), Phrase = (_, v) => "ended in the " + SpotWord(v) },
        new("online", "Online or alone", Knows.Race, f => f is RaceRun r ? r.Online ? "online" : "alone" : null) { Short = "Online", Group = "Race", Order = Fixed("online", "alone"), Label = (_, v) => v == "online" ? "Online" : "Not online", Phrase = (_, v) => v == "online" ? "online" : "not online" },
        new("mode", "Mode", Knows.Race, f => (f as RaceRun)?.Mode) { Group = "Race", Label = (_, v) => Word(v, ("race", "Single race"), ("cup", "Cup"), ("timetrial", "Time trial")), Phrase = (_, v) => "in " + Word(v, ("race", "single races"), ("cup", "cups"), ("timetrial", "time trials")) },
        new("controls", "Controls", Knows.Race, f => (f as RaceRun)?.Controls) { Group = "Race", Label = (_, v) => ControlWord(v), Phrase = (_, v) => "with " + (v is "pad" or "phone" or "keyboard" ? "a " : "") + ControlWord(v).ToLowerInvariant() },
        new("tv", "On a TV", Knows.Race, f => f switch { RaceRun r => r.OnTv ? "yes" : "no", Report x => x.OnTv ? "yes" : "no", _ => null }) { Group = "Race", Order = Fixed("yes", "no"), Label = (_, v) => v == "yes" ? "On a TV" : "Not on a TV", Phrase = (_, v) => v == "yes" ? "on a TV" : "not on a TV" },
        new("humans", "People in the race", Knows.Race, f => f is RaceRun r ? (r.Meet?.Runs.Count ?? Math.Max(1, r.Humans)).ToString(CultureInfo.InvariantCulture) : null) { Short = "People", Group = "Race", Order = Fixed("1", "2", "3", "4", "5", "6", "7", "8"), Label = (_, v) => v == "1" ? "Alone" : $"{v} people", Phrase = (_, v) => v == "1" ? "alone" : $"with {v} people" },

        new("kind", "What breaks", Knows.Report, f => (f as Report)?.Problem.Group) { Short = "Kind", Group = "Problem", Label = (_, v) => KindWord(v), Phrase = (_, v) => $"with “{KindWord(v)}”" },
        new("problem", "Problem", Knows.Report, f => (f as Report)?.Problem.Id.ToString(CultureInfo.InvariantCulture)) { Group = "Problem", Label = (b, v) => b.Problems.FirstOrDefault(p => p.Id.ToString(CultureInfo.InvariantCulture) == v)?.Title ?? "A problem that is gone", Phrase = (_, _) => "with one problem" },
        new("place_on", "App or website", Knows.Report, f => (f as Report)?.On) { Short = "Where", Group = "Problem", Phrase = (_, v) => "in " + (v.EndsWith(" app", StringComparison.Ordinal) ? "the " : "") + v },
    ];
    public static readonly IReadOnlyDictionary<string, Dim> All = List.ToDictionary(d => d.Key);

    static readonly Dictionary<string, int> Places = List.Select((d, i) => (d.Key, i)).ToDictionary(x => x.Key, x => x.i), Spoken = new() { ["far"] = -3, ["back"] = -2, ["where"] = -1 };
    /// <summary>The order in which filters are said in a sentence: who first, then on what, then the race.</summary>
    public static int At(string key) => Spoken.TryGetValue(key, out int s) ? s : Places.GetValueOrDefault(key, 99);
    /// <summary>What a list of this kind can be narrowed by.</summary>
    public static bool Fits(Kind kind, string key)
    {
        if (!All.TryGetValue(key, out var d)) return false;
        return kind switch
        {
            Kind.People or Kind.Days => d.At != Knows.Report || key == "kind", Kind.Races or Kind.Online => d.At != Knows.Report,
            Kind.Problems or Kind.Devices => d.Group != "Race" && key != "load" || key is "track" or "tv", Kind.Free => true, _ => false,
        };
    }
    public static string Skill(string v) => Word(v, ("easy", "Relaxed"), ("normal", "Competitive"), ("hard", "Ruthless"));
    public static string EndWord(string v) => Word(v, ("finished", "Finished"), ("restarted", "Started over"), ("quit", "Gave up"), ("closed", "Closed the game"), ("going", "Racing now"));
    static string ControlWord(string v) => Word(v, ("touch", "Touch"), ("keyboard", "Keyboard"), ("pad", "Controller"), ("phone", "Phone as controller"));
    static readonly string[] Quarters = ["first", "second", "third", "last"];
    static string SpotWord(string v) => int.TryParse(v, out int n) ? $"{Quarters[n % 4]} quarter of lap {n / 4 + 1}" : v;
    public static string KindWord(string v) => Word(v, ("crash", "Crashes"), ("start", "Did not start"), ("error", "Errors"), ("file", "Missing files"), ("picture", "Lost the picture"), ("freeze", "Stood still"), ("online", "Online"), ("app", "Parts of an app"), ("tv", "TV"));

    /// <summary>The values that one thing that happened has. A visit has the tracks of all its races, and a race the device of its visit.</summary>
    public static IEnumerable<string> Values(Dim d, Fact f)
    {
        switch (d.At)
        {
            case Knows.Row or Knows.Person: return One(d.Of(f));
            case Knows.Visit: return One(d.Of(f) ?? (f is Visit || f.V == null ? null : d.Of(f.V)));
            case Knows.Race: return f is Visit v ? v.Races.Select(r => d.Of(r)).OfType<string>().Distinct() : One(d.Of(f));
            case Knows.Report: return f is Report ? One(d.Of(f)) : (f as Visit ?? f.V)?.Reports.Select(x => d.Of(x)).OfType<string>().Distinct() ?? [];
            default: throw new ArgumentOutOfRangeException(nameof(d));
        }
        static IEnumerable<string> One(string? s) => string.IsNullOrEmpty(s) ? [] : [s];
    }

    public static (bool Not, string[] Any) Want(string value) => (value.StartsWith('!'), value.TrimStart('!').Split('|', StringSplitOptions.RemoveEmptyEntries));
    /// <summary>A filter reads "phone", "phone|tablet" for either, and "!phone" for all others. A city's own key has bars in it, so its values are parted by "||".</summary>
    public static (bool Not, string[] Any) Want(Dim d, string value) => d.Key is not ("city" or "region") ? Want(value) : (value.StartsWith('!'), value.TrimStart('!').Split("||", StringSplitOptions.RemoveEmptyEntries));
    public static string Join(Dim d, IEnumerable<string> any, bool not) => (not ? "!" : "") + string.Join(d.Key is "city" or "region" ? "||" : "|", any);

    /// <summary>More than one day played, until now.</summary>
    public const string CameBack = "2|3|4-7|8-";
    static readonly Dictionary<string, string> AtLeast = new() { [$"far:{Started}|{FinishedOne}|{Again}"] = "Raced", [$"far:{FinishedOne}|{Again}"] = "Finished a race", ["days:" + CameBack] = "Came back" };
    /// <summary>What a filter says on its button: "Phones or Tablets", "Not Phones", and "Raced" for everybody who got at least so far.</summary>
    public static string WantWord(DeskBook b, Dim d, string value)
    {
        if (AtLeast.TryGetValue(d.Key + ":" + value, out var least)) return least; var (not, any) = Want(d, value);
        return (not ? "Not " : "") + Or(any.Select(v => d.Label(b, v)));
    }
    public static string WantPhrase(DeskBook b, Dim d, string value)
    {
        if (AtLeast.TryGetValue(d.Key + ":" + value, out var least)) return "who " + Desk.Say.Low(least); var (not, any) = Want(d, value);
        return (not ? "not " : "") + Or(any.Select(v => d.Say(b, v)));
    }
    static string Or(IEnumerable<string> items) => items.ToList() switch { [] => "", [var a] => a, [var a, var c] => $"{a} or {c}", [.. var most, var last] => $"{string.Join(", ", most)}, or {last}" };
}

/// <summary>One figure: its value, how many cases it is taken from, and for a share how many of them it is about.</summary>
public readonly record struct Figure(double? V, int N, int? Hit = null)
{
    public static Figure Count(int n) => new(n, n);
}
public enum From { Visits, Races, Reports, Everything }
public enum Unit { Count, Share, Minutes, Seconds, Clock, Place, Frames }

/// <summary>Something that can be counted or measured, from visits, races, or reports.</summary>
public sealed record Measure(string Key, string Name, From From, Unit Unit, Func<IReadOnlyList<Fact>, Figure> Of)
{
    /// <summary>More of it is worse.</summary>
    public bool Bad { get; init; }
    /// <summary>Its parts add up to the whole. People do not: one can be in two countries.</summary>
    public bool Adds { get; init; }
    /// <summary>A number of things, which can be drawn one by one and split into parts.</summary>
    public bool Counts => Unit == Unit.Count;
    /// <summary>What its cases are called: "of 12 races".</summary>
    public string Cases(int n) => From == From.Races ? n == 1 ? "race" : "races" : From == From.Reports ? n == 1 ? "report" : "reports" : n == 1 ? "visit" : "visits";
}

public static class Measures
{
    static int Folk(IEnumerable<Fact> rows) => rows.Select(r => r.P).OfType<Person>().Distinct().Count();
    static double? Middle(IEnumerable<double> values) { var a = values.Order().ToArray(); return a.Length == 0 ? null : a.Length % 2 == 1 ? a[a.Length / 2] : (a[a.Length / 2 - 1] + a[a.Length / 2]) / 2; }
    static Figure Part(IEnumerable<Fact> rows, Func<Fact, bool> hit, Func<Fact, bool>? of = null) { int n = 0, k = 0; foreach (var r in rows) if (of == null || of(r)) { n++; if (hit(r)) k++; } return new(n > 0 ? (double)k / n : null, n, k); }
    static Figure Mid(IEnumerable<double?> values) { var a = values.OfType<double>().ToArray(); return new(Middle(a), a.Length); }
    /// <summary>A race that is still being driven has no end yet, and is in no share.</summary>
    static bool Over(Fact f) => f is RaceRun { End: not "going" };

    public static readonly IReadOnlyList<Measure> List =
    [
        new("people", "People", From.Visits, Unit.Count, rows => Figure.Count(Folk(rows))),
        new("fresh", "New people", From.Visits, Unit.Count, rows => Figure.Count(Folk(rows.Where(v => v.Day == v.P!.FirstPlayed)))),
        new("back", "Came back", From.Visits, Unit.Count, rows => Figure.Count(Folk(rows.Where(v => v.Day > v.P!.FirstPlayed)))),
        new("visits", "Visits", From.Visits, Unit.Count, rows => Figure.Count(rows.Count)) { Adds = true },
        new("minutes", "Time played", From.Visits, Unit.Minutes, rows => new(rows.Sum(r => ((Visit)r).Minutes), rows.Count)) { Adds = true },
        new("stay", "Time in a visit", From.Visits, Unit.Minutes, rows => new(Middle(rows.Select(r => ((Visit)r).Minutes)), rows.Count)),
        new("found", "Found the game", From.Everything, Unit.Count, rows => Figure.Count(Folk(rows))),
        new("races", "Races", From.Races, Unit.Count, rows => Figure.Count(rows.Count)) { Adds = true },
        new("meets", "Online races", From.Races, Unit.Count, rows => Figure.Count(rows.Select(r => ((RaceRun)r).Meet).OfType<Meet>().Distinct().Count())),
        new("racers", "People who raced", From.Races, Unit.Count, rows => Figure.Count(Folk(rows))),
        new("finished", "Finished", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Finished, Over)),
        new("early", "Ended early", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Early, Over)) { Bad = true },
        new("won", "Won", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Place == 1, r => ((RaceRun)r).Place != null)),
        new("again", "Raced again that day", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Next != null, Over)),
        new("place", "Average place", From.Races, Unit.Place, rows => { var p = rows.Select(r => ((RaceRun)r).Place).OfType<int>().ToArray(); return new(p.Length > 0 ? p.Average() : null, p.Length); }),
        new("time", "Race time", From.Races, Unit.Clock, rows => Mid(rows.Select(r => ((RaceRun)r).Seconds))),
        new("fps", "Frames a second", From.Races, Unit.Frames, rows => Mid(rows.Select(r => ((RaceRun)r).Fps))),
        new("slow", "Slow races", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Fps < 30, r => ((RaceRun)r).Fps != null)) { Bad = true },
        new("load", "Loading time", From.Visits, Unit.Seconds, rows => Mid(rows.Select(r => ((Visit)r).Load))),
        new("crashed", "Visits that crashed", From.Visits, Unit.Share, rows => Part(rows, r => ((Visit)r).Reports.Any(Crash))) { Bad = true },
        new("reports", "Faults", From.Reports, Unit.Count, rows => Figure.Count(rows.Count)) { Adds = true, Bad = true },
        new("hurt", "People affected", From.Reports, Unit.Count, rows => Figure.Count(Folk(rows))) { Bad = true },
    ];
    public static readonly IReadOnlyDictionary<string, Measure> All = List.ToDictionary(m => m.Key);

    /// <summary>A crash that is certain or likely, as the watch counts it. A page that was never heard of again may only have been closed.</summary>
    public static bool Crash(Report r) => r.Problem.Kind == Problems.ProblemKind.Crash && r.Sure is "certain" or "likely";

    /// <summary>A figure in words. A share of under twenty is said as the count it is: "3 of 7".</summary>
    public static string Write(Measure m, Figure f)
    {
        if (f.V is not double v) return "–"; var us = CultureInfo.InvariantCulture; static double Round(double x, int n = 0) => Math.Round(x, n, MidpointRounding.AwayFromZero);
        return m.Unit switch
        {
            Unit.Count => Say.Num(v), Unit.Share => Say.Share(f.Hit ?? 0, f.N) is { Length: > 0 } s ? s : $"{Say.Num(f.Hit ?? 0)} of {Say.Num(f.N)}",
            Unit.Minutes => v < 1 ? $"{Round(v * 60)} s" : v < 10 ? $"{Round(v, 1).ToString("0.0", us)} min" : Round(v) is var t && t < 60 ? $"{t} min" : t < 6000 ? $"{Say.Num(Math.Floor(t / 60))} h {t % 60} min" : $"{Say.Num(Round(t / 60))} h",
            Unit.Seconds => Round(v, 1).ToString("0.0", us) + " s", Unit.Clock => Say.Lap(v), Unit.Place => Round(v, 1).ToString("0.0", us), Unit.Frames => Say.Num(Round(v)), _ => throw new ArgumentOutOfRangeException(nameof(m)),
        };
    }
}

/// <summary>One value of what a figure is arranged by, with the figure, the things behind it, and its parts when it is split.</summary>
public sealed record Slot(string Key, string Label, Figure F, IReadOnlyList<Fact> Rows) { public IReadOnlyList<Slot> Parts { get; init; } = []; public Slot Part(string key) => Parts.FirstOrDefault(p => p.Key == key) ?? new(key, "", new(0, 0), []); }
/// <summary>The parts of a slot, made when they are first asked for.</summary>
sealed class Later(Func<IReadOnlyList<Slot>> make) : IReadOnlyList<Slot>
{
    readonly Lazy<IReadOnlyList<Slot>> _all = new(make);
    public Slot this[int index] => _all.Value[index];
    public int Count => _all.Value.Count;
    public IEnumerator<Slot> GetEnumerator() => _all.Value.GetEnumerator();
    System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() => GetEnumerator();
}
public sealed record Counted(Measure M, Dim? By, Dim? And, Figure Total, IReadOnlyList<Fact> Rows, IReadOnlyList<Slot> Items, IReadOnlyList<Slot> Parts);

/// <summary>What the figures of a page are counted from: the book, the period, the filters, whether You are in, and what the open list holds.</summary>
public sealed record Scope(DeskBook Book, Span Span, IReadOnlyList<KeyValuePair<string, string>> F, bool You = false, Func<Fact, bool>? Only = null)
{
    IEnumerable<Fact> Source(From from) => from switch { From.Races => Book.Races, From.Reports => Book.Reports, From.Visits => Book.Visits.Where(v => v.Opened), From.Everything => Book.Visits, _ => throw new ArgumentOutOfRangeException(nameof(from)) };

    /// <summary>Everything behind a figure. In no figure are You, unless asked. A fault of yours is a real one, and counts.</summary>
    public IReadOnlyList<Fact> Rows(From from, string? without = null)
    {
        var tests = F.Where(f => f.Key != without && Dims.All.ContainsKey(f.Key)).Select(f => { var d = Dims.All[f.Key]; var (not, any) = Dims.Want(d, f.Value); var set = any.ToHashSet(); return (d, not, set); }).ToList();
        return [.. Source(from).Where(r => (You || r.P is not { You: true }) && Span.Has(r.Day) && (Only == null || Only(r)) && tests.TrueForAll(t => Dims.Values(t.d, r).Any(t.set.Contains) != t.not))];
    }
    public Figure Total(string measure) { var m = Measures.All[measure]; return m.Of(Rows(m.From)); }

    /// <summary>One figure by one thing, and by another inside it. <paramref name="alone"/> leaves out the filter on what it is arranged by, so that a
    /// list of countries narrowed to one still shows the others.</summary>
    public Counted Count(string measure, string? by = null, string? and = null, bool alone = false)
    {
        var m = Measures.All[measure]; var rows = Rows(m.From, alone ? by : null); var total = m.Of(rows);
        if (by == null) return new(m, null, null, total, rows, [], []);
        Dim d = Dims.All[by], e = and != null && and != by && Dims.All.TryGetValue(and, out var x) ? x : null!;
        var groups = Group(d, rows);
        var items = Keys(d, groups).Select(k => Make(d, k, groups)).ToList();
        if (d.Order == null && !d.Time) items = [.. items.OrderByDescending(i => m.Unit is Unit.Count or Unit.Minutes ? i.F.V ?? 0 : i.F.N).ThenBy(i => i.Label, StringComparer.OrdinalIgnoreCase)];
        if (e == null) return new(m, d, null, total, rows, items, []);
        var all = Group(e, rows); var parts = Keys(e, all).Select(k => Make(e, k, all)).ToList();
        if (e.Order == null && !e.Time) parts = [.. parts.OrderByDescending(p => p.Rows.Count).ThenBy(p => p.Label, StringComparer.OrdinalIgnoreCase)];
        // thousands of people by a hundred cities are worked out only for the ones that are looked at
        var none = m.Of([]); items = [.. items.Select(i => i with { Parts = new Later(() => { var inner = Group(e, i.Rows); return [.. parts.Select(p => inner.TryGetValue(p.Key, out var l) ? new Slot(p.Key, p.Label, m.Of(l), l) : new(p.Key, p.Label, none, []))]; }) })];
        return new(m, d, e, total, rows, items, parts);

        Slot Make(Dim dim, string key, Dictionary<string, List<Fact>> g) { IReadOnlyList<Fact> list = g.TryGetValue(key, out var l) ? l : []; return new(key, dim.Label(Book, key), m.Of(list), list); }
    }
    static Dictionary<string, List<Fact>> Group(Dim d, IEnumerable<Fact> rows)
    {
        var g = new Dictionary<string, List<Fact>>();
        foreach (var r in rows) foreach (var v in Dims.Values(d, r)) { if (!g.TryGetValue(v, out var l)) g[v] = l = []; l.Add(r); }
        return g;
    }
    IEnumerable<string> Keys(Dim d, Dictionary<string, List<Fact>> g)
    {
        if (d.Key is "day" or "week")
        {
            var from = Span.From is { } f && f > Book.Begins ? f : Book.Begins; var to = Span.To is { } t && t < DeskClock.Today ? t : DeskClock.Today; if (from > to) from = to;
            for (var k = d.Key == "week" ? Dims.Monday(from) : from; k <= to; k = k.AddDays(d.Key == "week" ? 7 : 1)) yield return Dims.Day(k);
        }
        else if (d.Order != null) foreach (var k in d.Order(Book)) { if (d.Whole || g.ContainsKey(k)) yield return k; }
        else foreach (var k in d.Time ? g.Keys.Order(StringComparer.Ordinal) : g.Keys.AsEnumerable()) yield return k;
    }
}
