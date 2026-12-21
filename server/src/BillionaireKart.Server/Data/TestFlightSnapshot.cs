namespace BillionaireKart.Server.Data;

/// <summary>One app-wide count from App Store Connect. No tester identifiers or device data.</summary>
public sealed class TestFlightSnapshot
{
    // Apple sets one external limit across all platforms and groups in the app.
    public const int ExternalLimit = 10_000;
    public DateTimeOffset CheckedAt { get; set; }
    public int SignedUp { get; set; }
    public int Installed { get; set; }
    public int Pending { get; set; }
    public int ViaLink { get; set; }
    public int InstalledViaLink { get; set; }
    public bool LinkEnabled { get; set; }
    public int? LinkLimit { get; set; }

    public int Taken => SignedUp + Pending;
    public int Remaining => Math.Max(0, Math.Min(ExternalLimit - Taken, (LinkLimit ?? ExternalLimit) - ViaLink));
    public bool Low => Remaining <= Math.Min(LinkLimit ?? ExternalLimit, ExternalLimit) / 10;
    public bool Stale => CheckedAt < DateTimeOffset.UtcNow.AddHours(-6);
}
