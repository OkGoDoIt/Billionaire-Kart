using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class VisitorCities : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "city",
                table: "analytics_visits",
                type: "character varying(80)",
                maxLength: 80,
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "latitude",
                table: "analytics_visits",
                type: "double precision",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "longitude",
                table: "analytics_visits",
                type: "double precision",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "region",
                table: "analytics_visits",
                type: "character varying(80)",
                maxLength: 80,
                nullable: true);

            // each person's region and city, as of their first visit
            migrationBuilder.Sql("""
                CREATE OR REPLACE VIEW analytics_people AS
                SELECT f.visitor_id, f.first_visit, f.first_at, f.back AS known_before, f.channel, f.source, f.country, f.device, f.platform, f.landing,
                       a.visits, a.days, a.seconds, a.last_at, a.player_id, f.region, f.city
                FROM (SELECT DISTINCT ON (visitor_id) visitor_id, id AS first_visit, started_at AS first_at, back, channel, source, country, device, platform, landing, region, city
                      FROM analytics_visits WHERE NOT automated ORDER BY visitor_id, started_at) f
                JOIN (SELECT visitor_id, count(*) AS visits, count(DISTINCT (started_at AT TIME ZONE 'UTC')::date) AS days,
                             sum(active_seconds) AS seconds, max(last_seen_at) AS last_at,
                             (array_agg(player_id ORDER BY started_at DESC) FILTER (WHERE player_id IS NOT NULL))[1] AS player_id
                      FROM analytics_visits WHERE NOT automated GROUP BY 1) a USING (visitor_id);
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP VIEW analytics_people;");
            migrationBuilder.Sql("""
                CREATE VIEW analytics_people AS
                SELECT f.visitor_id, f.first_visit, f.first_at, f.back AS known_before, f.channel, f.source, f.country, f.device, f.platform, f.landing,
                       a.visits, a.days, a.seconds, a.last_at, a.player_id
                FROM (SELECT DISTINCT ON (visitor_id) visitor_id, id AS first_visit, started_at AS first_at, back, channel, source, country, device, platform, landing
                      FROM analytics_visits WHERE NOT automated ORDER BY visitor_id, started_at) f
                JOIN (SELECT visitor_id, count(*) AS visits, count(DISTINCT (started_at AT TIME ZONE 'UTC')::date) AS days,
                             sum(active_seconds) AS seconds, max(last_seen_at) AS last_at,
                             (array_agg(player_id ORDER BY started_at DESC) FILTER (WHERE player_id IS NOT NULL))[1] AS player_id
                      FROM analytics_visits WHERE NOT automated GROUP BY 1) a USING (visitor_id);
                """);

            migrationBuilder.DropColumn(
                name: "city",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "latitude",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "longitude",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "region",
                table: "analytics_visits");
        }
    }
}
