using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations;

public partial class RealPlayers : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        // What Testing.Is now knows of machines, for the visits already stored: one is enough for all of its browser's
        // or app's. Whoever the admin said to count stays. All rows are kept, so anybody can be counted again.
        migrationBuilder.Sql("""
            UPDATE analytics_visits SET automated = true WHERE NOT automated
              AND visitor_id NOT IN (SELECT a FROM person_links WHERE b = '7e571e57-0000-4000-8000-000000000000' AND NOT same)
              AND visitor_id IN (
                SELECT visitor_id FROM analytics_visits WHERE
                  user_agent ILIKE '%compatible;%'
                  OR (context->>'app' IN ('ios', 'ipados') AND provider ILIKE 'Apple Inc%' AND context->'hw'->>'network' = 'wired'
                      AND context->'hw'->>'installer' IS DISTINCT FROM 'testflight')
                  OR (user_agent LIKE '%Linux%' AND provider ILIKE 'Leaseweb%' AND context->>'gpu' ~ '\yNVIDIA L40S-\d+Q\y'
                      AND abs(analytics_num(context->'screen'->0) - analytics_num(context->'view'->0)) <= 1
                      AND abs(analytics_num(context->'screen'->1) - analytics_num(context->'view'->1)) <= 1)
                  OR (context->>'app' IS NULL AND user_agent LIKE '%iPhone%' AND (analytics_num(context->'cores') >= 8 OR context ? 'mem'))
                  OR (context->>'app' IS NULL AND user_agent LIKE '%Macintosh%' AND user_agent LIKE '% Chrome/%' AND context->>'platform' = 'ios')
                  OR (context->>'app' IS NULL AND provider ILIKE 'Facebook%' AND user_agent LIKE '%Windows NT%' AND context->'ua'->>'platform' = 'Linux'));

            UPDATE analytics_visits v SET back = analytics_known(v.context, v.person_id, v.visitor_id, v.started_at)
            WHERE NOT v.automated AND v.back <> analytics_known(v.context, v.person_id, v.visitor_id, v.started_at);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Leave the marks alone: they may have been edited by hand since.
    }
}
