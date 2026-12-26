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
    internal static readonly string[] Hours = [.. Enumerable.Range(0, 24).Select(h => h.ToString(CultureInfo.InvariantCulture))], Week = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    /// <summary>The touch steerings, in the order of the game (src/core/steering.js).</summary>
    public static readonly string[] Handling = ["classic", "smooth", "linear", "fixed", "instant", "grip"];
    static Func<DeskBook, IReadOnlyList<string>> Fixed(params string[] all) => _ => all;
    static string Word(string v, params (string, string)[] words) => words.FirstOrDefault(w => w.Item1 == v).Item2 ?? v;
    static string Clock(string h) => int.TryParse(h, out int n) ? Clock(n) : h;
    /// <summary>An hour as every picture and sentence says it: "9 AM", "Noon", "5 PM".</summary>
    public static string Clock(int h) => h switch { 0 or 24 => "12 AM", < 12 => $"{h} AM", 12 => "Noon", _ => $"{h - 12} PM" };
    public static string Day(DateOnly d) => Span.Key1(d);
    public static DateOnly? DayOf(string v) => DateOnly.TryParseExact(v, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) && d.Year is > 1000 and < 9000 ? d : null;   // a week around it is a date too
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
    /// <summary>What the things are called that have no value of this, where some have one.</summary>
    public static string Missing(string key, Measure m) => key switch
    {
        "version" => "No app version", "got" or "ours" => "Not in our app", "place" => "Without a place", "spot" => "Did not end early", "by" => "Nobody brought them", "skill" => "No AI racers", "steering" => "Not by touch", "given" => "Not in the test", "days" => "Never played",
        "kind" or "problem" or "state" or "place_on" => "Nothing broke", _ => All.GetValueOrDefault(key)?.At == Knows.Race && m.From != From.Races ? "Did not race" : "Not known",
    };
    public static string WeekdayOf(DateOnly d) => Week[((int)d.DayOfWeek + 6) % 7];
    static string? Among(double n, params (string Key, double Most)[] steps) => steps.First(s => n <= s.Most).Key;
    static readonly (string, double)[] ManyRaces = [("0", 0), ("1", 1), ("2", 2), ("3-5", 5), ("6-10", 10), ("11-", double.MaxValue)], ManyDays = [("1", 1), ("2", 2), ("3", 3), ("4-7", 7), ("8-", double.MaxValue)], Loads = [("0-2", 2), ("2-4", 4), ("4-7", 7), ("7-12", 12), ("12-", double.MaxValue)];
    static string Range(string v, string more) => v.EndsWith('-') ? $"More than {int.Parse(v[..^1], CultureInfo.InvariantCulture) - 1}{more}" : v.Contains('-') ? v.Replace("-", " to ") + more : v + more;
    static string LoadWord(string v) => v switch { "0-2" => "Under 2 s", "12-" => "Over 12 s", _ => v.Replace("-", " to ") + " s" };
    static string FarWord(string v) => Word(v, (FoundIt, "Only the website"), (Opened, "Did not race"), (Started, "Did not finish"), (FinishedOne, "Finished one"), (Again, "Raced again"));

    static string TrackName(string v) => Names.Track(v);
    public static string Page(string v) => v.Split(':') is ["guide", var track] ? $"{Names.Track(track)} guide" : v.Split(':') is ["download", var system] ? $"{Word(system, ("windows", "Windows"), ("linux", "Linux"), ("android", "Android"), ("ios", "iPhone and iPad"), ("mac", "Mac"), ("steam", "Steam Deck"))} download guide" : Entrance.Name(v);
    /// <summary>The same in a sentence: "on the front page", "in our app".</summary>
    public static string Began(string v) => v.Split(':') is ["guide", _] ? "on the " + Page(v) : v.Split(':') is ["download", _] ? "on the " + Page(v) : Entrance.Began(v);
    public static string OurApp(string v) => v == "other" ? "Unknown app" : BookLoader.EditionName(v) + " app";
    static string GotWord(string v) => Word(v, ("testflight", "TestFlight"), ("apple", "App Store or TestFlight, not known which"), ("play", "Google Play"), ("amazon", "The Amazon Appstore"), ("steam", "Steam"), ("direct", "A download"), ("dev", "A test build"), ("other", "Somewhere else"));
    static string Release(DeskBook b, string v) => b.Releases.FirstOrDefault(r => r.Key == v)?.Name ?? v;
    static Person? Who(DeskBook b, string v) => b.Find(v);
    static string? TrackOf(Fact f) => f switch { RaceRun r => r.Track, Report x => x.Track, _ => null };

    public static readonly IReadOnlyList<Dim> List =
    [
        new("day", "Day", Knows.Row, f => Day(f.Day)) { Time = true, Upright = true, Label = (_, v) => DayOf(v) is { } d ? Desk.Say.DayName(d) : v, Phrase = (_, v) => DayOf(v) is { } d ? Desk.Say.OnDay(d) : v },
        new("week", "Week", Knows.Row, f => Day(Monday(f.Day))) { Time = true, Upright = true, Label = (_, v) => WeekOf(v), Phrase = (_, v) => "in the w" + WeekOf(v)[1..] },
        new("hour", "Hour of the day", Knows.Row, f => Hours[f.Hour]) { Short = "Hour", Upright = true, Whole = true, Order = Fixed(Hours), Label = (_, v) => Clock(v), Phrase = (_, v) => "around " + Desk.Say.Low(Clock(v)) },
        new("weekday", "Day of the week", Knows.Row, f => WeekdayOf(f.Day)) { Short = "Weekday", Upright = true, Whole = true, Order = Fixed(Week), Phrase = (_, v) => $"on {v}s" },

        new("where", "Country", Knows.Visit, f => (f as Visit)?.Country) { Group = "Who", Label = (_, v) => Countries.Name(v), Phrase = (_, v) => $"in {(The.Contains(v) ? "the " : "")}{Countries.Name(v)}" },
        new("region", "State or region", Knows.Visit, f => f is Visit { Region: not null } v ? $"{v.Region}|{v.Country}" : null) { Short = "Region", Group = "Who", Label = (_, v) => Countries.PlaceName(v), Phrase = (_, v) => "in " + Countries.PlaceName(v) },
        new("city", "City", Knows.Visit, f => f is Visit v ? CityKey(v) : null) { Group = "Who", Label = City, Phrase = (b, v) => "in " + City(b, v) },
        new("language", "Language", Knows.Visit, f => (f as Visit)?.Language) { Group = "Who", Label = (_, v) => Language(v), Phrase = (_, v) => $"with the game in {Language(v)}" },
        new("came", "Where they came from", Knows.Person, f => f.P?.Came.Label) { Short = "Source", Group = "Who", Phrase = (_, v) => v switch { "Our app" => "from our app", "Not known" => "from an unknown place", _ => "from " + (v.StartsWith("A ", StringComparison.Ordinal) ? "a" + v[1..] : v) } },
        new("landed", "First page", Knows.Person, f => f.P?.Visits[0].Began) { Group = "Who", Label = (_, v) => Page(v), Phrase = (_, v) => "who began " + Began(v) },
        new("back", "New or came back", Knows.Visit, f => f is Visit v ? v.Back ? "back" : "new" : null) { Short = "New or back", Group = "Who", Order = Fixed("back", "new"), Label = (_, v) => v == "back" ? "Came back" : "New", Phrase = (_, v) => v == "back" ? "who came back" : "here for the first time" },
        // what they did in the visits that are counted, which only a scope knows (Scope.cs)
        new("far", "How far they got", Knows.Person, _ => null) { Short = "Step", Group = "Who", Order = Fixed(Steps), Label = (_, v) => FarWord(v), Phrase = (_, v) => Word(v, (FoundIt, "who only saw the website"), (Opened, "who did not race"), (Started, "who raced and did not finish"), (FinishedOne, "who finished one race and stopped"), (Again, "who finished a race and raced again")) },
        new("began", "First day", Knows.Person, f => f.P is { } p ? Day(p.FirstDay) : null) { Group = "Who", Time = true, Label = (b, v) => DayOf(v) is { } d ? Desk.Say.DayName(d) : IsSpan(v) ? "New" + Span.Of(v).Tail(b.Begins) : v, Phrase = (b, v) => "first here" + (IsSpan(v) ? Span.Of(v).Tail(b.Begins) : " " + v) },
        new("first", "First week", Knows.Person, f => f.P is { } p ? Day(Monday(p.FirstDay)) : null) { Group = "Who", Time = true, Label = (_, v) => WeekOf(v), Phrase = (_, v) => "first here in the w" + WeekOf(v)[1..] },
        new("days", "Days played", Knows.Person, f => f.P is { Days.Count: > 0 } p ? Among(p.Days.Count, ManyDays) : null) { Group = "Who", Order = Fixed([.. ManyDays.Select(x => x.Item1)]), Label = (_, v) => v == "1" ? "1 day" : Range(v, " days"), Phrase = (_, v) => "who played on " + (v == "1" ? "one day" : Range(v, " days").ToLowerInvariant()) },
        new("many", "Races so far", Knows.Person, f => f.P is { } p ? Among(p.Raced, ManyRaces) : null) { Group = "Who", Order = Fixed([.. ManyRaces.Select(x => x.Item1)]), Label = (_, v) => v == "0" ? "None" : Range(v, ""), Phrase = (_, v) => v switch { "0" => "with no races", "1" => "with one race", _ => $"with {Range(v, " races").ToLowerInvariant()}" } },
        new("given", "Steering given", Knows.Person, f => f.P?.Given) { Group = "Who", Order = Fixed(Handling), Label = (_, v) => SteeringWord(v), Phrase = (_, v) => $"who started with {(v == "grip" ? "no-drift" : v)} steering" },
        new("who", "Person", Knows.Person, f => f.P?.Key) { Group = "Who", Label = (b, v) => Who(b, v) is { } p ? p.You ? "You" : p.Name : "Somebody removed", Phrase = (b, v) => "by " + (Who(b, v) is { } p ? p.You ? "you" : p.Name : "somebody removed") },
        new("by", "Brought by", Knows.Person, f => f.P?.By?.Key) { Group = "Who", Label = (b, v) => Who(b, v) is { } p ? p.You ? "Brought by you" : $"Brought by {p.Name}" : "Brought by somebody", Phrase = (b, v) => "brought by " + (Who(b, v) is { } p ? p.You ? "you" : p.Name : "somebody") },

        new("on", "Kind of device", Knows.Visit, f => (f as Visit)?.Kind) { Short = "Kind", Group = "Device", Order = Fixed("phone", "computer", "tablet", "tv"), Label = (_, v) => Word(v, ("phone", "Phones"), ("computer", "Computers"), ("tablet", "Tablets"), ("tv", "TVs")), Phrase = (_, v) => "on " + Word(v, ("phone", "phones"), ("computer", "computers"), ("tablet", "tablets"), ("tv", "TVs")) },
        new("model", "Device", Knows.Visit, f => f switch { Visit v => v.Model, Report { V: null } x => x.Model, _ => null }) { Group = "Device", Phrase = (_, v) => "on " + v },
        new("system", "System", Knows.Visit, f => f switch { Visit v => v.System, Report { V: null } x => x.System, _ => null }) { Group = "Device", Phrase = (_, v) => "on " + v },
        new("app", "App or browser", Knows.Visit, f => f switch { Visit v => v.App, Report { V: null } x => x.App, _ => null }) { Group = "Device", Label = (_, v) => v == "our app" ? "Our app" : v, Phrase = (_, v) => v switch { "our app" => "in our app", "Home Screen" => "from the Home Screen", "Another browser" => "in another browser", "Inside another app" => "inside another app", _ => "in " + v } },
        new("version", "App version", Knows.Visit, f => f switch { Visit v => v.Version, Report { V: null } x => x.Version, _ => null }) { Short = "Version", Group = "Device", Phrase = (_, v) => v.Split(' ', 2) is [var app, var number] ? $"with version {number} of our {app} app" : "with version " + v },
        new("ours", "Which of our apps", Knows.Visit, f => f is Visit { App: "our app" } v ? v.Edition ?? "other" : null) { Short = "Our app", Group = "Device", Label = (_, v) => OurApp(v), Phrase = (_, v) => $"in {(v == "other" ? "an" : "the")} {(v == "other" ? "unknown app" : OurApp(v))}" },
        new("got", "Where the app is from", Knows.Visit, f => (f as Visit)?.Got) { Short = "App from", Group = "Device", Order = Fixed("testflight", "play", "amazon", "steam", "direct", "dev", "other", "apple"), Label = (_, v) => GotWord(v), Phrase = (_, v) => "with the app from " + (v switch { "apple" => "the App Store or TestFlight", "play" or "steam" => GotWord(v), _ => Desk.Say.Low(GotWord(v)) }) },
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
        new("end", "How it ended", Knows.Race, f => (f as RaceRun)?.End) { Short = "Ending", Group = "Race", Order = Fixed("finished", "restarted", "quit", "crashed", "closed", "going"), Label = (_, v) => EndWord(v), Phrase = (_, v) => Word(v, ("finished", "finished"), ("restarted", "started over"), ("quit", "given up"), ("crashed", "ended by a crash"), ("closed", "ended by closing the game"), ("going", "going on now")) },
        new("place", "Place", Knows.Race, f => (f as RaceRun)?.Place?.ToString(CultureInfo.InvariantCulture)) { Group = "Race", Upright = true, Whole = true, Order = Fixed("1", "2", "3", "4", "5", "6", "7", "8"), Label = (_, v) => int.TryParse(v, out int n) ? Desk.Say.Ordinal(n) : v, Phrase = (_, v) => "finished " + (int.TryParse(v, out int n) ? Desk.Say.Ordinal(n) : v) },
        // three laps of four quarters each, however many laps the race had
        new("spot", "Where it ended", Knows.Race, f => f is RaceRun { Early: true } r ? Math.Min(11, (int)(r.Progress * 12)).ToString(CultureInfo.InvariantCulture) : null) { Short = "Where", Group = "Race", Upright = true, Whole = true, Order = Fixed([.. Enumerable.Range(0, 12).Select(i => i.ToString(CultureInfo.InvariantCulture))]), Label = (_, v) => Desk.Say.Cap(SpotWord(v)), Phrase = (_, v) => "ended in the " + SpotWord(v) },
        new("online", "Online or not", Knows.Race, f => f is RaceRun r ? r.Online ? "online" : "alone" : null) { Short = "Online", Group = "Race", Order = Fixed("online", "alone"), Label = (_, v) => v == "online" ? "Online" : "Not online", Phrase = (_, v) => v == "online" ? "online" : "not online" },
        new("mode", "Mode", Knows.Race, f => (f as RaceRun)?.Mode) { Group = "Race", Label = (_, v) => Word(v, ("race", "Single race"), ("cup", "Cup"), ("timetrial", "Time trial")), Phrase = (_, v) => $"in {Word(v, ("race", "single race"), ("cup", "cup"), ("timetrial", "time trial"))} mode" },
        new("debut", "First race or later", Knows.Race, f => f is RaceRun r ? r.First ? "first" : "later" : null) { Short = "First race", Group = "Race", Order = Fixed("first", "later"), Label = (_, v) => v == "first" ? "First race" : "Later races", Phrase = (_, v) => v == "first" ? "for the first time" : "not for the first time" },
        new("controls", "Controls", Knows.Race, f => (f as RaceRun)?.Controls) { Group = "Race", Label = (_, v) => ControlWord(v), Phrase = (_, v) => "with " + (v is "pad" or "phone" or "keyboard" ? "a " : "") + ControlWord(v).ToLowerInvariant() },
        new("steering", "Touch steering", Knows.Race, f => (f as RaceRun)?.Steering) { Short = "Steering", Group = "Race", Label = (_, v) => SteeringWord(v), Phrase = (_, v) => $"with {(v == "grip" ? "no-drift" : v)} steering" },
        new("tv", "On a TV", Knows.Race, f => f switch { RaceRun r => r.OnTv ? "yes" : "no", Report x => x.OnTv ? "yes" : "no", _ => null }) { Group = "Race", Order = Fixed("yes", "no"), Label = (_, v) => v == "yes" ? "On a TV" : "Not on a TV", Phrase = (_, v) => v == "yes" ? "on a TV" : "not on a TV" },
        new("humans", "People in the race", Knows.Race, f => f is RaceRun r ? (r.Meet?.Runs.Count ?? Math.Max(1, r.Humans)).ToString(CultureInfo.InvariantCulture) : null) { Short = "People", Group = "Race", Order = Fixed("1", "2", "3", "4", "5", "6", "7", "8"), Label = (_, v) => v == "1" ? "Alone" : $"{v} people", Phrase = (_, v) => v == "1" ? "alone" : $"with {v} people" },

        new("kind", "What breaks", Knows.Report, f => (f as Report) is { } x ? x.Problem.Group == "crash" && !x.Crash ? "app" : x.Problem.Group : null) { Short = "Kind", Group = "Problem", Label = (_, v) => KindWord(v), Phrase = (_, v) => "with " + Word(v, ("crash", "a crash"), ("gone", "a game that disappeared"), ("start", "a game that did not start"), ("error", "an error"), ("file", "a missing file"), ("picture", "a lost picture"), ("freeze", "a game that stood still"), ("online", "trouble online"), ("app", "a crash of the app itself"), ("tv", "trouble on a TV")) },
        new("problem", "Problem", Knows.Report, f => (f as Report)?.Problem.Id.ToString(CultureInfo.InvariantCulture)) { Group = "Problem", Label = (b, v) => b.Problems.FirstOrDefault(p => p.Id.ToString(CultureInfo.InvariantCulture) == v) is { } p ? p.Title + (ProblemsPlace.Spot(p) is { } spot ? $", {spot}" : "") : "A problem that is gone", Phrase = (_, _) => "with one problem" },
        new("place_on", "App or website", Knows.Report, f => (f as Report)?.On) { Short = "Where", Group = "Problem", Phrase = (_, v) => "in " + (v.EndsWith(" app", StringComparison.Ordinal) ? "the " : "") + v },
        new("state", "Open or fixed", Knows.Report, f => (f as Report)?.Problem.Status switch { null => null, Problems.ProblemStatus.Open => "open", Problems.ProblemStatus.Fixed => "fixed", _ => "aside" }) { Group = "Problem", Order = Fixed("open", "fixed", "aside"), Label = (_, v) => Word(v, ("open", "Open"), ("fixed", "Fixed"), ("aside", "Put aside")), Phrase = (_, v) => Word(v, ("open", "with an open problem"), ("fixed", "with a fixed problem"), ("aside", "with a problem that was put aside")) },
    ];
    static readonly string[] Sides = ["back", "once"];
    /// <summary>Whether somebody came back in the visits that are counted, for the links of the pictures that draw both sides. "New or came back" is of each visit, and offered instead.</summary>
    static readonly Dim Ever = new("ever", "Came back or not", Knows.Person, _ => null) { Group = "Who", Order = Fixed(Sides), Label = (_, v) => v == "back" ? "Came back" : "First day only", Phrase = (_, v) => v == "back" ? "who came back" : "who did not come back" };
    public static readonly IReadOnlyDictionary<string, Dim> All = List.Append(Ever).ToDictionary(d => d.Key);

    static readonly Dictionary<string, int> Places = List.Select((d, i) => (d.Key, i)).ToDictionary(x => x.Key, x => x.i), Spoken = new() { ["far"] = -4, ["back"] = -3, ["ever"] = -2, ["where"] = -1 };
    /// <summary>The order in which filters are said in a sentence: who first, then on what, then the race.</summary>
    public static int At(string key) => Spoken.TryGetValue(key, out int s) ? s : Places.GetValueOrDefault(key, 99);
    /// <summary>What a list of this kind can be narrowed by.</summary>
    public static bool Fits(Kind kind, string key)
    {
        if (!All.TryGetValue(key, out var d) || key == "state" && kind != Kind.Free) return false;
        return kind switch
        {
            // the first page has a day of its own
            Kind.People or Kind.Days => (d.At != Knows.Report || key == "kind") && !(kind == Kind.Days && key is "day" or "week"), Kind.Races or Kind.Online => d.At != Knows.Report,
            Kind.Problems or Kind.Devices => d.Group != "Race" && key != "load" || key is "track" or "tv", Kind.Free => true, _ => false,
        };
    }
    public static string Skill(string v) => Word(v, ("easy", "Relaxed"), ("normal", "Competitive"), ("hard", "Ruthless"));
    public static string EndWord(string v) => Word(v, ("finished", "Finished"), ("restarted", "Started over"), ("quit", "Gave up"), ("crashed", "Crashed"), ("closed", "Closed the game"), ("going", "Racing now"));
    static string ControlWord(string v) => Word(v, ("touch", "Touch"), ("keyboard", "Keyboard"), ("pad", "Controller"), ("phone", "Phone as controller"));
    static string SteeringWord(string v) => v == "grip" ? "No drift" : Desk.Say.Cap(v);
    static readonly string[] Quarters = ["first", "second", "third", "last"];
    static string SpotWord(string v) => int.TryParse(v, out int n) ? $"{Quarters[n % 4]} quarter of lap {n / 4 + 1}" : v;
    /// <summary>The same of one problem: "Crash".</summary>
    public static string KindOne(string v) => v switch { "crash" => "Crash", "error" => "Error", "file" => "Missing file", "app" => "The app", _ => KindWord(v) };
    public static string KindWord(string v) => Word(v, ("crash", "Crashes"), ("gone", "Disappeared"), ("start", "Did not start"), ("error", "Errors"), ("file", "Missing files"), ("picture", "Lost the picture"), ("freeze", "Stood still"), ("online", "Online"), ("app", "The app itself"), ("tv", "TV"));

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
    public static (bool Not, string[] Any) Want(Dim d, string value)
    {
        var (not, any) = d.Key is not ("city" or "region") ? Want(value) : (value.StartsWith('!'), value.TrimStart('!').Split("||", StringSplitOptions.RemoveEmptyEntries)); if (!not) return (not, any);
        // The others by how far they got are others who played: whoever only saw the website is asked for by name, or is all that is left. Of two values, all but one is the other one.
        string[]? all = d.Key switch { "far" => Steps[1..], "ever" => Sides, "back" => ["back", "new"], "online" => ["online", "alone"], "beta" or "tv" => ["yes", "no"], "days" => [.. ManyDays.Select(x => x.Item1)], _ => null }; if (all == null) return (not, any);
        string[] rest = [.. all.Except(any)]; return rest.Length > 0 ? (false, rest) : d.Key == "far" && !any.Contains(FoundIt) ? (false, [FoundIt]) : (not, any);
    }
    public static string Join(Dim d, IEnumerable<string> any, bool not) => (not ? "!" : "") + string.Join(d.Key is "city" or "region" ? "||" : "|", any);

    /// <summary>Everybody who got at least so far, as a filter.</summary>
    public static string Least(string step) => string.Join('|', Steps[Array.IndexOf(Steps, step)..]);
    public const string EndedEarly = "quit|crashed|closed", LoadKnown = "0-2|2-4|4-7|7-12|12-", DealtWith = "fixed|aside";
    static readonly Dictionary<string, (string Word, string Phrase)> Together = new()
    {
        ["far:" + Least(FoundIt)] = ("Found the game", "who found the game"), ["far:" + Least(Opened)] = ("Opened the game", "who opened the game"), ["far:" + Least(Started)] = ("Raced", "who raced"), ["far:" + Least(FinishedOne)] = ("Finished a race", "who finished a race"),
        ["days:2|3|4-7|8-"] = ("More than one day", "who played on more than one day"), ["many:2|3-5|6-10|11-"] = ("More than one race", "with more than one race"), ["many:!0"] = ("At least one race", "with at least one race"), ["end:" + EndedEarly] = ("Ended early", "that ended early"), ["load:" + LoadKnown] = ("Loading time known", "with a known loading time"), ["state:" + DealtWith] = ("Dealt with", "with a problem that is dealt with"),
    };
    /// <summary>A value of "First day" can be a period, by its key: everybody who was new in it.</summary>
    static bool IsSpan(string v) => Span.IsOne(v) || Span.Days(v) != null;
    /// <summary>What a filter says on its button: "Phones or Tablets", "Not Phones", and "Raced" for everybody who got at least so far.</summary>
    public static string WantWord(DeskBook b, Dim d, string value)
    {
        var (not, any) = Named(d, value); if (Together.TryGetValue(d.Key + ":" + Join(d, any, not), out var all)) return all.Word;
        var words = Or(any.Select(v => d.Label(b, v)).Select((l, i) => i > 0 && (l.StartsWith("A ", StringComparison.Ordinal) || l.StartsWith("The ", StringComparison.Ordinal)) ? Desk.Say.Low(l) : l)) + (d.Key == "steering" ? " steering" : ""); if (d.Key == "given") words = "Started with " + words;
        // "2", "High", or "Classic" alone could be anything
        if (!not) return d.Key switch
        {
            "many" => Desk.Say.Cap(WantPhrase(b, d, value)["with ".Length..]), "began" when any.All(v => DayOf(v) != null) => Desk.Say.Cap(WantPhrase(b, d, value)), "first" => Desk.Say.Cap(WantPhrase(b, d, value)), "quality" => words + " picture quality",
            "load" => "Loaded in " + Desk.Say.Low(words), "humans" when any is ["1"] => "Raced alone", "came" when any is ["Not known"] => "Source not known", _ => words,
        };
        // "Not Phones" is short and clear, and where it is not, the words of the sentence are
        return WantPhrase(b, d, value).Split(' ', 2) switch { ["who" or "that", var did] => Desk.Say.Cap(did), var said when words.StartsWith("Not ", StringComparison.Ordinal) => Desk.Say.Cap(string.Join(' ', said)), _ => "Not " + words };
    }
    public static string WantPhrase(DeskBook b, Dim d, string value)
    {
        var (not, any) = Named(d, value); if (Together.TryGetValue(d.Key + ":" + Join(d, any, not), out var all)) return all.Phrase; if (!not) return Either(b, d, any);
        if (not && Times.Is(d)) return "not counting " + Or(any.Select(v => d.Say(b, v) is var s && s.StartsWith("around ", StringComparison.Ordinal) ? "the hour " + s : s[(s.IndexOf(' ') is var at && s[..Math.Max(0, at)] is "on" or "in" ? at + 1 : 0)..]));
        var said = Together.TryGetValue(d.Key + ":" + Join(d, any, false), out all) ? all.Phrase : Either(b, d, any);
        return said.Split(' ', 3) switch { ["who", "began", var rest] => "who did not begin " + rest, ["who", "played", var rest] => "who did not play " + rest, ["who", "started", var rest] => "who did not start " + rest, ["that", "ended", var rest] => "that did not end " + rest, ["who", ..] => "other than those " + said, ["with", ..] when d.Key == "kind" => "without" + said[4..], _ when any.Length > 1 => "neither " + said.Replace(", or ", ", nor ", StringComparison.Ordinal).Replace(" or ", " nor ", StringComparison.Ordinal), _ => "not " + said };
    }
    /// <summary>What a filter asks for, as it is said. An app from the App Store or TestFlight, nobody knows which, says TestFlight already.</summary>
    static (bool Not, string[] Any) Named(Dim d, string value) => Want(d, value) is var (not, any) && d.Key == "got" && any.Contains("apple") ? (not, [.. any.Where(v => v != "testflight")]) : (not, any);
    /// <summary>Several values in a sentence, with the words before them once: "in Canada or Poland". Names and articles stay whole.</summary>
    static string Either(DeskBook b, Dim d, string[] any)
    {
        var said = any.Select(v => (Text: d.Say(b, v), Label: d.Label(b, v))).ToList(); if (said.Count < 2) return Or(said.Select(s => s.Text));
        var words = said.Select(s => s.Text.Split(' ')).ToList();
        int n = said.Select((s, i) => s.Text.EndsWith(s.Label, StringComparison.OrdinalIgnoreCase) ? words[i].Length - s.Label.Split(' ').Length : Math.Min(words[i].Length - 1, words[i].TakeWhile(w => w.Length > 0 && char.IsLower(w[0])).Count())).Min();
        n = words[0].Take(n).TakeWhile((w, k) => words.All(o => o[k] == w)).Count(); while (n > 0 && words[0][n - 1] is "a" or "an" or "the") n--;
        return Or(said.Select((s, i) => i == 0 ? s.Text : string.Join(' ', words[i][n..])));
    }
    /// <summary>Those of some values that a filter leaves: of everybody who raced, the ones who also raced again. Null when it leaves none.</summary>
    public static string? Both(Dim d, string? had, string value)
    {
        if (had == null) return value; var (not, any) = Want(d, had);
        return d.Key == "began" ? BothDays(not, any, value) : Join(d, Want(d, value).Any.Where(v => any.Contains(v) != not), false) is { Length: > 0 } s ? s : null;
    }
    /// <summary>First days are days or periods, and what two of them have in common is a period again.</summary>
    static string? BothDays(bool not, string[] any, string value)
    {
        static (DateOnly From, DateOnly To)? Range(string v) => Span.Days(v) ?? (Span.IsOne(v) ? Span.Of(v) is { From: { } f, To: { } t } ? (f, t) : (new(2000, 1, 1), new(3000, 1, 1)) : null); static DateOnly Later(DateOnly a, DateOnly b) => a > b ? a : b; static DateOnly Sooner(DateOnly a, DateOnly b) => a < b ? a : b;
        if (Range(value) is not { } all) return null; var had = any.Select(a => (Key: a, Days: Range(a))).Where(x => x.Days != null).Select(x => (x.Key, Days: x.Days!.Value)).ToList(); List<(DateOnly From, DateOnly To)> left = [all];
        if (not) foreach (var (_, x) in had) left = [.. left.SelectMany(l => new[] { (l.From, Sooner(l.To, x.From.AddDays(-1))), (Later(l.From, x.To.AddDays(1)), l.To) }).Where(l => l.Item1 <= l.Item2)];
        else left = [.. had.Select(x => (From: Later(x.Days.From, all.From), To: Sooner(x.Days.To, all.To))).Where(l => l.From <= l.To).Distinct()];
        return left.Count == 0 ? null : string.Join('|', left.Select(l => l == all ? value : had.Find(x => x.Days == l).Key ?? Span.Key2(l.From, l.To)));
    }
    internal static string Or(IEnumerable<string> items) => items.ToList() switch { [] => "", [var a] => a, [var a, var c] => $"{a} or {c}", [.. var most, var last] => $"{string.Join(", ", most)}, or {last}" };
}

/// <summary>One figure: its value, how many cases it is taken from, and for a share how many of them it is about.</summary>
public readonly record struct Figure(double? V, int N, int? Hit = null)
{
    public static Figure Count(int n) => new(n, n);
}
public enum From { Visits, Races, Reports, Everything }
public enum Unit { Count, Share, Minutes, Seconds, Clock, Average, Frames }

/// <summary>Something that can be counted or measured, from visits, races, or reports.</summary>
public sealed record Measure(string Key, string Name, From From, Unit Unit, Func<IReadOnlyList<Fact>, Figure> Of)
{
    /// <summary>What is counted, for a number of things: the person, the race, or the visit that a row is of. Each is counted once. Null for a row that does not count.</summary>
    public Func<Fact, object?>? Thing { get; init; }
    /// <summary>For what is a part of a visit, as time is: how much there was on the days on which it counts.</summary>
    internal Func<IReadOnlyList<Fact>, Func<Visit, DateOnly, bool>, Figure>? During { get; init; }
    internal Figure In(IReadOnlyList<Fact> rows, Func<Visit, DateOnly, bool> there) => During?.Invoke(rows, there) ?? Of(rows);
    /// <summary>More of it is worse.</summary>
    public bool Bad { get; init; }
    /// <summary>A number of things, which can be drawn one by one and split into parts.</summary>
    public bool Counts => Unit == Unit.Count;
    /// <summary>It is about each person who raced, and not about each race.</summary>
    public bool Each { get; init; }
    /// <summary>What its cases are called: "of 12 starts". One race online has a start for each person in it.</summary>
    public string Cases(int n) => Each ? n == 1 ? "person" : "people" : From == From.Races ? n == 1 ? "start" : "starts" : From == From.Reports ? n == 1 ? "report" : "reports" : n == 1 ? "visit" : "visits";
}

public static class Measures
{
    /// <summary>Under this many frames a second in the middle of a race, it was slow. A device is slow when it usually is.</summary>
    public const int SlowFps = 40;
    static Measure Number(string key, string name, From from, Func<Fact, object?> thing) => new(key, name, from, Unit.Count, rows => { var all = new HashSet<object>(); foreach (var r in rows) if (thing(r) is { } x) all.Add(x); return Figure.Count(all.Count); }) { Thing = thing };
    static double? Middle(IEnumerable<double> values) { var a = values.Order().ToArray(); return a.Length == 0 ? null : a.Length % 2 == 1 ? a[a.Length / 2] : (a[a.Length / 2 - 1] + a[a.Length / 2]) / 2; }
    static Figure Part(IEnumerable<Fact> rows, Func<Fact, bool> hit, Func<Fact, bool>? of = null) { int n = 0, k = 0; foreach (var r in rows) if (of == null || of(r)) { n++; if (hit(r)) k++; } return new(n > 0 ? (double)k / n : null, n, k); }
    static Figure Mid(IEnumerable<double?> values) { var a = values.OfType<double>().ToArray(); return new(Middle(a), a.Length); }
    static Figure Average(IReadOnlyList<Fact> rows, Func<RaceRun, double?> of) { double sum = 0; int n = 0; foreach (RaceRun r in rows) if (of(r) is double v) { sum += v; n++; } return new(n > 0 ? sum / n : null, n); }
    static HashSet<Person> Racers(IEnumerable<Fact> rows) => [.. rows.Select(r => r.P).OfType<Person>()];
    /// <summary>A race that is still being driven has no end yet, and is in no share.</summary>
    static bool Over(Fact f) => f is RaceRun { Over: true };

    public static readonly IReadOnlyList<Measure> List =
    [
        Number("people", "People", From.Visits, r => r.P),
        Number("fresh", "New people", From.Visits, r => r is Visit { Back: false } v ? v.P : null),
        Number("back", "Came back", From.Visits, r => r is Visit { Back: true } v ? v.P : null),
        Number("visits", "Visits", From.Visits, r => r),
        new("minutes", "Time played", From.Visits, Unit.Minutes, rows => new(rows.Sum(r => ((Visit)r).Minutes), rows.Count)) { During = (rows, there) => new(rows.Sum(r => ((Visit)r).MinutesIn(there)), rows.Count) },
        new("stay", "Time in a visit", From.Visits, Unit.Minutes, rows => new(Middle(rows.Select(r => ((Visit)r).Minutes)), rows.Count)),
        Number("found", "Found the game", From.Everything, r => r.P),
        Number("races", "Races", From.Races, r => ((RaceRun)r).Race),
        Number("meets", "Online races", From.Races, r => ((RaceRun)r).Meet),
        Number("racers", "People who raced", From.Races, r => r.P),
        new("finished", "Finished", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Finished, Over)),
        new("early", "Ended early", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Early, Over)) { Bad = true },
        new("won", "Won", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Place == 1, r => r is RaceRun { Over: true, Mode: not "timetrial" })),
        new("again", "Raced again that day", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Next != null, Over)),
        new("debut", "Finished first race", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Finished, r => r is RaceRun { Over: true, First: true })),
        new("stayed", "Played another day", From.Races, Unit.Share, rows => { var all = Racers(rows); int k = all.Count(p => p.Days.Count > 1); return new(all.Count > 0 ? (double)k / all.Count : null, all.Count, k); }) { Each = true },
        new("each", "Races per person", From.Races, Unit.Average, rows => { int n = Racers(rows).Count; return new(n > 0 ? (double)rows.Where(r => r.P != null).Select(r => (r.P, ((RaceRun)r).Race)).Distinct().Count() / n : null, n); }) { Each = true },
        new("place", "Average place", From.Races, Unit.Average, rows => Average(rows, r => r.Place)),
        new("time", "Race time", From.Races, Unit.Clock, rows => Mid(rows.Select(r => ((RaceRun)r).Seconds))),
        // of finished ones, as one that was given up had less time for them
        new("walls", "Wall hits in a race", From.Races, Unit.Average, rows => Average(rows, r => r.Finished ? r.Walls : null)) { Bad = true },
        new("falls", "Falls in a race", From.Races, Unit.Average, rows => Average(rows, r => r.Finished ? r.Falls : null)) { Bad = true },
        new("fps", "Frames a second", From.Races, Unit.Frames, rows => Mid(rows.Select(r => ((RaceRun)r).Fps))),
        new("slow", "Slow races", From.Races, Unit.Share, rows => Part(rows, r => ((RaceRun)r).Fps < SlowFps, r => ((RaceRun)r).Fps != null)) { Bad = true },
        new("load", "Loading time", From.Visits, Unit.Seconds, rows => Mid(rows.Select(r => ((Visit)r).Load))),
        new("crashed", "Visits that crashed", From.Visits, Unit.Share, rows => Part(rows, r => ((Visit)r).Reports.Exists(x => x.Crash))) { Bad = true },
        Number("reports", "Reports", From.Reports, r => r) with { Bad = true },
        Number("problems", "Problems", From.Reports, r => ((Report)r).Problem) with { Bad = true },
        Number("hurt", "People affected", From.Reports, r => r.P) with { Bad = true },
    ];
    public static readonly IReadOnlyDictionary<string, Measure> All = List.ToDictionary(m => m.Key);

    /// <summary>A figure in words. A share of under twenty is said as the count it is: "3 of 7".</summary>
    public static string Write(Measure m, Figure f)
    {
        if (f.V is not double v) return "–"; var us = CultureInfo.InvariantCulture; static double Round(double x, int n = 0) => Math.Round(x, n, MidpointRounding.AwayFromZero);
        return m.Unit switch
        {
            Unit.Count => Say.Num(v), Unit.Share => Say.Share(f.Hit ?? 0, f.N) is { Length: > 0 } s ? s : $"{Say.Num(f.Hit ?? 0)} of {Say.Num(f.N)}",
            // what is usual is short, so a tenth of a minute counts; of a sum it does not
            Unit.Minutes => Round(v * 60) < 60 ? $"{Round(v * 60)} s" : m.Key == "stay" && v >= Say.Exact && Round(v, 1) < 10 ? $"{Round(v, 1).ToString("0.#", us)} min" : Round(v) < 6000 ? Say.Minutes(v) : $"{Say.Num(Round(v / 60))} h",
            Unit.Seconds => Round(v, 1).ToString("0.0", us) + " s", Unit.Clock => Say.Lap(v), Unit.Average => Round(v, 1).ToString("0.0", us), Unit.Frames => Say.Num(Round(v)), _ => throw new ArgumentOutOfRangeException(nameof(m)),
        };
    }
}
