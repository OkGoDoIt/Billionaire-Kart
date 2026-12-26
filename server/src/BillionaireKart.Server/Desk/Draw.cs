using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>The small pieces that every screen is made of: icons, faces, names, and marks. One thing looks the same everywhere.</summary>
public static class Draw
{
    static readonly Dictionary<string, string> Icons = new()
    {
        ["today"] = "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6\"/>",
        ["people"] = "<circle cx=\"9\" cy=\"8.5\" r=\"3.5\"/><path d=\"M2.5 19.5c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 5.3a3.5 3.5 0 0 1 0 6.4M18 14.5c2 .8 3.2 2.5 3.5 5\"/>",
        ["racing"] = "<path d=\"M5 21V4M5 4h14v9H5M9.7 4v9M14.3 4v9M5 8.5h14\"/>",
        ["explore"] = "<path d=\"M4 4v16h16M8.5 15.5v-4M13 15.5v-8M17.5 15.5v-6\"/>",
        ["todo"] = "<circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"m8.5 12.3 2.4 2.4 4.6-5\"/>",
        ["sort"] = "<path d=\"M8 5v14M4.500 15.500 8 19l3.500-3.500M16 19V5M12.500 8.500 16 5l3.500 3.500\"/>", ["filter"] = "<path d=\"M4 6.5h16M7 12h10M10 17.5h4\"/>", ["plus"] = "<path d=\"M12 5v14M5 12h14\"/>", ["road"] = "<path d=\"M3 7h9a4 4 0 0 1 4 4v6M3 12h5a3 3 0 0 1 3 3v2M3 4h18\"/>",
        ["growth"] = "<path d=\"M12 20.5V10M12 10c0-3.5-2.5-6-7.5-6 0 4 2.5 6 7.5 6zM12 13.5c0-3 2.3-5.5 7.5-5.5 0 4-2.8 5.5-7.5 5.5z\"/>",
        ["problems"] = "<path d=\"M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.3\"/>",
        ["settings"] = "<path d=\"M4 7h9M17 7h3M4 17h3M11 17h9\"/><circle cx=\"15\" cy=\"7\" r=\"2\"/><circle cx=\"9\" cy=\"17\" r=\"2\"/>",
        ["search"] = "<circle cx=\"10.5\" cy=\"10.5\" r=\"6\"/><path d=\"m15 15 5.5 5.5\"/>",
        ["back"] = "<path d=\"m14.5 5-7 7 7 7\"/>", ["next"] = "<path d=\"m9.5 5 7 7-7 7\"/>", ["down"] = "<path d=\"m6 9.5 6 6 6-6\"/>", ["close"] = "<path d=\"m6 6 12 12M18 6 6 18\"/>",
        ["more"] = "<circle cx=\"5.5\" cy=\"12\" r=\"1\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"18.5\" cy=\"12\" r=\"1\"/>",
        ["check"] = "<path d=\"m5 12.5 4.5 4.5L19 7.5\"/>", ["beside"] = "<path d=\"M4 5h6.5v14H4zM13.5 5H20v14h-6.5z\"/>",
        ["phone"] = "<rect x=\"7\" y=\"3\" width=\"10\" height=\"18\" rx=\"2\"/><path d=\"M11 18h2\"/>", ["tablet"] = "<rect x=\"4.5\" y=\"3\" width=\"15\" height=\"18\" rx=\"2\"/><path d=\"M11 18h2\"/>",
        ["computer"] = "<rect x=\"3\" y=\"5\" width=\"18\" height=\"11.5\" rx=\"1.5\"/><path d=\"M9 20h6M12 16.5V20\"/>", ["tv"] = "<rect x=\"2.5\" y=\"6\" width=\"19\" height=\"12.5\" rx=\"1.5\"/><path d=\"m8.5 2.5 3.5 3.5 3.5-3.5\"/>",
        ["star"] = "<path d=\"m12 4 2.4 5.1 5.6.7-4.1 3.9 1 5.6-4.9-2.7-4.9 2.7 1-5.6L4 9.8l5.6-.7z\" fill=\"currentColor\"/>", ["link"] = "<path d=\"M10 14a4 4 0 0 0 6 .3l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-6-.3l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>",
        ["pencil"] = "<path d=\"M4 20l1-4.5L16 4.5 19.5 8 8.5 19z\"/>",
    };
    /// <summary>One of the icons above. An unknown name is a mistake in the code.</summary>
    public static Markup Icon(string name, string cls = "") => Markup.Of($"<svg class=\"i {cls}\" viewBox=\"0 0 24 24\" aria-hidden=\"true\">{Markup.Raw(Icons[name])}</svg>");
    public static string IconOf(Place p) => p.ToString().ToLowerInvariant();

    static string FlagOf(string? cc) => cc is { Length: 2 } && char.IsAsciiLetter(cc[0]) && char.IsAsciiLetter(cc[1]) ? string.Concat(cc.ToUpperInvariant().Select(c => char.ConvertFromUtf32(0x1F1A5 + c))) : "";
    public static Markup Flag(string? cc, string? name = null) => FlagOf(cc) is { Length: > 0 } f ? Markup.Of($"<span class=\"flag\" role=\"img\" aria-label=\"{name ?? Countries.Name(cc!)}\">{f}</span>") : Markup.Empty;
    internal static Markup FlagGlyph(string? cc) => FlagOf(cc) is { Length: > 0 } f ? Markup.Of($"<span class=\"gf\" aria-hidden=\"true\">{f}</span>") : Markup.Empty;

    /// <summary>The racer somebody drives most, or their device while they have not raced; with a flag for where they are, and a dot while they are here.</summary>
    public static Markup Face(Person? p, int size, bool flag = true, bool dot = true)
    {
        if (p == null) return Markup.Of($"<span class=\"face\" style=\"--f:{size}px\"><span class=\"none\"></span></span>");
        var picture = p.Face is { } f && Names.IsRacer(f) ? Markup.Of($"<img src=\"/assets/portraits/{f}.webp\" alt=\"\" width=\"{size}\" height=\"{size}\" loading=\"lazy\">") : Markup.Of($"<span class=\"none\">{Icon(p.Devices[0].Kind)}</span>");
        return Markup.Of($"<span class=\"face\" style=\"--f:{size}px\">{picture}{(p.Here && dot ? Markup.Raw("<span class=\"on\" role=\"img\" aria-label=\"Playing now\"></span>") : null)}{(flag ? Flag(p.Now?.Country) : null)}</span>");
    }
    /// <summary>The mark of a name that the owner gave. It never stands alone on a line: a word joiner holds it to the last word.</summary>
    public static Markup Star(Person p) => p.Star ? Markup.Of($"<span class=\"nw\">\u2060{Icon("star", "star")}</span>") : Markup.Empty;
    public static Markup Tags(Person p) => p.Banned ? Markup.Raw("<span class=\"tag bad\">Banned</span>") : Markup.Empty;
    /// <summary>What to call them: "You" for the owner, and "you" inside a sentence.</summary>
    public static string Name(Person? p, bool start = true) => p == null ? start ? "Somebody removed" : "somebody removed" : p.You ? start ? "You" : "you" : p.Name;
    public static Markup NameLink(Screen d, Person? p, bool start = true) => p == null ? Markup.Of($"{Name(null, start)}") : Markup.Of($"<a class=\"lk\" href=\"{d.To(p)}\">{Name(p, start)}</a>");
    /// <summary>A person as a line in a list on the right side.</summary>
    public static Markup PersonRow(Screen d, Person p, Markup? note = null, Markup? right = null) => Markup.Of($"<a class=\"fk\" href=\"{d.To(p)}\">{Face(p, 26, flag: false)}<span><span class=\"nm\">{Name(p)}</span>{Star(p)}{(note is { IsEmpty: false } ? Markup.Of($" <span class=\"m\">{note}</span>") : null)}</span>{(right is { IsEmpty: false } ? Markup.Of($"<span class=\"r m n\">{right}</span>") : null)}</a>");
    /// <summary>Where somebody is, unless their name says it already.</summary>
    public static string Spot(Person p) => p.NameIs == NameKind.Label && p.Now?.City is { } c && p.Name.StartsWith(c + ",", StringComparison.Ordinal) ? "" : p.Now?.City ?? "";

    public static Markup TrackPicture(string? id, string cls = "pic") => id != null && Names.IsTrack(id) ? Markup.Of($"<img class=\"{cls}\" src=\"/assets/tracks/{id}.webp\" alt=\"\" loading=\"lazy\">") : Markup.Of($"<span class=\"{cls}\"></span>");
    public static Markup RacerPicture(string? id, string cls = "pic") => id != null && Names.IsRacer(id) ? Markup.Of($"<img class=\"{cls}\" src=\"/assets/portraits/{id}.webp\" alt=\"\" loading=\"lazy\">") : Markup.Empty;
    public static string Track(string? id) => id == null ? "an unknown track" : Names.Track(id);

    // Marks. A dot is a person, or a race that was finished: solid when they came back for more, open when not. A race that ended early is a
    // cross, and one started over is a ring with a gap, so that the shape alone tells them apart.
    public static Markup Mark(string kind = "", string? color = null) => Markup.Of($"<i class=\"d {kind}\"{(color != null ? Markup.Of($" style=\"--c:{color}\"") : null)}></i>");
    /// <summary>Its shape alone, for pictures with colors of their own.</summary>
    internal static string EndingShape(string end) => end switch { "restarted" => "gap", "quit" or "crashed" or "closed" => "x", "going" => "o", _ => "" };
    public static Markup Ending(string? end) => end is "restarted" or "quit" or "crashed" or "closed" ? Mark(EndingShape(end), Colors.Of("end", end, 0)) : Mark();
    /// <summary>How a race went, after the person's name: "won", "finished 3rd", "gave up on lap 2 after 1 min 12 s".</summary>
    public static string Ended(RaceRun r) => EndedOn(r) + After(r);
    /// <summary>How long a race was driven that was not finished: " after 38 s", " after at least 38 s" where the last moments are not known, and " before the start".</summary>
    public static string After(RaceRun r) => r.Finished || r.End == "going" || r.Drove is not double s ? "" : s >= .05 ? $" after {(r.DroveAll ? "" : "at least ")}{Say.Seconds(s)}" : r.DroveAll ? " before the start" : "";
    /// <summary>The same without the time, for a sentence that goes on with the track.</summary>
    public static string EndedOn(RaceRun r) => r.End switch
    {
        "finished" => r.Place == 1 ? "won" : r.Place is int p ? "finished " + Say.Ordinal(p) : r.Seconds is double s ? "drove " + Say.Lap(s) : "finished",
        "restarted" => $"started over on lap {r.Lap}", "quit" => $"gave up on lap {r.Lap}", "crashed" => $"had the game crash on lap {r.Lap}", "going" => $"{(r.P is { You: true } ? "are" : "is")} on lap {r.Lap}", _ => $"closed the game on lap {r.Lap}",
    };
    /// <summary>The same without a name before it: "Finished 3rd", "The game crashed on lap 2".</summary>
    public static string EndedAlone(RaceRun r) => r.End == "crashed" ? $"The game crashed on lap {r.Lap}{After(r)}" : Say.Cap(Ended(r));
    public static Markup Key(string solid, string open) => Markup.Of($"<div class=\"key\"><span><i class=\"d\"></i>{solid}</span><span><i class=\"d o\"></i>{open}</span></div>");
    /// <summary>A name that ends a line at the dot of an address rather than in the middle of a word.</summary>
    public static Markup Broken(string name) => Markup.Join(Wide.Pieces(name).Select((x, i) => i > 0 && x[0] != ' ' ? Markup.Of($"<wbr>{x}") : Markup.Of($"{x}")));
    /// <summary>What a small note beside the pointer says (desk.js): a heading and lines.</summary>
    public static Markup Tip(params IEnumerable<string?> lines) => Markup.Of($"data-tip=\"{string.Join('|', lines.Where(l => !string.IsNullOrEmpty(l)).Select(l => l!.Replace('|', '/')))}\"");
}
