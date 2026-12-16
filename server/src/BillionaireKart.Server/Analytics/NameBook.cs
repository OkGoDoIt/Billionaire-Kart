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

    /// <summary>A name belongs to a person, so it holds for every browser, app, and player of theirs. Two people with names who turn out to be one go by the newer name.</summary>
    public static async Task<NameBook> Load(KartDb db)
    {
        var book = new NameBook();
        foreach (var r in await db.Database.SqlQuery<Row>($"""
            SELECT x.id AS "Id", k.name AS "Name" FROM known_people k CROSS JOIN LATERAL (
              SELECT unnest(array[v.visitor_id, v.player_id]) AS id FROM analytics_visits v WHERE v.person_id IN (SELECT w.person_id FROM analytics_visits w WHERE w.visitor_id = k.visitor_id)
              UNION SELECT k.player_id WHERE NOT EXISTS (SELECT 1 FROM analytics_visits w WHERE w.visitor_id = k.visitor_id)) x
            WHERE x.id IS NOT NULL ORDER BY k.set_at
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
        var mine = player != null ? _mine.GetValueOrDefault(player.Id) : null;
        mine ??= visitor is Guid v ? _mine.GetValueOrDefault(v) : null;
        if (mine != null) return new(mine, own, true);
        return Typed(player?.Id) is [var usual, ..] ? new(usual.Name, own, false, true) : new(own, null, false);
    }

    /// <summary>Gives a person a name, in place of any they had; an empty one takes it away.</summary>
    public static async Task Set(KartDb db, Guid visitor, Guid? player, IReadOnlyCollection<Guid> browsers, string? name)
    {
        name = string.Join(' ', (name ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (name.Length > MaxLength) name = name[..MaxLength].TrimEnd();
        await db.KnownPeople.Where(k => k.VisitorId == visitor || (k.VisitorId != null && browsers.Contains(k.VisitorId.Value)) || (player != null && k.PlayerId == player)).ExecuteDeleteAsync();
        if (name.Length == 0) return;
        db.KnownPeople.Add(new KnownPerson { Name = name, VisitorId = visitor, PlayerId = player, SetAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
    }
}
