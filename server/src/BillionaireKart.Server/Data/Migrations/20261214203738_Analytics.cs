using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class Analytics : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "analytics_visits",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "uuid", nullable: false),
                    visitor_id = table.Column<Guid>(type: "uuid", nullable: false),
                    player_id = table.Column<Guid>(type: "uuid", nullable: true),
                    started_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    last_seen_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    active_seconds = table.Column<int>(type: "integer", nullable: false),
                    events = table.Column<int>(type: "integer", nullable: false),
                    automated = table.Column<bool>(type: "boolean", nullable: false),
                    standalone = table.Column<bool>(type: "boolean", nullable: false),
                    build = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    platform = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    browser = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: true),
                    device = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    language = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    landing = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    referrer = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    referrer_host = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: true),
                    utm_source = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    utm_medium = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    utm_campaign = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    user_agent = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                    context = table.Column<string>(type: "jsonb", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_analytics_visits", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "analytics_events",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    visit_id = table.Column<Guid>(type: "uuid", nullable: false),
                    visitor_id = table.Column<Guid>(type: "uuid", nullable: false),
                    seq = table.Column<int>(type: "integer", nullable: false),
                    at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    name = table.Column<string>(type: "character varying(48)", maxLength: 48, nullable: false),
                    props = table.Column<string>(type: "jsonb", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_analytics_events", x => x.id);
                    table.ForeignKey(
                        name: "fk_analytics_events_analytics_visits_visit_id",
                        column: x => x.visit_id,
                        principalTable: "analytics_visits",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_analytics_events_at",
                table: "analytics_events",
                column: "at");

            migrationBuilder.CreateIndex(
                name: "ix_analytics_events_name_at",
                table: "analytics_events",
                columns: new[] { "name", "at" });

            migrationBuilder.CreateIndex(
                name: "ix_analytics_events_visit_id_seq",
                table: "analytics_events",
                columns: new[] { "visit_id", "seq" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_analytics_visits_last_seen_at",
                table: "analytics_visits",
                column: "last_seen_at");

            migrationBuilder.CreateIndex(
                name: "ix_analytics_visits_started_at",
                table: "analytics_visits",
                column: "started_at");

            migrationBuilder.CreateIndex(
                name: "ix_analytics_visits_visitor_id_started_at",
                table: "analytics_visits",
                columns: new[] { "visitor_id", "started_at" });

            // An event's details are whatever the game sent. This reads one of them as a number, and is NULL for
            // anything else (text, a missing field, a number too large to be a measurement), so a report over the
            // events never fails on one odd row.
            migrationBuilder.Sql("""
                CREATE FUNCTION analytics_num(v jsonb) RETURNS double precision
                LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
                  SELECT CASE WHEN jsonb_typeof(v) = 'number' AND abs((v #>> '{}')::numeric) < 1e15 THEN (v #>> '{}')::double precision END
                $$;
                """);

            // One row per race: what its race_start said, and how its race_end (the one with the same number in the
            // same visit) says it went. A race with no end was left by closing or leaving the page.
            migrationBuilder.Sql("""
                CREATE VIEW analytics_races AS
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
                       analytics_num(e.props->'fps') AS fps
                FROM analytics_events s
                LEFT JOIN LATERAL (
                  SELECT x.props FROM analytics_events x
                  WHERE x.visit_id = s.visit_id AND x.name = 'race_end' AND x.props->'race' = s.props->'race'
                  ORDER BY x.seq LIMIT 1) e ON true
                WHERE s.name = 'race_start';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP VIEW analytics_races;");
            migrationBuilder.Sql("DROP FUNCTION analytics_num(jsonb);");

            migrationBuilder.DropTable(
                name: "analytics_events");

            migrationBuilder.DropTable(
                name: "analytics_visits");
        }
    }
}
