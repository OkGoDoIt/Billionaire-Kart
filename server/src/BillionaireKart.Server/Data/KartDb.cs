using System.Text;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Data;

public sealed class Player
{
    public Guid Id { get; set; }
    public int HandleTitle { get; set; }
    public int HandleNumber { get; set; }
    public double Mu { get; set; }
    public double Sigma { get; set; }
    /// <summary>Rated races taken part in.</summary>
    public int Races { get; set; }
    /// <summary>When the admin last put the rating back to where everybody begins. No race from before it says anything of the rating since (Desk/RacingActs.cs).</summary>
    public DateTimeOffset? ResetAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset LastSeenAt { get; set; }
    public DateTimeOffset? BannedAt { get; set; }
    /// <summary>When the installed (Home Screen) game last said it was open with this player's cookie.</summary>
    public DateTimeOffset? AppSeenAt { get; set; }
}

/// <summary>A rated (public) race. Private races are not stored.</summary>
public sealed class Race
{
    public long Id { get; set; }
    public string RoomCode { get; set; } = "";
    public string TrackId { get; set; } = "";
    public int Cc { get; set; }
    public CpuLevel Level { get; set; }
    public DateTimeOffset StartedAt { get; set; }
    public DateTimeOffset EndedAt { get; set; }
    public DateTimeOffset? VoidedAt { get; set; }
    public List<RaceResult> Results { get; set; } = [];
}

public sealed class RaceResult
{
    public long Id { get; set; }
    public long RaceId { get; set; }
    public Race Race { get; set; } = null!;
    public int Slot { get; set; }
    public string Racer { get; set; } = "";
    /// <summary>Null for a CPU kart, and for a person who deleted their data since (then CpuLevel is null too).</summary>
    public Guid? PlayerId { get; set; }
    public CpuLevel? CpuLevel { get; set; }
    public int Rank { get; set; }
    public double? TimeSeconds { get; set; }
    public bool Estimated { get; set; }
    /// <summary>The member had left or was disconnected when the race ended.</summary>
    public bool Absent { get; set; }
    /// <summary>Failed a sanity check and was left out of the rating.</summary>
    public bool Voided { get; set; }
    public double? MuBefore { get; set; }
    public double? SigmaBefore { get; set; }
    public double? MuAfter { get; set; }
    public double? SigmaAfter { get; set; }
    public long? ValuationBefore { get; set; }
    public long? ValuationAfter { get; set; }
}

public enum ShareMode { Race, Gp, Trial, Cup }

/// <summary>A shared result: the card picture people see in a link preview, the words around it, and the challenge a friend races against.</summary>
public sealed class Share
{
    /// <summary>Made by the game before the upload, so the link exists the moment the player taps Share.</summary>
    public string Id { get; set; } = "";
    public Guid PlayerId { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public ShareMode Mode { get; set; }
    public string Racer { get; set; } = "";
    public string? TrackId { get; set; }
    public string? CupId { get; set; }
    public int Cc { get; set; }
    public int? Rank { get; set; }
    public int? FieldSize { get; set; }
    /// <summary>Null when the racer did not finish, and for a cup.</summary>
    public int? TimeMs { get; set; }
    public int? Points { get; set; }
    /// <summary>The preview's title: the challenge, in the sharer's voice.</summary>
    public string Title { get; set; } = "";
    /// <summary>The preview's description: the card's headline.</summary>
    public string Description { get; set; } = "";
    public byte[] Image { get; set; } = [];
}

/// <summary>One opening of the game (a page load), as the game's own analytics describe it (Web/Tally.cs, docs/analytics.md).</summary>
public sealed class AnalyticsVisit
{
    /// <summary>Made by the game, so its events can name the visit before the server has heard of it.</summary>
    public Guid Id { get; set; }
    /// <summary>The browser (or installed game) this came from: a random id it keeps in its own storage.</summary>
    public Guid VisitorId { get; set; }
    /// <summary>The person behind it: every browser and app known to be the same one's has this in common (Analytics/SamePerson.cs). Figures about people count this.</summary>
    public Guid PersonId { get; set; }
    /// <summary>The browser itself, by a cookie the server sets. Unlike the visitor id it outlives Safari clearing a page's storage, and is copied into the game when it is added to the Home Screen. Null in an app.</summary>
    public Guid? BrowserId { get; set; }
    /// <summary>The online player, when the browser carries a player cookie. Not a foreign key: analytics never block on it.</summary>
    public Guid? PlayerId { get; set; }
    public DateTimeOffset StartedAt { get; set; }
    public DateTimeOffset LastSeenAt { get; set; }
    /// <summary>Seconds the game was on screen.</summary>
    public int ActiveSeconds { get; set; }
    /// <summary>Events stored for this visit.</summary>
    public int Events { get; set; }
    /// <summary>A test browser or a crawler; left out of the admin's figures.</summary>
    public bool Automated { get; set; }
    /// <summary>Why, when a rule says so (Analytics/Testing.cs).</summary>
    public string? LeftOut { get; set; }
    /// <summary>The installed (Home Screen) game.</summary>
    public bool Standalone { get; set; }
    public string? Build { get; set; }
    public string? Platform { get; set; }
    public string? Browser { get; set; }
    public string? Device { get; set; }
    public string? Language { get; set; }
    public string? Landing { get; set; }
    public string? Referrer { get; set; }
    public string? ReferrerHost { get; set; }
    public string? UtmSource { get; set; }
    public string? UtmMedium { get; set; }
    public string? UtmCampaign { get; set; }
    public string? UserAgent { get; set; }
    /// <summary>Worked out from the fields above by the database's own functions as each report arrives (Web/Tally.cs):
    /// the country (its address's, or its time zone's where the address says nothing), the site or app that sent it, the kind of arrival, and whether this
    /// browser had played before.</summary>
    public string? Country { get; set; }
    /// <summary>The city the visit's network address is in (Analytics/Cities.cs), and the city's position to a tenth of
    /// a degree. The address itself is looked up and forgotten.</summary>
    public string? Region { get; set; }
    public string? City { get; set; }
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    /// <summary>Whose network that address is on ("Comcast Cable Communications, LLC").</summary>
    public string? Provider { get; set; }
    public string? Source { get; set; }
    public string? Channel { get; set; }
    public bool Back { get; set; }
    /// <summary>What it was played on, in words (Analytics/Devices.cs): the model, the system and its version, and how it
    /// was connected ("wifi", "cellular", "wired", or "cellular?" for a guess from the network).</summary>
    public string? Model { get; set; }
    public string? System { get; set; }
    public string? Connection { get; set; }
    /// <summary>The visit got as far as the game. False for one that only read the website's front page: those are in the
    /// funnels and on a person's own page, and in no figure about playing.</summary>
    public bool Opened { get; set; } = true;
    /// <summary>Everything the game said about the visit, as sent (screen, GPU, settings, progress, and the fields above).</summary>
    public string Context { get; set; } = "{}";
}

/// <summary>One thing that happened in a visit. The name says what; the details are an open JSON object.</summary>
public sealed class AnalyticsEvent
{
    public long Id { get; set; }
    public Guid VisitId { get; set; }
    public Guid VisitorId { get; set; }
    /// <summary>The event's number within its visit, from the game: a batch sent twice is stored once.</summary>
    public int Seq { get; set; }
    public DateTimeOffset At { get; set; }
    public string Name { get; set; } = "";
    public string Props { get; set; } = "{}";
}

/// <summary>One player's time in one online room (Rooms/RoomLog.cs): who was there together, whether they raced or not.</summary>
public sealed class RoomStay
{
    public Guid Id { get; set; }
    /// <summary>The room itself: its four-letter code is used again by later rooms.</summary>
    public Guid Room { get; set; }
    public string Code { get; set; } = "";
    public bool Public { get; set; }
    public Guid PlayerId { get; set; }
    /// <summary>What they called themselves in this friends' room, if they typed a name: the last one, when they changed it. For the admin's pages.</summary>
    public string? Name { get; set; }
    /// <summary>They opened the room, or ended up running it.</summary>
    public bool Host { get; set; }
    public DateTimeOffset JoinedAt { get; set; }
    /// <summary>Null while they are there.</summary>
    public DateTimeOffset? LeftAt { get; set; }
    /// <summary>The room's races they drove in, by number: two stays with a number in common raced each other.</summary>
    public int[] Races { get; set; } = [];
}

/// <summary>A shared result's link was asked for: by an app making a preview of it (so it was pasted there), or by a person.</summary>
public sealed class LinkView
{
    public long Id { get; set; }
    public DateTimeOffset At { get; set; }
    public string ShareId { get; set; } = "";
    /// <summary>Which sending of it: each tap on Share has a code of its own.</summary>
    public string? Code { get; set; }
    /// <summary>The app that made the preview ("WhatsApp"), or null for a person.</summary>
    public string? App { get; set; }
}

/// <summary>A name the admin gave someone they know, for the admin's own pages. Never shown to them or anyone else.</summary>
public sealed class KnownPerson
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    /// <summary>The browser (or app) it was given to, and the player it carried then.</summary>
    public Guid? VisitorId { get; set; }
    public Guid? PlayerId { get; set; }
    /// <summary>Where they live, as the admin says: a person who travels is somewhere else than at home, and no address tells which is which.</summary>
    public string? HomeCity { get; set; }
    public string? HomeCountry { get; set; }
    public DateTimeOffset SetAt { get; set; }
}

/// <summary>A link to the site that the admin made to post somewhere: its tag tells later who came by it.</summary>
public sealed class PostedLink
{
    /// <summary>Room for the site and the note that a name is made of, 40 letters each, and for a number behind them.</summary>
    public const int Longest = 100;
    public long Id { get; set; }
    /// <summary>"Reddit, r/WebGames", for the admin's pages.</summary>
    public string Name { get; set; } = "";
    /// <summary>utm_campaign: each link has one of its own.</summary>
    public string Tag { get; set; } = "";
    /// <summary>utm_source: "reddit".</summary>
    public string Source { get; set; } = "";
    /// <summary>The page it opens: "/", "/play", or "/t/davos/".</summary>
    public string Path { get; set; } = "/";
    public DateTimeOffset MadeAt { get; set; }
    public string Url(string site) => $"{site}{Path}?utm_source={Uri.EscapeDataString(Source)}&utm_campaign={Uri.EscapeDataString(Tag)}";
}

/// <summary>A picture of the admin's Explore that the owner kept: a name, and the address that makes it.</summary>
public sealed class KeptPicture
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    public string Address { get; set; } = "";
    public DateTimeOffset At { get; set; }
}

/// <summary>The admin's own word on whether two visitors are one person. It outranks whatever the statistics say.</summary>
public sealed class PersonLink
{
    public long Id { get; set; }
    public Guid A { get; set; }
    public Guid B { get; set; }
    /// <summary>One person; false for two.</summary>
    public bool Same { get; set; }
    public DateTimeOffset At { get; set; }
}

/// <summary>Whether these two are one person, the owner does not know. To do does not ask it again, and it stays open on their pages.</summary>
public sealed class UnsurePair
{
    public long Id { get; set; }
    public Guid A { get; set; }
    public Guid B { get; set; }
    public DateTimeOffset At { get; set; }
}

public sealed class SettingRow
{
    public string Key { get; set; } = "";
    public string Value { get; set; } = "";
    public DateTimeOffset UpdatedAt { get; set; }
}

public sealed class KartDb(DbContextOptions<KartDb> options) : DbContext(options)
{
    public DbSet<Player> Players => Set<Player>();
    public DbSet<Race> Races => Set<Race>();
    public DbSet<RaceResult> RaceResults => Set<RaceResult>();
    public DbSet<SettingRow> Settings => Set<SettingRow>();
    public DbSet<Share> Shares => Set<Share>();
    public DbSet<TestFlightSnapshot> TestFlightSnapshots => Set<TestFlightSnapshot>();
    public DbSet<AnalyticsVisit> AnalyticsVisits => Set<AnalyticsVisit>();
    public DbSet<AnalyticsEvent> AnalyticsEvents => Set<AnalyticsEvent>();
    public DbSet<RoomStay> RoomStays => Set<RoomStay>();
    public DbSet<LinkView> LinkViews => Set<LinkView>();
    public DbSet<KnownPerson> KnownPeople => Set<KnownPerson>();
    public DbSet<Problems.Problem> Problems => Set<Problems.Problem>();
    public DbSet<Problems.ProblemReport> ProblemReports => Set<Problems.ProblemReport>();
    public DbSet<Problems.SiteRelease> SiteReleases => Set<Problems.SiteRelease>();
    public DbSet<PersonLink> PersonLinks => Set<PersonLink>();
    public DbSet<UnsurePair> UnsurePairs => Set<UnsurePair>();
    public DbSet<PostedLink> PostedLinks => Set<PostedLink>();
    public DbSet<KeptPicture> KeptPictures => Set<KeptPicture>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Player>(e =>
        {
            e.ToTable("players");
            e.HasIndex(p => p.HandleNumber);
            e.HasIndex(p => new { p.HandleTitle, p.HandleNumber }).IsUnique();
        });
        b.Entity<Race>(e =>
        {
            e.ToTable("races");
            e.Property(r => r.Level).HasConversion<string>();
            e.HasIndex(r => r.EndedAt);
        });
        b.Entity<RaceResult>(e =>
        {
            e.ToTable("race_results");
            e.Property(r => r.CpuLevel).HasConversion<string>();
            e.HasOne(r => r.Race).WithMany(r => r.Results).HasForeignKey(r => r.RaceId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<Player>().WithMany().HasForeignKey(r => r.PlayerId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(r => new { r.PlayerId, r.RaceId });
        });
        b.Entity<Share>(e =>
        {
            e.ToTable("shares");
            e.Property(x => x.Id).HasMaxLength(16);
            e.Property(x => x.Mode).HasConversion<string>();
            e.Property(x => x.Racer).HasMaxLength(64);
            e.Property(x => x.TrackId).HasMaxLength(64);
            e.Property(x => x.CupId).HasMaxLength(64);
            e.Property(x => x.Title).HasMaxLength(140);
            e.Property(x => x.Description).HasMaxLength(240);
            e.HasOne<Player>().WithMany().HasForeignKey(x => x.PlayerId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => x.CreatedAt);
            e.HasIndex(x => new { x.PlayerId, x.CreatedAt });
        });
        b.Entity<TestFlightSnapshot>(e =>
        {
            e.ToTable("testflight_snapshots");
            e.HasKey(s => s.CheckedAt);
        });
        b.Entity<AnalyticsVisit>(e =>
        {
            e.ToTable("analytics_visits");
            e.Property(x => x.Build).HasMaxLength(64);
            e.Property(x => x.Platform).HasMaxLength(16);
            e.Property(x => x.Browser).HasMaxLength(24);
            e.Property(x => x.Device).HasMaxLength(16);
            e.Property(x => x.Language).HasMaxLength(16);
            e.Property(x => x.Landing).HasMaxLength(16);
            e.Property(x => x.Referrer).HasMaxLength(300);
            e.Property(x => x.ReferrerHost).HasMaxLength(120);
            e.Property(x => x.UtmSource).HasMaxLength(80);
            e.Property(x => x.UtmMedium).HasMaxLength(80);
            e.Property(x => x.UtmCampaign).HasMaxLength(80);
            e.Property(x => x.UserAgent).HasMaxLength(300);
            e.Property(x => x.Country).HasMaxLength(2);
            e.Property(x => x.Region).HasMaxLength(80);
            e.Property(x => x.City).HasMaxLength(80);
            e.Property(x => x.Source).HasMaxLength(80);
            e.Property(x => x.Channel).HasMaxLength(16);
            e.Property(x => x.Provider).HasMaxLength(80);
            e.Property(x => x.LeftOut).HasMaxLength(16);
            e.Property(x => x.Model).HasMaxLength(100);
            e.Property(x => x.System).HasMaxLength(100);
            e.Property(x => x.Connection).HasMaxLength(12);
            e.Property(x => x.Opened).HasDefaultValue(true).HasSentinel(true);
            e.HasIndex(x => x.PlayerId);
            e.Property(x => x.Context).HasColumnType("jsonb");
            e.HasIndex(x => x.StartedAt);
            e.HasIndex(x => x.LastSeenAt);
            e.HasIndex(x => new { x.VisitorId, x.StartedAt });
            e.HasIndex(x => new { x.PersonId, x.StartedAt });
            e.HasIndex(x => x.BrowserId);
        });
        b.Entity<PersonLink>(e => e.ToTable("person_links"));
        b.Entity<UnsurePair>(e => e.ToTable("unsure_pairs"));
        b.Entity<AnalyticsEvent>(e =>
        {
            e.ToTable("analytics_events");
            e.Property(x => x.Name).HasMaxLength(48);
            e.Property(x => x.Props).HasColumnType("jsonb");
            e.HasOne<AnalyticsVisit>().WithMany().HasForeignKey(x => x.VisitId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.VisitId, x.Seq }).IsUnique();
            e.HasIndex(x => new { x.Name, x.At });
            e.HasIndex(x => new { x.VisitorId, x.At });
            e.HasIndex(x => x.At);
        });
        b.Entity<RoomStay>(e =>
        {
            e.ToTable("room_stays");
            e.Property(x => x.Code).HasMaxLength(8);
            e.HasIndex(x => x.Room);
            e.HasIndex(x => x.PlayerId);
            e.HasIndex(x => x.JoinedAt);
        });
        b.Entity<LinkView>(e =>
        {
            e.ToTable("link_views");
            e.Property(x => x.ShareId).HasMaxLength(16);
            e.Property(x => x.Code).HasMaxLength(16);
            e.Property(x => x.App).HasMaxLength(40);
            e.HasIndex(x => x.ShareId);
            e.HasIndex(x => x.At);
        });
        b.Entity<KnownPerson>(e =>
        {
            e.ToTable("known_people");
            e.Property(x => x.Name).HasMaxLength(60);
            e.Property(x => x.HomeCity).HasMaxLength(80);
            e.Property(x => x.HomeCountry).HasMaxLength(2);
        });
        b.Entity<PostedLink>(e =>
        {
            e.ToTable("posted_links");
            e.Property(x => x.Name).HasMaxLength(PostedLink.Longest);
            e.Property(x => x.Tag).HasMaxLength(80);
            e.Property(x => x.Source).HasMaxLength(80);
            e.Property(x => x.Path).HasMaxLength(120);
            e.HasIndex(x => x.Tag).IsUnique();
        });
        b.Entity<KeptPicture>(e =>
        {
            e.ToTable("kept_pictures");
            e.Property(x => x.Name).HasMaxLength(160);
            e.Property(x => x.Address).HasMaxLength(1500);
        });
        b.Entity<SettingRow>(e =>
        {
            e.ToTable("settings");
            e.HasKey(s => s.Key);
        });

        global::BillionaireKart.Server.Problems.ProblemTables.Configure(b);

        // snake_case names throughout, without another package.
        foreach (var entity in b.Model.GetEntityTypes())
        {
            foreach (var p in entity.GetProperties()) p.SetColumnName(Snake(p.Name));
            foreach (var k in entity.GetKeys()) k.SetName(Snake(k.GetName() ?? ""));
            foreach (var fk in entity.GetForeignKeys()) fk.SetConstraintName(Snake(fk.GetConstraintName() ?? ""));
            foreach (var ix in entity.GetIndexes()) ix.SetDatabaseName(Snake(ix.GetDatabaseName() ?? ""));
        }
    }

    static string Snake(string name)
    {
        var sb = new StringBuilder(name.Length + 8);
        for (int i = 0; i < name.Length; i++)
        {
            char c = name[i];
            if (char.IsUpper(c))
            {
                if (i > 0 && name[i - 1] != '_' && !char.IsUpper(name[i - 1])) sb.Append('_');
                sb.Append(char.ToLowerInvariant(c));
            }
            else sb.Append(c);
        }
        return sb.ToString();
    }
}
