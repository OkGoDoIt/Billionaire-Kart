namespace BillionaireKart.Server.Settings;

/// <summary>The owner's clock. Every day the admin counts and every date it shows is in one time zone (the setting
/// AdminTimeZone), from midnight to midnight, whatever the server and the database are set to. The settings service sets it.</summary>
public static class OwnerTime
{
    public const string Default = "America/Los_Angeles";

    public static TimeZoneInfo Zone { get; internal set; } = Find(Default) ?? TimeZoneInfo.Utc;

    /// <summary>The places to choose from.</summary>
    public static readonly IReadOnlyList<string> Places =
        [.. TimeZoneInfo.GetSystemTimeZones().Select(z => z.Id).Append(Default).Where(IsPlace).Distinct().Order(StringComparer.Ordinal)];
    static bool IsPlace(string id) => id.Split('/') is { Length: > 1 } parts
        && parts[0] is "Africa" or "America" or "Antarctica" or "Arctic" or "Asia" or "Atlantic" or "Australia" or "Europe" or "Indian" or "Pacific";

    public static TimeZoneInfo? Find(string id) => IsPlace(id) && TimeZoneInfo.TryFindSystemTimeZoneById(id, out var zone) ? zone : null;

    /// <summary>What the owner's clock and calendar say at this moment.</summary>
    public static DateTime Of(DateTimeOffset t) => TimeZoneInfo.ConvertTime(t, Zone).DateTime;
}
