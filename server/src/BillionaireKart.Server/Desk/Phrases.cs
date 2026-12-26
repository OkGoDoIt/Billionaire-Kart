namespace BillionaireKart.Server.Desk;

/// <summary>What a sentence counts, which the filters behind it have to fit.</summary>
public enum Noun { People, Races, Problems, Devices, Releases, Visits }

/// <summary>What a list is narrowed to, in words that follow what is counted. A filter on people says of anything else whose it is ("17 problems that hit people who came back"),
/// and one on how a race was driven says of anything else that there was such a race ("5 people with a race given up").</summary>
public static class Phrases
{
    /// <summary>The filters that are about people, whatever is counted.</summary>
    public static readonly string[] Folk = ["far", "back", "ever", "came", "landed", "began", "first", "days", "many", "given", "by"];
    /// <summary>How a race ended, which stands last, and is the verb where nothing else is.</summary>
    public static readonly string[] Ends = ["end", "place", "spot"];
    static readonly HashSet<string> Races = ["racer", "skill", "cc", "online", "mode", "controls", "steering", "humans", "debut", .. Ends];

    static IEnumerable<string> Said(DeskBook b, IEnumerable<KeyValuePair<string, string>> f, string? period = null) => f.Select(x => x.Key == "began" && x.Value == period ? "who were new" : Dims.WantPhrase(b, Dims.All[x.Key], x.Value));
    /// <summary>What is said with "who" is one phrase ("who came back and began on the front page"), and what is not so comes last, or it would be read as true of what follows.</summary>
    static string Words(IEnumerable<string> phrases)
    {
        const string Who = "who "; static bool Starts(string s, params string[] all) => Array.Exists(all, x => s.StartsWith(x, StringComparison.Ordinal));
        List<string> said = [.. phrases], not = [.. said.Where(s => Starts(s, "not ", "neither "))]; string[] who = [.. said.Where(s => Starts(s, Who)).Select(s => s[Who.Length..])];
        return string.Join(' ', [.. said.Where(s => Starts(s, "here ", "first here ")), .. who.Length == 0 ? Array.Empty<string>() : [Who + (who.Length == 2 && who[0].Contains(" and ", StringComparison.Ordinal) ? $"{who[0]}, and {who[1]}" : Say.List(who))], .. said.Where(s => !Starts(s, Who, "not ", "neither ", "here ", "first here ")), .. not.Count > 0 ? [Say.List(not)] : Array.Empty<string>()]);
    }
    /// <summary>"in the United States on phones", for people the way they are said first, for anything else what it is itself and then whose.</summary>
    /// <param name="period">The open period, where the sentence says it as well.</param>
    public static string Of(DeskBook b, Noun noun, IEnumerable<KeyValuePair<string, string>> filters, string? period = null)
    {
        var f = filters.Where(x => Dims.All.ContainsKey(x.Key)).OrderBy(x => Dims.At(x.Key)).ToList(); bool person = noun == Noun.People, raced = f.Exists(x => Races.Contains(x.Key));
        bool Race(string key) => raced && (Races.Contains(key) || key is "track" or "tv"); bool Whose(string key) => !person && (key == "who" || Folk.Contains(key)); string? Filter(string key) => f.FirstOrDefault(x => x.Key == key).Value;
        if (noun == Noun.Races) return Join(Words(Said(b, f.Where(x => !Race(x.Key) && !Whose(x.Key)))), Words(Said(b, f.Where(x => Race(x.Key)).OrderBy(x => Array.IndexOf(Ends, x.Key)))), Of(b, noun, Filter("who"), People(b, f, period)));
        // "who raced on Davos Circuit", and where it is about how a race ended, "with a race on Davos Circuit that was given up"
        var race = Words(Said(b, f.Where(x => Race(x.Key) && !Ends.Contains(x.Key)))); var ended = Ended(b, Filter, 1); var did = !raced ? null : ended.Length > 0 ? Join("with a race", race, "that" + ended) : person ? "who raced " + race : "with a race " + race;
        var own = Said(b, f.Where(x => !Race(x.Key) && !Whose(x.Key) && x.Key != "who"), period);
        return Join(person ? Named(b, Filter("who")) : "", Words(did == null ? own : own.Append(did)), person ? "" : Of(b, noun, Filter("who"), People(b, f, period)));
    }
    static string Join(params string[] parts) => string.Join(' ', parts.Where(s => s.Length > 0));
    static string Names(DeskBook b, string[] any) => Dims.Or(any.Select(k => Dims.All["who"].Say(b, k)["by ".Length..]));
    /// <summary>"named Tobias", or "other than Tobias".</summary>
    static string Named(DeskBook b, string? who) { if (who == null) return ""; var (not, any) = Dims.Want(who); return not ? "other than " + Names(b, any) : $"named {Names(b, any)}"; }
    /// <summary>What is said of the people alone: "who came back".</summary>
    public static string People(DeskBook b, IEnumerable<KeyValuePair<string, string>> filters, string? period = null) => Words(Said(b, filters.Where(x => Folk.Contains(x.Key)).OrderBy(x => Dims.At(x.Key)), period));
    static string Of(DeskBook b, Noun noun, string? who, string folk)
    {
        if (who == null && folk.Length == 0) return ""; var (not, any) = who == null ? default : Dims.Want(who); var names = who == null ? "" : Names(b, any);
        var whose = noun switch { Noun.Problems => "that hit", Noun.Devices => "of", Noun.Releases => "with", _ => "by" };
        return $"{whose} {(who == null ? "people " + folk : (not ? "people other than " : "") + names + (folk.Length > 0 ? ", " + folk : ""))}";
    }

    /// <summary>How the races of a list ended, as a verb: " were given up in the second quarter of lap 2". Empty where the list holds all of them.</summary>
    public static string Ended(View v, int n) => Ended(v.Book, dim => v[dim], n);
    static string Ended(DeskBook b, Func<string, string?> filter, int n)
    {
        string? Said(string dim) => filter(dim) is { } f ? Dims.WantPhrase(b, Dims.All[dim], f) : null;
        var (end, place, spot) = (Said("end"), Said("place"), Said("spot")?.Replace("ended in", "in", StringComparison.Ordinal)); var be = filter("end") == "going" ? n == 1 ? "is" : "are" : n == 1 ? "was" : "were"; const string That = "that ";
        var did = place != null && end is null or "finished" ? place : end == null ? null : end.StartsWith(That, StringComparison.Ordinal) ? end[That.Length..] : $"{be} {end}";
        if (did != null && place?.StartsWith("not ", StringComparison.Ordinal) == true && end is null or "finished") did = $"{be} {did}";
        if (spot != null) did = (did ?? "ended") + (spot.StartsWith("not ", StringComparison.Ordinal) ? ", but " : " ") + spot;
        return did == null ? "" : " " + did;
    }
}
