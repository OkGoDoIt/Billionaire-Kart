namespace BillionaireKart.Server.Desk;

/// <summary>What a sentence counts, which the filters behind it have to fit.</summary>
public enum Noun { People, Races, Problems, Devices, Releases, Visits }

/// <summary>What a list is narrowed to, in words that follow what is counted. A filter on people says of anything else whose it is ("17 problems that hit people who came back"),
/// and one on how a race was driven says of anything else that there was such a race ("5 people with a race given up").</summary>
public static class Phrases
{
    /// <summary>The filters that are about people, whatever is counted.</summary>
    public static readonly string[] Folk = ["far", "back", "ever", "came", "landed", "began", "first", "days", "many", "by"];
    /// <summary>How a race ended, which stands last, and is the verb where nothing else is.</summary>
    public static readonly string[] Ends = ["end", "place", "spot"];
    static readonly HashSet<string> Races = ["racer", "skill", "cc", "online", "mode", "controls", "steering", "humans", .. Ends];

    /// <summary>What is said with "who" is one phrase ("who came back and began on the front page"), and what is not so comes last, or it would be read as true of what follows.</summary>
    static string Words(DeskBook b, IEnumerable<KeyValuePair<string, string>> f)
    {
        const string Who = "who ", Not = "not ", New = "here "; List<string> said = [.. f.Select(x => Dims.WantPhrase(b, Dims.All[x.Key], x.Value))], not = [.. said.Where(s => s.StartsWith(Not, StringComparison.Ordinal))]; string[] who = [.. said.Where(s => s.StartsWith(Who, StringComparison.Ordinal)).Select(s => s[Who.Length..])];
        return string.Join(' ', [.. said.Where(s => s.StartsWith(New, StringComparison.Ordinal)), .. who.Length == 0 ? Array.Empty<string>() : [Who + (who.Length == 2 && who[0].Contains(" and ", StringComparison.Ordinal) ? $"{who[0]}, and {who[1]}" : Say.List(who))], .. said.Where(s => !Array.Exists([Who, Not, New], x => s.StartsWith(x, StringComparison.Ordinal))), .. not.Count > 0 ? [Say.List(not)] : Array.Empty<string>()]);
    }
    /// <summary>"in the United States on phones", for people the way they are said first, for anything else what it is itself and then whose.</summary>
    public static string Of(DeskBook b, Noun noun, IEnumerable<KeyValuePair<string, string>> filters)
    {
        var f = filters.Where(x => Dims.All.ContainsKey(x.Key)).OrderBy(x => Dims.At(x.Key)).ToList(); bool person = noun == Noun.People, raced = f.Exists(x => Races.Contains(x.Key));
        bool Race(string key) => raced && (Races.Contains(key) || key is "track" or "tv"); bool Whose(string key) => !person && (key == "who" || Folk.Contains(key));
        var race = Words(b, f.Where(x => Race(x.Key)).OrderBy(x => Array.IndexOf(Ends, x.Key)));
        return string.Join(' ', new[] { Words(b, f.Where(x => !Race(x.Key) && !Whose(x.Key))), race.Length > 0 && noun != Noun.Races ? "with a race " + race : race, person ? "" : Of(b, noun, f.FirstOrDefault(x => x.Key == "who").Value, People(b, f)) }.Where(s => s.Length > 0));
    }
    /// <summary>What is said of the people alone: "who came back".</summary>
    public static string People(DeskBook b, IEnumerable<KeyValuePair<string, string>> filters) => Words(b, filters.Where(x => Folk.Contains(x.Key)).OrderBy(x => Dims.At(x.Key)));
    static string Of(DeskBook b, Noun noun, string? who, string folk)
    {
        if (who == null && folk.Length == 0) return ""; var (not, any) = who == null ? default : Dims.Want(who); var names = who == null ? "" : Dims.Or(any.Select(k => Dims.All["who"].Say(b, k)["by ".Length..]));
        var whose = noun switch { Noun.Problems => "that hit", Noun.Devices => "of", Noun.Releases => "with", _ => "by" };
        return $"{whose} {(who == null ? "people " + folk : (not ? "people other than " : "") + names + (folk.Length > 0 ? ", " + folk : ""))}";
    }

    /// <summary>How the races of a list ended, as a verb: " were given up in the second quarter of lap 2". Empty where the list holds all of them.</summary>
    public static string Ended(View v, int n)
    {
        string? Said(string dim) => v[dim] is { } f ? Dims.WantPhrase(v.Book, Dims.All[dim], f) : null;
        var (end, place, spot) = (Said("end"), Said("place"), Said("spot")?.Replace("ended in", "in", StringComparison.Ordinal)); var be = v["end"] == "going" ? n == 1 ? "is" : "are" : n == 1 ? "was" : "were"; const string That = "that ";
        var did = place != null && end is null or "finished" ? place : end == null ? null : end.StartsWith(That, StringComparison.Ordinal) ? end[That.Length..] : $"{be} {end}";
        if (did != null && place?.StartsWith("not ", StringComparison.Ordinal) == true && end is null or "finished") did = $"{be} {did}";
        if (spot != null) did = (did ?? "ended") + (spot.StartsWith("not ", StringComparison.Ordinal) ? ", but " : " ") + spot;
        return did == null ? "" : " " + did;
    }
}
