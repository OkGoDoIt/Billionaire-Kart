using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations;

public partial class FinishAtTheLine : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        // A race is finished at the end of its last lap, and not only once its results are up (Moment.AtTheLine). The lap was
        // always recorded, so this holds for every race there has been. What only the results tell stays empty without them.
        migrationBuilder.Sql("""
            CREATE OR REPLACE VIEW analytics_races AS
            SELECT s.id, s.visit_id, s.visitor_id, s.seq, s.at,
                   left(s.props->>'track', 64) AS track,
                   left(coalesce(s.props->>'mode', 'race'), 16) AS mode,
                   CASE WHEN s.props->>'online' = 'true' THEN 'yes' ELSE 'no' END AS online,
                   left(s.props->>'cc', 8) AS cc,
                   left(s.props->>'level', 16) AS level,
                   left(s.props->>'players', 4) AS players,
                   CASE WHEN jsonb_typeof(s.props->'racers') = 'array' THEN left(s.props->'racers'->>0, 64) END AS racer,
                   CASE WHEN jsonb_typeof(s.props->'controls') = 'array' THEN left(s.props->'controls'->>0, 16) END AS controls,
                   analytics_num(s.props->'laps') AS laps,
                   CASE WHEN l.props IS NOT NULL THEN 'finished' WHEN e.props->>'outcome' IN ('finished', 'quit', 'restart') THEN e.props->>'outcome' ELSE 'closed' END AS outcome,
                   coalesce(analytics_num(e.props->'rank'), analytics_num(l.props->'rank')) AS place,
                   coalesce(analytics_num(e.props->'time'), analytics_num(l.props->'at')) AS seconds,
                   coalesce(analytics_num(e.props->'progress'), CASE WHEN l.props IS NOT NULL THEN 1 END) AS progress,
                   analytics_num(e.props->'rescues') AS rescues,
                   analytics_num(e.props->'walls') AS walls,
                   analytics_num(e.props->'fps') AS fps,
                   analytics_num(s.props->'race') AS race_no,
                   analytics_num(s.props->'career') AS career,
                   analytics_num(s.props->'humans') AS humans,
                   analytics_num(s.props->'field') AS field,
                   left(s.props->>'room', 8) AS room,
                   analytics_num(e.props->'gap') AS gap,
                   analytics_num(e.props->'slow_frames') AS slow,
                   analytics_num(e.props->'hits_taken') AS hits_taken,
                   analytics_num(e.props->'hits_given') AS hits_given,
                   analytics_num(e.props->'pauses') AS pauses,
                   left(coalesce(e.props->>'quality', s.props#>>'{settings,quality}'), 16) AS quality,
                   coalesce(e.at, l.at) AS ended_at,
                   e.props->'p' AS detail
            FROM analytics_events s
            LEFT JOIN LATERAL (
              SELECT x.props, x.at FROM analytics_events x
              WHERE x.visit_id = s.visit_id AND x.name = 'race_end' AND x.props->'race' = s.props->'race'
              ORDER BY x.seq LIMIT 1) e ON true
            LEFT JOIN LATERAL (
              SELECT x.props, x.at FROM analytics_events x
              WHERE x.visit_id = s.visit_id AND x.name = 'lap' AND x.props->'race' = s.props->'race'
                AND x.props->'lap' = x.props->'laps' AND x.props->>'players' = '1'
              ORDER BY x.seq LIMIT 1) l ON true
            WHERE s.name = 'race_start';
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE OR REPLACE VIEW analytics_races AS
            SELECT s.id, s.visit_id, s.visitor_id, s.seq, s.at,
                   left(s.props->>'track', 64) AS track,
                   left(coalesce(s.props->>'mode', 'race'), 16) AS mode,
                   CASE WHEN s.props->>'online' = 'true' THEN 'yes' ELSE 'no' END AS online,
                   left(s.props->>'cc', 8) AS cc,
                   left(s.props->>'level', 16) AS level,
                   left(s.props->>'players', 4) AS players,
                   CASE WHEN jsonb_typeof(s.props->'racers') = 'array' THEN left(s.props->'racers'->>0, 64) END AS racer,
                   CASE WHEN jsonb_typeof(s.props->'controls') = 'array' THEN left(s.props->'controls'->>0, 16) END AS controls,
                   analytics_num(s.props->'laps') AS laps,
                   CASE WHEN e.props->>'outcome' IN ('finished', 'quit', 'restart') THEN e.props->>'outcome' ELSE 'closed' END AS outcome,
                   analytics_num(e.props->'rank') AS place,
                   analytics_num(e.props->'time') AS seconds,
                   analytics_num(e.props->'progress') AS progress,
                   analytics_num(e.props->'rescues') AS rescues,
                   analytics_num(e.props->'walls') AS walls,
                   analytics_num(e.props->'fps') AS fps,
                   analytics_num(s.props->'race') AS race_no,
                   analytics_num(s.props->'career') AS career,
                   analytics_num(s.props->'humans') AS humans,
                   analytics_num(s.props->'field') AS field,
                   left(s.props->>'room', 8) AS room,
                   analytics_num(e.props->'gap') AS gap,
                   analytics_num(e.props->'slow_frames') AS slow,
                   analytics_num(e.props->'hits_taken') AS hits_taken,
                   analytics_num(e.props->'hits_given') AS hits_given,
                   analytics_num(e.props->'pauses') AS pauses,
                   left(coalesce(e.props->>'quality', s.props#>>'{settings,quality}'), 16) AS quality,
                   e.at AS ended_at,
                   e.props->'p' AS detail
            FROM analytics_events s
            LEFT JOIN LATERAL (
              SELECT x.props, x.at FROM analytics_events x
              WHERE x.visit_id = s.visit_id AND x.name = 'race_end' AND x.props->'race' = s.props->'race'
              ORDER BY x.seq LIMIT 1) e ON true
            WHERE s.name = 'race_start';
            """);
    }
}
