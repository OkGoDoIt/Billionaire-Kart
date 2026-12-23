using System.Text.Json;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;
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
        // A snapshot is a population, not a number of events. Take the last observation in each hour or
        // day. Leave gaps for missed checks and don't draw zeros before collection began.
        var step = (Beta.CheckedAt - rows[0].CheckedAt).TotalDays < 1 ? TimeSpan.FromHours(1) : Step;
        var starts = OwnerTime.Steps(rows[0].CheckedAt, Beta.CheckedAt.AddTicks(1), step);
        var points = starts.Select((from, i) => (From: from, Last: rows.LastOrDefault(s => s.CheckedAt >= from && (i + 1 == starts.Length || s.CheckedAt < starts[i + 1])))).ToArray();
        string Label(DateTimeOffset t) => step.TotalHours != 1 ? Fmt.Date(t) : points.Length == 1 ? $"{Fmt.Date(t)}, {Fmt.Hour(t)}" : Fmt.Hour(t);
        return JsonSerializer.Serialize(new
        {
            title = "External TestFlight testers",
            labels = points.Select(p => Label(p.From)),
            series = new[]
            {
                new { name = "Signed up", values = points.Select(p => p.Last?.SignedUp) },
                new { name = "Installed", values = points.Select(p => p.Last?.Installed) },
            }
        });
    }
}
