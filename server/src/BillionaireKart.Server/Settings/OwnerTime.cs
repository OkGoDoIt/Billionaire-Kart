namespace BillionaireKart.Server.Settings;

/// <summary>The owner's clock. Every day the admin counts and every date it shows is in one time zone (the setting
/// AdminTimeZone), from midnight to midnight, whatever the server and the database are set to. The settings service sets
/// it. The days are worked out here and handed to the queries as moments, so the clocks changing is dealt with in one place.</summary>
public static class OwnerTime
{
    public const string Default = "America/Los_Angeles";

    public static TimeZoneInfo Zone { get; internal set; } = Find(Default) ?? TimeZoneInfo.Utc;

    /// <summary>The places to choose from, by the names that Postgres knows too.</summary>
    public static readonly IReadOnlyList<string> Places =
        [.. TimeZoneInfo.GetSystemTimeZones().Select(z => z.Id).Append(Default).Where(IsPlace).Distinct().Order(StringComparer.Ordinal)];
    static bool IsPlace(string id) => id.Split('/') is { Length: > 1 } parts
        && parts[0] is "Africa" or "America" or "Antarctica" or "Arctic" or "Asia" or "Atlantic" or "Australia" or "Europe" or "Indian" or "Pacific";

    public static TimeZoneInfo? Find(string id) => IsPlace(id) && TimeZoneInfo.TryFindSystemTimeZoneById(id, out var zone) ? zone : null;

    /// <summary>What the owner's clock and calendar say at this moment.</summary>
    public static DateTime Of(DateTimeOffset t) => TimeZoneInfo.ConvertTime(t, Zone).DateTime;

    /// <summary>When the owner's clock said this. A time the clocks skip in spring is taken as the first one after it, and one they
    /// show twice in autumn as the first of the two.</summary>
    public static DateTimeOffset At(DateTime local)
    {
        local = DateTime.SpecifyKind(local, DateTimeKind.Unspecified);
        while (Zone.IsInvalidTime(local)) local = local.AddMinutes(15);
        var offset = Zone.IsAmbiguousTime(local) ? Zone.GetAmbiguousTimeOffsets(local).Max() : Zone.GetUtcOffset(local);
        return new DateTimeOffset(local, offset).ToUniversalTime();
    }

    /// <summary>When today began, or the day so many days before it.</summary>
    public static DateTimeOffset Midnight(DateTimeOffset now, int daysAgo = 0) => At(Of(now).Date.AddDays(-daysAgo));

    /// <summary>The same time of day, so many days before.</summary>
    public static DateTimeOffset Before(DateTimeOffset t, int days) => At(Of(t).AddDays(-days));

    /// <summary>When this hour began.</summary>
    public static DateTimeOffset Hour(DateTimeOffset t) => (t - TimeSpan.FromTicks(Of(t).Ticks % TimeSpan.TicksPerHour)).ToUniversalTime();

    /// <summary>When each hour, each day, or each several days of a span begin. The first is the span's own beginning, wherever in an
    /// hour or a day that is. A day on which the clocks change has 23 or 25 hours, and is one day.</summary>
    public static DateTimeOffset[] Steps(DateTimeOffset from, DateTimeOffset to, TimeSpan step)
    {
        var starts = new List<DateTimeOffset> { from.ToUniversalTime() };
        var day = Of(from).Date;
        while (true)
        {
            var next = step < TimeSpan.FromDays(1) ? Hour(starts[^1]) + step : At(day = day.AddDays(step.Days));
            if (next >= to) return [.. starts];
            starts.Add(next);
        }
    }
}
