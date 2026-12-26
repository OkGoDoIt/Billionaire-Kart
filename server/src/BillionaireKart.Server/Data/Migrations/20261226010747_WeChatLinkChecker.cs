using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations;

/// <summary>Testing.Why's rule for Tencent's look at links shared in WeChat, for the visits already stored (#716).</summary>
public partial class WeChatLinkChecker : Migration
{
    // Whoever the admin said to count stays. All rows are kept, so anybody can be counted again.
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        UPDATE analytics_visits SET automated = true, left_out = 'crawler'
        WHERE NOT automated AND context->>'app' IS NULL AND provider ILIKE 'Shenzhen Tencent%' AND user_agent ~ '\y(iPhone )?OS [3-9]_\d+(_\d+)* like Mac OS X'
          AND visitor_id NOT IN (SELECT a FROM person_links WHERE b = '7e571e57-0000-4000-8000-000000000000' AND NOT same);
        """);

    // The marks stay: they may have been edited by hand since.
    protected override void Down(MigrationBuilder migrationBuilder) { }
}
