using BillionaireKart.Server.Data;
using BillionaireKart.Server.Pages.Admin;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>What the admin calls somebody: the name it gave them, or the one they type with friends, or their player name, or where they play from.
/// <paramref name="Also"/> is what they go by otherwise, when one of the first two stands in front.</summary>
public readonly record struct Shown(string Name, string? Also, bool Mine, bool Typed = false)
{
    /// <summary>A star marks the names the admin gave, and quotes the ones people typed themselves.</summary>
    public string Text => Mine ? "★ " + Name : Typed ? $"“{Name}”" : Name;
}

/// <summary>A name somebody typed in friends' rooms, and how often.</summary>
public sealed record TypedName(string Name, int Rooms, DateTimeOffset Last);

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
    public static async Task<NameBook> Load(KartDb db)
    {
        var book = new NameBook();
        foreach (var r in await db.Database.SqlQuery<Row>($"""
            SELECT x.id AS "Id", k.name AS "Name" FROM known_people k
            LEFT JOIN LATERAL (SELECT w.person_id AS id FROM analytics_visits w WHERE w.visitor_id = k.visitor_id OR w.player_id = k.player_id
                               ORDER BY (w.visitor_id = k.visitor_id) DESC NULLS LAST, w.started_at DESC LIMIT 1) who ON true
            CROSS JOIN LATERAL (SELECT unnest(array[v.visitor_id, v.player_id]) AS id FROM analytics_visits v WHERE v.person_id = who.id UNION SELECT k.player_id WHERE who.id IS NULL) x
            WHERE x.id IS NOT NULL AND k.name <> '' ORDER BY k.set_at
            """).ToListAsync()) book._mine[r.Id] = r.Name;
        // "dan" and "Dan" are one name, spelled as it was last
        foreach (var who in (await db.Database.SqlQuery<TypedRow>($"""
            WITH who AS (SELECT DISTINCT person_id, player_id FROM analytics_visits WHERE player_id IS NOT NULL UNION SELECT DISTINCT player_id, player_id FROM room_stays WHERE name IS NOT NULL)
            SELECT w.player_id AS "Id", (array_agg(s.name ORDER BY s.joined_at DESC))[1] AS "Name", count(DISTINCT s.room)::int AS "Rooms", max(s.joined_at) AS "Last"
            FROM room_stays s JOIN who t ON t.player_id = s.player_id JOIN who w ON w.person_id = t.person_id WHERE s.name IS NOT NULL AND NOT s.public GROUP BY w.player_id, lower(s.name)
            """).ToListAsync()).GroupBy(t => t.Id))
            book._typed[who.Key] = who.OrderByDescending(t => t.Rooms).ThenByDescending(t => t.Last).Select(t => new TypedName(t.Name, t.Rooms, t.Last)).ToList();
        return book;
    }

    /// <summary>Every name they have typed, the usual one first.</summary>
    public IReadOnlyList<TypedName> Typed(Guid? player) => player is Guid p ? _typed.GetValueOrDefault(p) ?? [] : [];

    public Shown Of(Player? player, Guid? visitor = null, string? city = null, string? country = null)
    {
        var own = Who.Name(player, city, country);
        // two people the admin told apart can both have played as one player: the browser says which of them it is
        var mine = visitor is Guid v ? _mine.GetValueOrDefault(v) : player != null ? _mine.GetValueOrDefault(player.Id) : null;
        if (mine != null) return new(mine, own, true);
        return Typed(player?.Id) is [var usual, ..] ? new(usual.Name, own, false, true) : new(own, null, false);
    }

    /// <summary>Gives a person a name, in place of any they had; an empty one takes it away. Where they live stays.</summary>
    public static async Task Set(KartDb db, Guid visitor, Guid? player, IReadOnlyCollection<Guid> browsers, string? name)
    {
        var clean = Clean(name); await Keep(db, visitor, player, browsers, was => (clean, was.City, was.Country));
    }
    /// <summary>A name as it is kept: one space between words, and no longer than there is room for.</summary>
    public static string Clean(string? name)
    {
        name = string.Join(' ', (name ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return name.Length <= MaxLength ? name : name[..(char.IsHighSurrogate(name[MaxLength - 1]) ? MaxLength - 1 : MaxLength)].TrimEnd();
    }

    /// <summary>Where a person lives, as the admin says; nothing takes it away. Their name stays, and one without a name of the admin's gets none.</summary>
    public static Task SetHome(KartDb db, Guid visitor, Guid? player, IReadOnlyCollection<Guid> browsers, string? city, string? country) => Keep(db, visitor, player, browsers, was => (was.Name, city, country));

    /// <summary>One row for each person, in place of whatever was said of any of their browsers.</summary>
    static async Task Keep(KartDb db, Guid visitor, Guid? player, IReadOnlyCollection<Guid> browsers, Func<(string Name, string? City, string? Country), (string Name, string? City, string? Country)> say)
    {
        var rows = db.KnownPeople.Where(k => k.VisitorId == visitor || (k.VisitorId != null && browsers.Contains(k.VisitorId.Value)) || (player != null && k.PlayerId == player && !db.AnalyticsVisits.Any(v => v.VisitorId == k.VisitorId)));
        var old = await rows.AsNoTracking().OrderBy(k => k.SetAt).ToListAsync(); var home = old.LastOrDefault(k => k.HomeCity != null || k.HomeCountry != null);
        var (name, city, country) = say((old.LastOrDefault(k => k.Name.Length > 0)?.Name ?? "", home?.HomeCity, home?.HomeCountry));
        await rows.ExecuteDeleteAsync();
        if (name.Length == 0 && city == null && country == null) return;
        db.KnownPeople.Add(new KnownPerson { Name = name, VisitorId = visitor, PlayerId = player, HomeCity = city, HomeCountry = country, SetAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
    }

    /// <summary>One browser turned out to be somebody else's. The name was given to the person, so it stays with the rest of them, also when that
    /// browser was the one it was given to. Two who each had a name before they were combined get their own back.</summary>
    public static async Task StayAsync(KartDb db, Guid leaves, List<Guid> rest)
    {
        if (await db.KnownPeople.AnyAsync(k => k.VisitorId != null && rest.Contains(k.VisitorId.Value))) return;
        var stay = rest[0];
        var player = await db.AnalyticsVisits.Where(v => rest.Contains(v.VisitorId) && v.PlayerId != null).OrderByDescending(v => v.StartedAt).Select(v => v.PlayerId).FirstOrDefaultAsync();
        await db.KnownPeople.Where(k => k.VisitorId == leaves).ExecuteUpdateAsync(u => u.SetProperty(k => k.VisitorId, stay).SetProperty(k => k.PlayerId, player));
    }
}
