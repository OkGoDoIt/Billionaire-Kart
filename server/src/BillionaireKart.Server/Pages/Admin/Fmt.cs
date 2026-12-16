using System.Globalization;
using BillionaireKart.Server.Rooms;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>How the admin writes values for people.</summary>
public static class Fmt
{
    static readonly CultureInfo Us = CultureInfo.InvariantCulture; // formats numbers and dates the US way

    /// <summary>The handle's words live in the game (src/content/handles.js, embedded at build); the admin reads the same list.</summary>
    static readonly string[] Titles = LoadTitles();

    static string[] LoadTitles()
    {
        using var stream = typeof(Fmt).Assembly.GetManifestResourceStream("handles.js");
        if (stream == null) return [];
        var text = new StreamReader(stream).ReadToEnd();
        int a = text.IndexOf("HANDLE_TITLES = [", StringComparison.Ordinal), b = a < 0 ? -1 : text.IndexOf("];", a, StringComparison.Ordinal);
        return a < 0 || b < 0 ? [] : System.Text.RegularExpressions.Regex.Matches(text[a..b], "'([^']+)'").Select(m => m.Groups[1].Value).ToArray();
    }

    public static string Handle(int title, int number) =>
        $"{(title >= 0 && title < Titles.Length ? Titles[title] : "Racer")} {number:0000}";

    public static string Money(long dollars) => "$" + dollars.ToString("N0", Us);

    public static string Signed(long dollars) => (dollars >= 0 ? "+" : "−") + Money(Math.Abs(dollars));

    public static string When(DateTimeOffset t)
    {
        var ago = DateTimeOffset.UtcNow - t;
        if (ago < TimeSpan.FromMinutes(1)) return "just now";
        if (ago < TimeSpan.FromHours(1)) return $"{(int)ago.TotalMinutes} min ago";
        if (ago < TimeSpan.FromDays(1)) return $"{(int)ago.TotalHours} h ago";
        return t.UtcDateTime.ToString("MMM d, yyyy", Us);
    }

    public static string Time(double? seconds) =>
        seconds is double s ? TimeSpan.FromSeconds(s).ToString(s >= 3600 ? @"h\:mm\:ss\.ff" : @"m\:ss\.ff", Us) : "—";

    /// <summary>"45 s", "12 min", "1 h 5 min", and from two days up "3 days".</summary>
    public static string Duration(double seconds)
    {
        var t = TimeSpan.FromSeconds(Math.Max(0, Math.Round(seconds)));
        if (t < TimeSpan.FromMinutes(1)) return $"{t.Seconds} s";
        if (t < TimeSpan.FromHours(1)) return $"{(int)Math.Round(t.TotalMinutes)} min";
        return t.TotalDays >= 2 ? $"{Math.Round(t.TotalDays):0} days" : $"{(int)t.TotalHours} h {t.Minutes} min";
    }

    /// <summary>"42%" of a whole; "0%" when there is no whole.</summary>
    public static string Percent(int part, int whole) => whole <= 0 ? "0%" : Math.Round(100.0 * part / whole).ToString("0", Us) + "%";
    /// <summary>The same as words in a sentence ("69%").</summary>
    public static string Share(int part, int whole) => Percent(part, whole);

    /// <summary>"42%" from 0.42; a dash when there is no figure.</summary>
    public static string Rate(double? rate) => rate is double r ? Math.Round(100 * r).ToString("0", Us) + "%" : "—";

    /// <summary>A CSS width from a part of a whole ("37.5%").</summary>
    public static string Width(double part, double whole) => whole <= 0 ? "0%" : Math.Clamp(100 * part / whole, 0, 100).ToString("0.#", Us) + "%";

    public static string Count(int n) => n.ToString("N0", Us);

    public static string People(int n) => n == 1 ? "1 person" : Count(n) + " people";

    public static string Races(int n) => n == 1 ? "1 race" : Count(n) + " races";

    public static string One(double? v) => v is double d ? d.ToString("0.0", Us) : "—";

    public static string Ordinal(int n) => n switch { 1 => "1st", 2 => "2nd", 3 => "3rd", _ => n.ToString(Us) + "th" };

    /// <summary>How a figure moved against the span before: the arrow, the size, and whether that is up, down, or level.
    /// A share moves in points; anything else in percent. Null when there is no earlier figure to set it beside.</summary>
    public static (string Text, string Kind)? Delta(double? now, double? before, bool points = false)
    {
        if (now is not double a || before is not double b || (!points && b == 0)) return null;
        double d = points ? (a - b) * 100 : (a - b) / b * 100;
        string size = Math.Abs(Math.Round(d)).ToString("0", Us) + (points ? " pts" : "%");
        return d > 0.5 ? ("▲ " + size, "up") : d < -0.5 ? ("▼ " + size, "down") : (size, "flat");
    }

    public static string Phase(Phase p) => p switch
    {
        Rooms.Phase.Lobby => "Lobby",
        Rooms.Phase.Track => "Picking a track",
        Rooms.Phase.Race => "Racing",
        Rooms.Phase.Results => "Results",
        _ => throw new ArgumentOutOfRangeException(nameof(p)),
    };

    public static string Level(CpuLevel l) => l switch
    {
        CpuLevel.Easy => "Easy",
        CpuLevel.Normal => "Normal",
        CpuLevel.Hard => "Hard",
        _ => throw new ArgumentOutOfRangeException(nameof(l)),
    };
}
