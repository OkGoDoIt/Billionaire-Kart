using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class Journeys : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "connection",
                table: "analytics_visits",
                type: "character varying(12)",
                maxLength: 12,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "model",
                table: "analytics_visits",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "opened",
                table: "analytics_visits",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<string>(
                name: "provider",
                table: "analytics_visits",
                type: "character varying(80)",
                maxLength: 80,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "system",
                table: "analytics_visits",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_analytics_visits_player_id",
                table: "analytics_visits",
                column: "player_id");

            migrationBuilder.CreateIndex(
                name: "ix_analytics_events_visitor_id_at",
                table: "analytics_events",
                columns: new[] { "visitor_id", "at" });

            // "people" are those who opened the game: a visit that only read the website's front page is not a first play
            migrationBuilder.Sql("""
                CREATE OR REPLACE VIEW analytics_people AS
                SELECT f.visitor_id, f.first_visit, f.first_at, f.back AS known_before, f.channel, f.source, f.country, f.device, f.platform, f.landing,
                       a.visits, a.days, a.seconds, a.last_at, a.player_id, f.region, f.city
                FROM (SELECT DISTINCT ON (visitor_id) visitor_id, id AS first_visit, started_at AS first_at, back, channel, source, country, device, platform, landing, region, city
                      FROM analytics_visits WHERE opened AND NOT automated ORDER BY visitor_id, started_at) f
                JOIN (SELECT visitor_id, count(*) AS visits, count(DISTINCT (started_at AT TIME ZONE 'UTC')::date) AS days,
                             sum(active_seconds) AS seconds, max(last_seen_at) AS last_at,
                             (array_agg(player_id ORDER BY started_at DESC) FILTER (WHERE player_id IS NOT NULL))[1] AS player_id
                      FROM analytics_visits WHERE opened AND NOT automated GROUP BY 1) a USING (visitor_id);
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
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

            migrationBuilder.DropIndex(
                name: "ix_analytics_visits_player_id",
                table: "analytics_visits");

            migrationBuilder.DropIndex(
                name: "ix_analytics_events_visitor_id_at",
                table: "analytics_events");

            migrationBuilder.DropColumn(
                name: "connection",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "model",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "opened",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "provider",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "system",
                table: "analytics_visits");
        }
    }
}
