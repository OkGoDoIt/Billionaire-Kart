using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations;

public partial class RealPlayers : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(name: "left_out", table: "analytics_visits", type: "character varying(16)", maxLength: 16, nullable: true);

        // What Testing.Why knows, for the visits already stored, and one is enough for all of its browser's or app's. Whoever the
        // admin said to count stays. All rows are kept, so anybody can be counted again. (No visit told of its screen's HDR before
        // 16 December 2026, and no iPhone has 8 cores yet: for those the cores alone are enough.)
        migrationBuilder.Sql("""
            UPDATE analytics_visits SET left_out = CASE
              WHEN context->>'webdriver' = 'true' OR user_agent ~* 'headless|playwright|puppeteer|lighthouse' THEN 'driven'
              WHEN context->'hw'->>'emulator' = 'true' THEN 'simulator'
              WHEN context->>'app_store' = 'dev' THEN 'dev'
              WHEN user_agent ~* '\yClaude/\d' THEN 'claude'
              WHEN coalesce(user_agent, '') = '' OR user_agent ~* '(?<!cu)bot|\ycompatible;|crawl|spider|preview|facebookexternalhit' THEN 'crawler'
              WHEN provider = 'Internet Archive' AND context->>'tz' = 'Etc/Unknown' AND context->>'gpu' ILIKE '%SwiftShader%' THEN 'crawler'
              WHEN context->>'app' IS NULL AND user_agent LIKE '%Electron/%' THEN 'dev'
              WHEN context->>'app' IN ('ios', 'ipados') AND provider ILIKE 'Apple Inc%' AND context->'hw'->>'network' = 'wired'
                AND context->'hw'->>'installer' IS DISTINCT FROM 'testflight' THEN 'review'
              WHEN user_agent LIKE '%Linux%' AND provider ILIKE 'Leaseweb%' AND context->>'gpu' ~ '\yNVIDIA L40S-\d+Q\y'
                AND abs(analytics_num(context->'screen'->0) - analytics_num(context->'view'->0)) <= 1
                AND abs(analytics_num(context->'screen'->1) - analytics_num(context->'view'->1)) <= 1 THEN 'rented'
              WHEN context->>'app' IS NULL AND user_agent LIKE '%iPhone%' AND user_agent NOT LIKE '%Brave%' AND NOT context ? 'mem'
                AND analytics_num(context->'cores') >= 8 AND context->'prefs'->>'hdr' IS DISTINCT FROM 'true' THEN 'simulator'
              WHEN context->>'app' IS NULL AND provider ILIKE 'Facebook%' AND (user_agent LIKE '%iPhone%' AND context ? 'mem'
                OR user_agent LIKE '%Windows NT%' AND context->'ua'->>'platform' = 'Linux') THEN 'crawler'
              WHEN context->>'app' IS NOT NULL AND (provider ILIKE 'Microsoft Corp%' OR provider ILIKE 'GitHub%') THEN 'github' END;

            UPDATE analytics_visits v SET automated = true, left_out = coalesce(v.left_out, w.why)
            FROM (SELECT visitor_id, max(left_out) AS why FROM analytics_visits WHERE left_out IS NOT NULL GROUP BY 1) w
            WHERE w.visitor_id = v.visitor_id AND (NOT v.automated OR v.left_out IS NULL)
              AND v.visitor_id NOT IN (SELECT a FROM person_links WHERE b = '7e571e57-0000-4000-8000-000000000000' AND NOT same);
            UPDATE analytics_visits SET left_out = NULL WHERE NOT automated AND left_out IS NOT NULL;

            UPDATE analytics_visits v SET back = analytics_known(v.context, v.person_id, v.visitor_id, v.started_at)
            WHERE NOT v.automated AND v.back <> analytics_known(v.context, v.person_id, v.visitor_id, v.started_at);
            """);
    }

    // The marks stay: they may have been edited by hand since.
    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.DropColumn(name: "left_out", table: "analytics_visits");
}
