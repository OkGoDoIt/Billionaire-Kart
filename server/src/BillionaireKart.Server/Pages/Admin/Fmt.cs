using System.Globalization;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>How the admin writes values for people.</summary>
public static class Fmt
{
    static readonly CultureInfo Us = CultureInfo.InvariantCulture; // formats numbers and dates the US way

    public static string Handle(int title, int number) => $"{Data.Handles.Title(title) ?? "Racer"} #{number}";

    public static string Money(long dollars) => "$" + dollars.ToString("N0", Us);

    public static string Signed(long dollars) => (dollars >= 0 ? "+" : "−") + Money(Math.Abs(dollars));

    /// <summary>"just now", "12 min ago", "today, 3:07 PM", "yesterday, 9:12 PM", or "Dec 20, 3:07 PM", on the owner's clock.</summary>
    public static string When(DateTimeOffset t)
    {
        var ago = DateTimeOffset.UtcNow - t;
        if (ago < TimeSpan.FromMinutes(1)) return "just now";
        if (ago < TimeSpan.FromHours(1)) return $"{(int)ago.TotalMinutes} min ago";
        return $"{Day(t)}, {Clock(t)}";
    }
    static string Clock(DateTimeOffset t) => OwnerTime.Of(t).ToString("h:mm tt", Us);

    /// <summary>"Dec 20, 3:07 PM", never in words.</summary>
    public static string Exact(DateTimeOffset t) => $"{Date(t)}, {Clock(t)}";

    /// <summary>"today", "yesterday", or the date.</summary>
    public static string Day(DateTimeOffset t) => (OwnerTime.Of(DateTimeOffset.UtcNow).Date - OwnerTime.Of(t).Date).Days switch { 0 => "today", 1 => "yesterday", _ => Date(t) };

    /// <summary>"Dec 20", with the year when it is another one.</summary>
    public static string Date(DateTimeOffset t) => OwnerTime.Of(t) is var d && d.Year == OwnerTime.Of(DateTimeOffset.UtcNow).Year ? d.ToString("MMM d", Us) : d.ToString("MMM d, yyyy", Us);

    /// <summary>"3 PM": the hour that something was in.</summary>
    public static string Hour(DateTimeOffset t) => OwnerTime.Of(t).ToString("h tt", Us);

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
    /// A share moves in points; anything else in percent, and from nothing at all it is new. Null when there is no earlier figure
    /// to set it beside.</summary>
    public static (string Text, string Kind)? Delta(double? now, double? before, bool points = false)
    {
        if (now is not double a || before is not double b) return null;
        if (!points && b == 0) return a > 0 ? ("New", "up") : null;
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
