using BillionaireKart.Server.Data;

namespace BillionaireKart.Server.Analytics;

public sealed partial class Slice
{
    // Offer values actually present in this slice, including website arrivals that never opened the game.
    public Task<List<Cut>> Choices(KartDb db, Dimension filter) => Cuts(db, $"""
        SELECT coalesce({filter.Sql}, '') AS k, count(*) AS n
        FROM {(filter.OfRace ? RaceFrom : "analytics_visits v")} WHERE {(filter.OfRace ? RaceWhere : ArrivalWhere)}
        GROUP BY 1 ORDER BY 2 DESC, 1
        """);

    /// <summary>One row for each observed pair. Both race dimensions must match the same start.
    /// Count people and visits once per cell even if they had several matching races.</summary>
    public Task<List<Cut>> Pivot(KartDb db, Dimension rows, Dimension columns, string measure)
    {
        bool races = rows.OfRace || columns.OfRace || measure is "races" or "finish" or "quit";
        string count = measure switch
        {
            "people" => "count(DISTINCT v.person_id)",
            "visits" when races => "count(DISTINCT v.id)",
            "finish" => "count(*) FILTER (WHERE r.outcome = 'finished')",
            "quit" => "count(*) FILTER (WHERE r.outcome = 'quit')",
            _ => "count(*)",
        };
        return Cuts(db, $"""
            SELECT coalesce({rows.Sql}, '') AS k, coalesce({columns.Sql}, '') AS k2,
                   {count} AS n, count(*) AS a
            FROM {(races ? RaceFrom : "analytics_visits v")} WHERE {(races ? RaceWhere : VisitWhere)}
            GROUP BY 1, 2
            """);
    }
}
