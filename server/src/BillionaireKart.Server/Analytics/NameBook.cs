using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>A name somebody typed in friends' rooms, and how often.</summary>
public sealed record TypedName(string Name, int Rooms);

/// <summary>The admin's own names for people it knows (known_people), and the ones people type in friends' rooms. Both are for the admin's pages only: nothing the
/// game or the website reads has them.</summary>
public sealed class NameBook
{
    public const int MaxLength = 40;
    readonly Dictionary<Guid, string> _mine = [];
    readonly Dictionary<Guid, List<TypedName>> _typed = [];
    sealed class Row { public Guid Id { get; set; } public string Name { get; set; } = ""; }
    sealed class TypedRow { public Guid Id { get; set; } public string Name { get; set; } = ""; public int Rooms { get; set; } public DateTimeOffset Last { get; set; } }

    /// <summary>A name belongs to a person, so it holds for every browser, app, and player of theirs. Two people with names who turn out to be one go by the newer name.
    /// The person is the one behind the browser it was given to, or whoever plays as that player once that browser is long gone.</summary>
    public static async Task<NameBook> Load(KartDb db, CancellationToken ct = default)
    {
        var book = new NameBook();
        foreach (var r in await db.Database.SqlQuery<Row>($"""
            SELECT DISTINCT v.visitor_id AS "Id", k.name AS "Name", k.set_at FROM known_people k
            CROSS JOIN LATERAL (SELECT w.person_id AS id FROM analytics_visits w WHERE w.visitor_id = k.visitor_id OR w.player_id = k.player_id
                                ORDER BY (w.visitor_id = k.visitor_id) DESC NULLS LAST, w.started_at DESC LIMIT 1) who
            JOIN analytics_visits v ON v.person_id = who.id WHERE k.name <> '' ORDER BY k.set_at
            """).ToListAsync(ct)) book._mine[r.Id] = r.Name;
        // "dan" and "Dan" are one name, spelled as it was last
        foreach (var who in (await db.Database.SqlQuery<TypedRow>($"""
            WITH who AS (SELECT DISTINCT person_id, player_id FROM analytics_visits WHERE player_id IS NOT NULL UNION SELECT DISTINCT player_id, player_id FROM room_stays WHERE name IS NOT NULL)
            SELECT w.player_id AS "Id", (array_agg(s.name ORDER BY s.joined_at DESC))[1] AS "Name", count(DISTINCT s.room)::int AS "Rooms", max(s.joined_at) AS "Last"
            FROM room_stays s JOIN who t ON t.player_id = s.player_id JOIN who w ON w.person_id = t.person_id WHERE s.name IS NOT NULL AND NOT s.public GROUP BY w.player_id, lower(s.name)
            """).ToListAsync(ct)).GroupBy(t => t.Id))
            book._typed[who.Key] = who.OrderByDescending(t => t.Rooms).ThenByDescending(t => t.Last).Select(t => new TypedName(t.Name, t.Rooms)).ToList();
        return book;
    }

    /// <summary>The admin's name for whoever plays in this browser or app. Two people the admin told apart can both have played as one player, so a player alone does not say it.</summary>
    public string? Mine(Guid visitor) => _mine.GetValueOrDefault(visitor);
    /// <summary>Every name they have typed, the usual one first.</summary>
    public IReadOnlyList<TypedName> Typed(Guid player) => _typed.GetValueOrDefault(player) ?? [];

    /// <summary>Gives a person a name, in place of any they had; an empty one takes it away. Where they live stays.</summary>
    public static async Task Set(KartDb db, Guid visitor, Guid? player, IReadOnlyCollection<Guid> browsers, string? name)
    {
        var rows = Rows(db, visitor, player, browsers); var home = await rows.AsNoTracking().Where(k => k.HomeCity != null || k.HomeCountry != null).OrderByDescending(k => k.SetAt).FirstOrDefaultAsync();
        await rows.ExecuteDeleteAsync(); await Add(db, visitor, player, Clean(name), home?.HomeCity, home?.HomeCountry);
    }
    /// <summary>A name as it is kept: one space between words, and no longer than there is room for.</summary>
    public static string Clean(string? name)
    {
        name = string.Join(' ', (name ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return name.Length <= MaxLength ? name : name[..(char.IsHighSurrogate(name[MaxLength - 1]) ? MaxLength - 1 : MaxLength)].TrimEnd();
    }

    /// <summary>Where a person lives, as the admin says; nothing takes it away. It has a row of its own: every name stays with whom it was given to, who may turn out to be somebody else.</summary>
    public static async Task SetHome(KartDb db, Guid visitor, Guid? player, IReadOnlyCollection<Guid> browsers, string? city, string? country)
    {
        var rows = Rows(db, visitor, player, browsers); await rows.Where(k => k.Name == "").ExecuteDeleteAsync();
        await rows.ExecuteUpdateAsync(u => u.SetProperty(k => k.HomeCity, (string?)null).SetProperty(k => k.HomeCountry, (string?)null)); await Add(db, visitor, player, "", city, country);
    }

    /// <summary>Whatever was said of any of a person's browsers.</summary>
    static IQueryable<KnownPerson> Rows(KartDb db, Guid visitor, Guid? player, IReadOnlyCollection<Guid> browsers) =>
        db.KnownPeople.Where(k => k.VisitorId == visitor || (k.VisitorId != null && browsers.Contains(k.VisitorId.Value)) || (player != null && k.PlayerId == player && !db.AnalyticsVisits.Any(v => v.VisitorId == k.VisitorId)));
    static async Task Add(KartDb db, Guid visitor, Guid? player, string name, string? city, string? country)
    {
        if (name.Length == 0 && city == null && country == null) return;
        db.KnownPeople.Add(new KnownPerson { Name = name, VisitorId = visitor, PlayerId = player, HomeCity = city, HomeCountry = country, SetAt = DateTimeOffset.UtcNow }); await db.SaveChangesAsync();
    }

    /// <summary>Some browsers turned out to be somebody else's. The name was given to the person, so it stays with the rest of them, also when it was given to one of
    /// those that leave, and so does where they live. Two who each had their own before they were combined get it back.</summary>
    /// <param name="since">Those that leave were taken for the owner since then. The owner is given no name, so theirs goes with them, and so does a home from before.</param>
    public static async Task StayAsync(KartDb db, IReadOnlyList<Guid> leave, IReadOnlyList<Guid> rest, DateTimeOffset? since = null)
    {
        var said = await db.KnownPeople.AsNoTracking().Where(k => k.VisitorId != null && rest.Contains(k.VisitorId.Value)).ToListAsync(); var stay = rest[0];
        bool named = since != null || said.Any(k => k.Name.Length > 0), housed = said.Any(k => k.HomeCity != null || k.HomeCountry != null); var from = since ?? default;
        var player = await db.AnalyticsVisits.Where(v => rest.Contains(v.VisitorId) && v.PlayerId != null).OrderByDescending(v => v.StartedAt).Select(v => v.PlayerId).FirstOrDefaultAsync();
        await db.KnownPeople.Where(k => k.VisitorId != null && leave.Contains(k.VisitorId.Value) && (k.Name != "" ? !named : !housed && k.SetAt >= from)).ExecuteUpdateAsync(u => u.SetProperty(k => k.VisitorId, stay).SetProperty(k => k.PlayerId, player));
    }
}
