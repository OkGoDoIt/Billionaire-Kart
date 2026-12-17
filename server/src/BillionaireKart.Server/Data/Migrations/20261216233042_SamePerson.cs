using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class SamePerson : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "browser_id",
                table: "analytics_visits",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "person_id",
                table: "analytics_visits",
                type: "uuid",
                nullable: false,
                defaultValue: new Guid("00000000-0000-0000-0000-000000000000"));

            migrationBuilder.CreateTable(
                name: "person_links",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    a = table.Column<Guid>(type: "uuid", nullable: false),
                    b = table.Column<Guid>(type: "uuid", nullable: false),
                    same = table.Column<bool>(type: "boolean", nullable: false),
                    at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_person_links", x => x.id);
                });

            migrationBuilder.CreateIndex(
                name: "ix_analytics_visits_browser_id",
                table: "analytics_visits",
                column: "browser_id");

            migrationBuilder.CreateIndex(
                name: "ix_analytics_visits_person_id_started_at",
                table: "analytics_visits",
                columns: new[] { "person_id", "started_at" });

            // Until SamePerson.cs has looked, every visitor is a person of its own. One view row per person from now on.
            migrationBuilder.Sql("""
                UPDATE analytics_visits SET person_id = visitor_id;

                -- what Testing.cs takes for our own testing, in what is already here
                UPDATE analytics_visits SET automated = true WHERE NOT automated AND (user_agent ~ 'Claude/[0-9]' OR context->>'app_store' = 'dev' OR (context->>'app' IS NULL AND user_agent LIKE '%Electron/%')
                  OR (context->>'app' IS NOT NULL AND (provider ILIKE 'Microsoft Corp%' OR provider ILIKE 'GitHub%')));
                -- Safari's made-up screen: the page was as wide as these are
                UPDATE analytics_visits SET model = 'iPhone 16 Pro, 17, 17 Pro, or 18 Pro' WHERE platform = 'ios' AND model LIKE 'iPhone XS Max%' AND context->'screen' = '[414, 896]' AND context->'view'->0 = '402';
                -- a simulator's first visits, from before its app said what it was, were tests too
                UPDATE analytics_visits v SET automated = true WHERE NOT v.automated AND EXISTS (SELECT 1 FROM analytics_visits w WHERE w.visitor_id = v.visitor_id AND w.automated);

                -- has this person been here before: the browser says so itself, or they came earlier in another one
                CREATE FUNCTION analytics_known(context jsonb, person uuid, visitor uuid, at timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$
                  SELECT analytics_back(context) OR EXISTS (SELECT 1 FROM analytics_visits w WHERE w.person_id = person AND w.visitor_id <> visitor AND w.opened AND NOT w.automated AND w.started_at < at)
                $$;

                DROP VIEW analytics_people;
                CREATE VIEW analytics_people AS
                SELECT f.person_id, f.id AS first_visit, f.started_at AS first_at, f.back AS known_before, f.channel, f.source, f.country, f.device, f.platform, f.landing,
                       a.visits, a.days, a.seconds, a.last_at, a.player_id, f.region, f.city
                FROM (SELECT DISTINCT ON (person_id) person_id, id, started_at, back, channel, source, country, device, platform, landing, region, city FROM analytics_visits WHERE opened AND NOT automated ORDER BY person_id, started_at) f
                JOIN (SELECT person_id, count(*) AS visits, count(DISTINCT (started_at AT TIME ZONE 'UTC')::date) AS days,
                             sum(active_seconds) AS seconds, max(last_seen_at) AS last_at,
                             (array_agg(player_id ORDER BY started_at DESC) FILTER (WHERE player_id IS NOT NULL))[1] AS player_id
                      FROM analytics_visits WHERE opened AND NOT automated GROUP BY 1) a USING (person_id);
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DROP VIEW analytics_people;
                CREATE VIEW analytics_people AS
                SELECT f.visitor_id, f.id AS first_visit, f.started_at AS first_at, f.back AS known_before, f.channel, f.source, f.country, f.device, f.platform, f.landing,
                       a.visits, a.days, a.seconds, a.last_at, a.player_id, f.region, f.city
                FROM (SELECT DISTINCT ON (visitor_id) visitor_id, id, started_at, back, channel, source, country, device, platform, landing, region, city FROM analytics_visits WHERE opened AND NOT automated ORDER BY visitor_id, started_at) f
                JOIN (SELECT visitor_id, count(*) AS visits, count(DISTINCT (started_at AT TIME ZONE 'UTC')::date) AS days,
                             sum(active_seconds) AS seconds, max(last_seen_at) AS last_at,
                             (array_agg(player_id ORDER BY started_at DESC) FILTER (WHERE player_id IS NOT NULL))[1] AS player_id
                      FROM analytics_visits WHERE opened AND NOT automated GROUP BY 1) a USING (visitor_id);
                DROP FUNCTION analytics_known(jsonb, uuid, uuid, timestamptz);
                """);

            migrationBuilder.DropTable(
                name: "person_links");

            migrationBuilder.DropIndex(
                name: "ix_analytics_visits_browser_id",
                table: "analytics_visits");

            migrationBuilder.DropIndex(
                name: "ix_analytics_visits_person_id_started_at",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "browser_id",
                table: "analytics_visits");

            migrationBuilder.DropColumn(
                name: "person_id",
                table: "analytics_visits");
        }
    }
}
