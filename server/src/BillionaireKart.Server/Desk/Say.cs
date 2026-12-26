using System.Globalization;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Desk;

/// <summary>What time it is for the admin. Always now, except in development, where Kart:DeskNow can hold it still to look at old data.</summary>
public static class DeskClock
{
    public static DateTimeOffset? Held { get; set; }
    public static DateTimeOffset Now => Held ?? DateTimeOffset.UtcNow;
    public static DateOnly Today => Day(Now);
    public static DateOnly Day(DateTimeOffset t) => DateOnly.FromDateTime(OwnerTime.Of(t));
    /// <summary>When a day begins, which in some places is not at midnight when the clocks change.</summary>
    public static DateTimeOffset Begins(DateOnly day) { var zone = OwnerTime.Zone; var t = day.ToDateTime(TimeOnly.MinValue); while (zone.IsInvalidTime(t)) t = t.AddMinutes(30); return new(t, zone.GetUtcOffset(t)); }
}

/// <summary>How the admin says numbers, people, and times: the way a person would, on the owner's clock.</summary>
public static class Say
{
    static readonly CultureInfo Us = CultureInfo.InvariantCulture;
    static readonly string[] Small = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

    public static string Num(double n) => n.ToString("N0", Us);
    /// <summary>"three", and "14" from ten up: how a sentence begins. Inside of one, numbers are digits (<see cref="Mid"/>).</summary>
    public static string Word(int n) => n is >= 0 and < 10 ? Small[n] : Num(n);
    /// <summary>"one", "3", and "14", for the middle of a sentence.</summary>
    public static string Mid(int n) => n < 2 ? Word(n) : Num(n);
    public static string Cap(string s) => s.Length == 0 || s.StartsWith("iP", StringComparison.Ordinal) || s.StartsWith("iOS", StringComparison.Ordinal) || s.StartsWith("iC", StringComparison.Ordinal) ? s : char.ToUpperInvariant(s[0]) + s[1..];
    /// <summary>The first letter small, for the middle of a sentence. A name or an abbreviation stays as it is.</summary>
    public static string Low(string s) => s.Length < 2 || s.TakeWhile(c => c != ' ').Skip(1).Any(char.IsUpper) ? s : char.ToLowerInvariant(s[0]) + s[1..];
    public static string Many(int n, string one, string? more = null) => $"{Num(n)} {(n == 1 ? one : more ?? one + "s")}";
    public static string People(int n) => Many(n, "person", "people");
    public static string Races(int n) => Many(n, "race");
    public static string Times(int n) => n switch { 1 => "once", 2 => "twice", _ => $"{Num(n)} times" };
    /// <summary>"a", "a and b", "a, b, and c". Where one of them has a comma of its own, as "Seattle, iPhone" has, semicolons part them: "a; b, c; and d".</summary>
    public static string List(IEnumerable<string> items)
    {
        var all = items.ToList(); if (all.Count < 3) return string.Join(" and ", all);
        var sep = all.Exists(s => s.Contains(", ", StringComparison.Ordinal)) ? "; " : ", "; return $"{string.Join(sep, all.Take(all.Count - 1))}{sep}and {all[^1]}";
    }
    public static Markup List(IEnumerable<Markup> items)
    {
        var all = items.ToList(); var s = Markup.Empty; var sep = all.Exists(x => System.Text.RegularExpressions.Regex.Replace(x.ToString(), "<[^>]*>", "").Contains(", ", StringComparison.Ordinal)) ? "; " : ", ";
        for (int i = 0; i < all.Count; i++) s += (i == 0 ? Markup.Empty : Markup.Raw(i < all.Count - 1 ? sep : all.Count == 2 ? " and " : sep + "and ")) + all[i];
        return s;
    }
    public static string Ordinal(int n) => n + (n % 100 is > 10 and < 14 ? "th" : (n % 10) switch { 1 => "st", 2 => "nd", 3 => "rd", _ => "th" });

    /// <summary>A share is said only of twenty things and up; under that it is empty, and the counts speak.</summary>
    public const int EnoughForShare = 20;
    public static string Share(int part, int of) => of < EnoughForShare ? "" : Math.Round(100.0 * part / of, MidpointRounding.AwayFromZero) is 0 && part > 0 ? "<1%" : Math.Round(100.0 * part / of, MidpointRounding.AwayFromZero).ToString("0", Us) + "%";

    // ---- time ----
    public static string Time(DateTimeOffset t) => OwnerTime.Of(t).ToString("h:mm tt", Us);
    /// <summary>"Dec 20". The year is said once the date could be taken for one in this year.</summary>
    public static string Date(DateOnly d) => d.ToString(Math.Abs(DeskClock.Today.DayNumber - d.DayNumber) > 300 ? "MMM d, yyyy" : "MMM d", Us);
    public static string Date(DateTimeOffset t) => Date(DeskClock.Day(t));
    public static string Weekday(DateOnly d) => d.ToString("dddd", Us);
    /// <summary>"Today", "Yesterday", or "Dec 20".</summary>
    public static string DayName(DateOnly d) => (DeskClock.Today.DayNumber - d.DayNumber) switch { 0 => "Today", 1 => "Yesterday", _ => Date(d) };
    public static string DayName(DateTimeOffset t) => DayName(DeskClock.Day(t));
    /// <summary>The same as a heading: "Saturday, Dec 19".</summary>
    public static string DayHead(DateOnly d) => DayName(d) is "Today" or "Yesterday" ? DayName(d) : $"{Weekday(d)}, {Date(d)}";
    /// <summary>In a sentence: "today", "yesterday", "on Dec 20".</summary>
    public static string OnDay(DateOnly d) => DayName(d) is "Today" or "Yesterday" ? DayName(d).ToLowerInvariant() : "on " + Date(d);
    /// <summary>Over a long list: the last week by day, then by month.</summary>
    public static string ListHead(DateOnly d)
    {
        var today = DeskClock.Today;
        if (d.DayNumber > today.DayNumber - 7) return DayHead(d);
        bool year = d.Year != today.Year; var month = d.ToString(year ? "MMMM yyyy" : "MMMM", Us);
        return d.Year == today.Year && d.Month == today.Month ? "Earlier in " + month : month;
    }
    static int MinutesAgo(DateTimeOffset t) => (int)Math.Round((DeskClock.Now - t).TotalMinutes);
    /// <summary>"8 minutes ago", "Today, 2:14 PM", "Yesterday, 9:02 AM", "Dec 18".</summary>
    public static string When(DateTimeOffset t)
    {
        int m = MinutesAgo(t); if (m < 1) return "Just now"; if (m < 60) return Many(m, "minute") + " ago";
        var d = DeskClock.Day(t); return DayName(d) is "Today" or "Yesterday" ? $"{DayName(d)}, {Time(t)}" : Date(d);
    }
    /// <summary>The same with the time also on older days.</summary>
    public static string WhenFull(DateTimeOffset t) => MinutesAgo(t) < 60 ? When(t) : $"{DayName(t)}, {Time(t)}";
    /// <summary>Inside a sentence: "8 minutes ago", "today at 2:14 PM", "on Dec 18".</summary>
    public static string Said(DateTimeOffset t) { var w = When(t); return w.EndsWith("ago", StringComparison.Ordinal) || w == "Just now" ? w.ToLowerInvariant() : w.StartsWith("Today, ", StringComparison.Ordinal) ? "today at " + w[7..] : w.StartsWith("Yesterday, ", StringComparison.Ordinal) ? "yesterday at " + w[11..] : "on " + w; }
    /// <summary>In a list that stands under its day already: "18 min", "5:51 PM", "Dec 19".</summary>
    public static string Brief(DateTimeOffset t) { int m = MinutesAgo(t); var d = DeskClock.Day(t); return m < 60 ? $"{Math.Max(1, m)} min" : DayName(d) is "Today" or "Yesterday" ? Time(t) : Date(d); }
    /// <summary>In a list under <see cref="ListHead"/>: where that has said the day, the time is left to say.</summary>
    public static string Listed(DateTimeOffset t) => DeskClock.Day(t) is var d && d < DeskClock.Today && ListHead(d) == DayHead(d) ? Time(t) : Brief(t);
    /// <summary>"38 s", "2 min 14 s", "11 min", "1 h 5 min": a short time to the second. Under a second nothing was measured, only that it was short: "under a minute".</summary>
    public static string Minutes(double m) { if (m < Exact && Math.Round(m * 60, MidpointRounding.AwayFromZero) is var s and >= 1 and < Exact * 60) return Seconds(s); int n = (int)Math.Round(m, MidpointRounding.AwayFromZero); return n < 1 ? "under a minute" : n < 60 ? $"{n} min" : n % 60 == 0 ? $"{Num(n / 60)} h" : $"{Num(n / 60)} h {n % 60} min"; }
    /// <summary>Below this many minutes the seconds are said too.</summary>
    public const int Exact = 5;
    /// <summary>To the second, however long: "38 s", "2 min 14 s", "6 min 5 s".</summary>
    public static string Seconds(double seconds) { int s = (int)Math.Max(1, Math.Round(seconds, MidpointRounding.AwayFromZero)); return s < 60 ? $"{s} s" : s % 60 == 0 ? $"{Num(s / 60)} min" : $"{Num(s / 60)} min {s % 60} s"; }
    /// <summary>A race's time: "2:18.6".</summary>
    public static string Lap(double? s) => s is double x && Math.Round(x, 1, MidpointRounding.AwayFromZero) is var v ? $"{(int)(v / 60)}:{(v % 60).ToString("00.0", Us)}" : "–";
    /// <summary>"$1.0M".</summary>
    public static string Money(double n) => "$" + (n >= 1e12 ? (n / 1e12).ToString("0.0", Us) + "T" : n >= 1e9 ? (n / 1e9).ToString("0.0", Us) + "B" : n >= 1e6 ? (n / 1e6).ToString("0.0", Us) + "M" : Num(n));
}
