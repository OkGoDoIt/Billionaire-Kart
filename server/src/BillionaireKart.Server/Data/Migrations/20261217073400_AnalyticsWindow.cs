using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations;

public partial class AnalyticsWindow : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        // Apply the same archive renderer signature as Testing.Is to stored visits.
        // Keep all rows so an admin can put a visitor back if needed.
        migrationBuilder.Sql("""
            UPDATE analytics_visits SET automated = true WHERE NOT automated AND visitor_id IN (
                SELECT visitor_id FROM analytics_visits WHERE provider = 'Internet Archive'
                AND context->>'tz' = 'Etc/Unknown' AND context->>'gpu' ILIKE '%SwiftShader%');

            CREATE OR REPLACE FUNCTION analytics_known(context jsonb, person uuid, visitor uuid, at timestamptz)
            RETURNS boolean LANGUAGE sql STABLE AS $$
              SELECT analytics_back(context) OR EXISTS (
                SELECT 1 FROM analytics_visits w WHERE w.person_id = person
                  AND w.opened AND NOT w.automated AND w.started_at < at)
            $$;

            UPDATE analytics_visits v SET back = analytics_known(v.context, v.person_id, v.visitor_id, v.started_at)
            WHERE NOT v.automated AND v.back <> analytics_known(v.context, v.person_id, v.visitor_id, v.started_at);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Leave the reversible testing flags alone, as they may since have been edited by hand.
        migrationBuilder.Sql("""
            CREATE OR REPLACE FUNCTION analytics_known(context jsonb, person uuid, visitor uuid, at timestamptz)
            RETURNS boolean LANGUAGE sql STABLE AS $$
              SELECT analytics_back(context) OR EXISTS (
                SELECT 1 FROM analytics_visits w WHERE w.person_id = person AND w.visitor_id <> visitor
                  AND w.opened AND NOT w.automated AND w.started_at < at)
            $$;
            UPDATE analytics_visits v SET back = analytics_known(v.context, v.person_id, v.visitor_id, v.started_at)
            WHERE NOT v.automated AND v.back <> analytics_known(v.context, v.person_id, v.visitor_id, v.started_at);
            """);
    }
}
