using System.Globalization;
using System.Text.Json;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

public sealed partial class AnalyticsModel
{
    public TestFlightSnapshot? Beta { get; private set; }
    public string? BetaTrend { get; private set; }
    public string BetaStatus => Beta switch
    {
        null => "Waiting for the first count",
        { Stale: true } => "Counts are out of date",
        { LinkEnabled: false } => "Public link off",
        { Remaining: 0 } => "Beta full",
        { Remaining: 1 } => "1 spot left",
        { Low: true } b => $"{Fmt.Count(b.Remaining)} spots left",
        _ => "Public link on"
    };

    async Task<string?> LoadTestFlight()
    {
        if (Beta == null || Beta.CheckedAt < Slice.From) return null;
        var rows = await db.TestFlightSnapshots.AsNoTracking().Where(s => s.CheckedAt >= Slice.From && s.CheckedAt <= Beta.CheckedAt)
            .OrderBy(s => s.CheckedAt).ToListAsync();
        // A snapshot is a population, not a number of events. Take the last observation in each UTC
        // interval. Leave gaps for missed checks and don't draw zeros before collection began.
        var step = (Beta.CheckedAt - rows.First().CheckedAt).TotalDays < 1 ? TimeSpan.FromHours(1) : Step;
        var buckets = rows.GroupBy(s => s.CheckedAt.UtcTicks / step.Ticks).ToDictionary(g => g.Key, g => g.Last());
        var first = buckets.Keys.Min();
        var points = Enumerable.Range(0, (int)(buckets.Keys.Max() - first + 1)).Select(i => first + i).ToArray();
        string label = step.TotalHours != 1 ? "MMM d" : points.Length == 1 ? "MMM d, HH:mm" : "HH:mm";
        return JsonSerializer.Serialize(new
        {
            title = "External TestFlight testers",
            labels = points.Select(p => new DateTime(p * step.Ticks, DateTimeKind.Utc)
                .ToString(label, CultureInfo.InvariantCulture)),
            series = new[]
            {
                new { name = "Signed up", values = points.Select(p => buckets.GetValueOrDefault(p)?.SignedUp) },
                new { name = "Installed", values = points.Select(p => buckets.GetValueOrDefault(p)?.Installed) },
            }
        });
    }
}
