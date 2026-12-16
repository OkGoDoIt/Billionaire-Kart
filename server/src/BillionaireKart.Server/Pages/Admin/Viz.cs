using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;
using BillionaireKart.Server.Analytics;
using Microsoft.AspNetCore.Html;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>The admin's small pictures, drawn by the server: what a table cell or a card shows in place of a figure
/// that has to be read. Each says its figure to a screen reader, and on hover or a tap.</summary>
public static class Viz
{
    static string N(double v) => v.ToString("0.#", CultureInfo.InvariantCulture);
    static string E(string s) => HtmlEncoder.Default.Encode(s);

    /// <summary>Twelve weeks as twelve small columns, this week last. A full column is two hours or more in the week.</summary>
    public static IHtmlContent Weeks(double[] minutes, string what = "played")
    {
        int on = minutes.Count(m => m > 0);
        var said = $"{char.ToUpperInvariant(what[0])}{what[1..]} in {on} of the last {minutes.Length} weeks";
        var s = new StringBuilder($"<span class=\"weeks\" role=\"img\" aria-label=\"{E(said)}\" data-tip=\"{E(said)}|{E(Fmt.Duration(minutes.Sum() * 60))} in all\">");
        foreach (var m in minutes) s.Append(m > 0 ? $"<i class=\"on\" style=\"height:{N(Math.Max(22, 100 * Math.Min(1, Math.Sqrt(m / 120))))}%\"></i>" : "<i></i>");
        return new HtmlString(s.Append("</span>").ToString());
    }

    /// <summary>A dot for each one: filled for those that count in full, hollow for the rest.</summary>
    public static IHtmlContent Dots(int filled, int hollow, string said, int most = 14)
    {
        if (filled + hollow == 0) return new HtmlString("<span class=\"sub\">—</span>");
        int f = Math.Min(filled, most), h = Math.Min(hollow, most - f), more = filled + hollow - f - h;
        return new HtmlString($"<span class=\"dots\" role=\"img\" aria-label=\"{E(said)}\" data-tip=\"{E(said)}\">{string.Concat(Enumerable.Repeat("<i class=\"on\"></i>", f))}{string.Concat(Enumerable.Repeat("<i></i>", h))}{(more > 0 ? $"<small>+{more}</small>" : "")}</span>");
    }

    /// <summary>A share of a whole as a short bar, with what it says beside it.</summary>
    public static IHtmlContent Share(double part, double whole, string text, string said) =>
        new HtmlString($"<span class=\"share-of\" data-tip=\"{E(said)}\"><span class=\"meter\"><i style=\"width:{Fmt.Width(part, whole)}\"></i></span><span>{E(text)}</span></span>");

    /// <summary>How races ended, as one bar: finished, started over, quit, and (what is left) the game closed. Shares from 0 to 1.</summary>
    public static IHtmlContent Ends(double finished, double restarted, double quit)
    {
        double closed = Math.Max(0, 1 - finished - restarted - quit);
        var said = $"{Fmt.Rate(finished)} finished|{Fmt.Rate(restarted)} started over|{Fmt.Rate(quit)} quit|{Fmt.Rate(closed)} closed the game";
        return new HtmlString($"<span class=\"race-ends\" role=\"img\" aria-label=\"{E(said.Replace("|", ", "))}\" data-tip=\"{E(said)}\"><i class=\"done\" style=\"flex:{N3(finished)}\"></i><i class=\"again\" style=\"flex:{N3(restarted)}\"></i><i class=\"quit\" style=\"flex:{N3(quit)}\"></i><i class=\"shut\" style=\"flex:{N3(closed)}\"></i></span>");
    }
    static string N3(double v) => v.ToString("0.###", CultureInfo.InvariantCulture);

    /// <summary>An average place on a line from 1st (left) to 8th.</summary>
    public static IHtmlContent Place(double? place) => place is not double p ? new HtmlString("<span class=\"sub\">—</span>")
        : new HtmlString($"<span class=\"placed\"><span class=\"place-line\"><i style=\"left:{N(Math.Clamp((p - 1) / 7, 0, 1) * 100)}%\"></i></span><span>{p.ToString("0.0", CultureInfo.InvariantCulture)}</span></span>");

    /// <summary>How close two people are: two circles, apart for strangers and nearly one for the closest.</summary>
    public static IHtmlContent Closeness(double of100, string a, string b, string word)
    {
        const double r = 58; double d = 2 * r * (1.14 - 0.94 * Math.Clamp(of100, 0, 100) / 100), x = 160 - d / 2, y = 160 + d / 2;
        return new HtmlString($"<svg class=\"closeness\" viewBox=\"0 0 320 124\" role=\"img\" aria-label=\"{E($"{a} and {b}: {word}, {of100:0} of 100")}\"><circle class=\"a\" cx=\"{N(x)}\" cy=\"62\" r=\"{N(r)}\"/><circle class=\"b\" cx=\"{N(y)}\" cy=\"62\" r=\"{N(r)}\"/></svg>");
    }

    public sealed record Moment(DateTimeOffset At, double Minutes, string Tip, bool Quiet = false);

    /// <summary>Things that happened between two dates, as dots on a line: a bigger one went on for longer.</summary>
    public static IHtmlContent Timeline(IReadOnlyCollection<Moment> moments, DateTimeOffset from, DateTimeOffset to)
    {
        double span = Math.Max(1, (to - from).TotalSeconds);
        var s = new StringBuilder("<div class=\"timeline\"><div class=\"line\">");
        foreach (var m in moments.OrderByDescending(m => m.Minutes)) s.Append($"<i class=\"{(m.Quiet ? "quiet" : "")}\" style=\"left:{N(100 * Math.Clamp((m.At - from).TotalSeconds / span, 0, 1))}%;--d:{N(10 + 20 * Math.Min(1, Math.Sqrt(m.Minutes / 60)))}px\" data-tip=\"{E(m.Tip)}\"></i>");
        s.Append("</div><div class=\"ends\">");
        for (int i = 0; i < 4; i++) s.Append($"<span>{(i == 3 ? "Today" : (from + (to - from) * (i / 3.0)).UtcDateTime.ToString("MMM d", CultureInfo.InvariantCulture))}</span>");
        return new HtmlString(s.Append("</div></div>").ToString());
    }
}
