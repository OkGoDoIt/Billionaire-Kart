using BillionaireKart.Server.Data;
using BillionaireKart.Server.Pages.Admin;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Analytics;

/// <summary>What the admin calls somebody: the name it gave them, or their player name, or where they play from.
/// <paramref name="Also"/> is what they go by otherwise, when the admin's own name stands in front.</summary>
public readonly record struct Shown(string Name, string? Also, bool Mine)
{
    /// <summary>A star marks the ones the admin named.</summary>
    public string Text => Mine ? "★ " + Name : Name;
}

/// <summary>The admin's own names for people it knows (known_people). They are for the admin's pages only: nothing the
/// game or the website reads has them.</summary>
public sealed class NameBook
{
    public const int MaxLength = 40;
    readonly Dictionary<Guid, string> _mine = [];
    sealed class Row { public Guid Id { get; set; } public string Name { get; set; } = ""; }

    /// <summary>A name belongs to a person, so it holds for the browser it was given to, the player that browser carries, and every other browser of that player.</summary>
    public static async Task<NameBook> Load(KartDb db)
    {
        var book = new NameBook();
        foreach (var r in await db.Database.SqlQuery<Row>($"""
            SELECT x.id AS "Id", k.name AS "Name" FROM known_people k CROSS JOIN LATERAL (
              SELECT k.visitor_id AS id UNION SELECT k.player_id
              UNION SELECT v.player_id FROM analytics_visits v WHERE v.visitor_id = k.visitor_id
              UNION SELECT v.visitor_id FROM analytics_visits v WHERE v.player_id = k.player_id) x
            WHERE x.id IS NOT NULL ORDER BY k.set_at
            """).ToListAsync()) book._mine[r.Id] = r.Name;
        return book;
    }

    public Shown Of(Player? player, Guid? visitor = null, string? city = null, string? country = null)
    {
        var own = Who.Name(player, city, country);
        var mine = player != null ? _mine.GetValueOrDefault(player.Id) : null;
        mine ??= visitor is Guid v ? _mine.GetValueOrDefault(v) : null;
        return mine != null ? new(mine, own, true) : new(own, null, false);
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
