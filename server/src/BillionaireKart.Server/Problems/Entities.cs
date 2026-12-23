using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Problems;

/// <summary>What went wrong, by what the player saw of it. Kept as text in the database.</summary>
public enum ProblemKind
{
    /// <summary>The game was there and then it was not, and the app saw it or it came straight back.</summary>
    Crash,
    /// <summary>A page on the screen was never heard of again: a crash, or a browser forced to quit, or an empty battery. Never mixed with crashes.</summary>
    Vanished,
    /// <summary>The game did not start.</summary>
    Start,
    /// <summary>A race that was asked for was not being driven a minute later.</summary>
    Late,
    Error,
    /// <summary>The device took the drawing surface away.</summary>
    Picture,
    Shader,
    File,
    Freeze,
    /// <summary>The connection broke in a race.</summary>
    Online,
    /// <summary>The server said no.</summary>
    Refused,
    /// <summary>A part of an app around the game failed.</summary>
    App,
    /// <summary>The game did not get onto the TV, or the TV kept going away. The game itself goes on, on the phone.</summary>
    Tv,
}

public enum ProblemStatus { Open, Fixed, Ignored }

/// <summary>One thing that is wrong, however many times it happened: reports with the same signature.</summary>
public sealed class Problem
{
    public long Id { get; set; }
    public string Signature { get; set; } = "";
    public ProblemKind Kind { get; set; }
    public string Title { get; set; } = "";
    /// <summary>Where in the code, or which file, or what the game was doing.</summary>
    public string? Place { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public ProblemStatus Status { get; set; }
    /// <summary>Fixed in every version that went live from this moment on. Seen in one of those, it opens again by itself.</summary>
    public DateTimeOffset? FixedFrom { get; set; }
    public DateTimeOffset? FixedAt { get; set; }
    public DateTimeOffset? ReopenedAt { get; set; }
}

/// <summary>One time it happened. It goes with its visit: deleting a player's data, and the visit's own lifetime, take it along.</summary>
public sealed class ProblemReport
{
    public long Id { get; set; }
    public long ProblemId { get; set; }
    /// <summary>Null for a report that came by itself, from a page that did not start or an app whose page never came up. Such a report names nobody.</summary>
    public Guid? VisitId { get; set; }
    public int? Seq { get; set; }
    /// <summary>The sender's own number for it, where the same thing can arrive by two ways.</summary>
    public string? Uid { get; set; }
    public DateTimeOffset At { get; set; }
    public DateTimeOffset ReceivedAt { get; set; }
    public string? Build { get; set; }
    /// <summary>"certain", "likely", or "possible", for a game that ended.</summary>
    public string? Sure { get; set; }
    public string? Track { get; set; }
    public bool Online { get; set; }
    /// <summary>A race was being built or driven.</summary>
    public bool InRace { get; set; }
    public string? Message { get; set; }
    /// <summary>The stack in the files as they are in the repository, as far as they could be found.</summary>
    public string? Stack { get; set; }
    public string Props { get; set; } = "{}";
    // what it ran on, for a report without a visit
    public string? App { get; set; }
    public string? AppVersion { get; set; }
    public string? Edition { get; set; }
    public string? Device { get; set; }
    public string? Model { get; set; }
    public string? System { get; set; }
    public string? Browser { get; set; }
    public bool Automated { get; set; }
}

/// <summary>A version of the site, and since when it has been live: which of two versions is the later one.</summary>
public sealed class SiteRelease
{
    public string Sha { get; set; } = "";
    public DateTimeOffset SeenAt { get; set; }
}

static class ProblemTables
{
    public static void Configure(ModelBuilder b)
    {
        b.Entity<Problem>(e =>
        {
            e.ToTable("problems");
            e.Property(x => x.Signature).HasMaxLength(64);
            e.Property(x => x.Kind).HasConversion<string>().HasMaxLength(16);
            e.Property(x => x.Status).HasConversion<string>().HasMaxLength(16);
            e.Property(x => x.Title).HasMaxLength(300);
            e.Property(x => x.Place).HasMaxLength(200);
            e.HasIndex(x => x.Signature).IsUnique();
        });
        b.Entity<ProblemReport>(e =>
        {
            e.ToTable("problem_reports");
            e.HasOne<Problem>().WithMany().HasForeignKey(x => x.ProblemId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<AnalyticsVisit>().WithMany().HasForeignKey(x => x.VisitId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.Uid).HasMaxLength(64);
            e.Property(x => x.Build).HasMaxLength(64);
            e.Property(x => x.Sure).HasMaxLength(12);
            e.Property(x => x.Track).HasMaxLength(64);
            e.Property(x => x.App).HasMaxLength(16);
            e.Property(x => x.AppVersion).HasMaxLength(40);
            e.Property(x => x.Edition).HasMaxLength(16);
            e.Property(x => x.Device).HasMaxLength(16);
            e.Property(x => x.Model).HasMaxLength(100);
            e.Property(x => x.System).HasMaxLength(100);
            e.Property(x => x.Browser).HasMaxLength(24);
            e.Property(x => x.Props).HasColumnType("jsonb");
            e.HasIndex(x => new { x.VisitId, x.Seq }).IsUnique();
            e.HasIndex(x => x.Uid).IsUnique();
            e.HasIndex(x => new { x.ProblemId, x.At });
            e.HasIndex(x => x.At);
        });
        b.Entity<SiteRelease>(e => { e.ToTable("site_releases"); e.HasKey(x => x.Sha); e.Property(x => x.Sha).HasMaxLength(64); });
    }
}
