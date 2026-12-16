using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class ProblemReports : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "problems",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    signature = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    kind = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    title = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    place = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    created_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    status = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    fixed_from = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    fixed_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    reopened_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_problems", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "site_releases",
                columns: table => new
                {
                    sha = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    seen_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_site_releases", x => x.sha);
                });

            migrationBuilder.CreateTable(
                name: "problem_reports",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    problem_id = table.Column<long>(type: "bigint", nullable: false),
                    visit_id = table.Column<Guid>(type: "uuid", nullable: true),
                    seq = table.Column<int>(type: "integer", nullable: true),
                    uid = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    received_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    build = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    sure = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: true),
                    track = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                    online = table.Column<bool>(type: "boolean", nullable: false),
                    in_race = table.Column<bool>(type: "boolean", nullable: false),
                    message = table.Column<string>(type: "text", nullable: true),
                    stack = table.Column<string>(type: "text", nullable: true),
                    props = table.Column<string>(type: "jsonb", nullable: false),
                    app = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    app_version = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    edition = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    device = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    model = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    system = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    browser = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: true),
                    automated = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_problem_reports", x => x.id);
                    table.ForeignKey(
                        name: "fk_problem_reports_analytics_visits_visit_id",
                        column: x => x.visit_id,
                        principalTable: "analytics_visits",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "fk_problem_reports_problems_problem_id",
                        column: x => x.problem_id,
                        principalTable: "problems",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "ix_problem_reports_at",
                table: "problem_reports",
                column: "at");

            migrationBuilder.CreateIndex(
                name: "ix_problem_reports_problem_id_at",
                table: "problem_reports",
                columns: new[] { "problem_id", "at" });

            migrationBuilder.CreateIndex(
                name: "ix_problem_reports_uid",
                table: "problem_reports",
                column: "uid",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_problem_reports_visit_id_seq",
                table: "problem_reports",
                columns: new[] { "visit_id", "seq" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ix_problems_signature",
                table: "problems",
                column: "signature",
                unique: true);

            migrationBuilder.Sql("""
                -- The values of a list, the most frequent first, each once, without the empty ones.
                CREATE FUNCTION problem_most(list text[], most int) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
                  SELECT coalesce(array_agg(v ORDER BY n DESC, v), '{}') FROM (SELECT v, count(*) AS n FROM unnest(list) AS v WHERE v <> '' GROUP BY v ORDER BY 2 DESC, 1 LIMIT most) x
                $$;

                -- Each report with who it was and what it ran on: from its visit, which learns more as it goes on, or else
                -- from the report itself. Every count of people on the admin's Problems pages reads "person" here.
                CREATE VIEW problem_facts AS
                SELECT r.id, r.problem_id, r.visit_id, r.seq, v.visitor_id AS person, v.player_id, r.at, r.received_at, coalesce(r.build, v.build) AS build,
                  coalesce(v.context->>'app_version', r.app_version) AS app_version, coalesce(v.context->>'edition', r.edition) AS edition,
                  coalesce(v.device, r.device) AS device, coalesce(v.model, r.model) AS model, coalesce(v.system, r.system) AS system, v.city, v.country,
                  CASE coalesce(v.context->>'app', r.app) WHEN 'ios' THEN 'iPhone app' WHEN 'ipados' THEN 'iPad app' WHEN 'tvos' THEN 'Apple TV app' WHEN 'android' THEN 'Android app' WHEN 'macos' THEN 'Mac app' WHEN 'windows' THEN 'Windows app' WHEN 'linux' THEN 'Linux app'
                    ELSE initcap(coalesce(v.browser, r.browser, 'a browser')) || CASE v.platform WHEN 'ios' THEN ' on iPhone or iPad' WHEN 'android' THEN ' on Android' WHEN 'desktop' THEN ' on a computer' ELSE '' END END AS on_what,
                  r.sure, r.track, r.online, r.in_race, r.message, r.stack, r.props, coalesce(v.automated, r.automated) AS automated
                FROM problem_reports r LEFT JOIN analytics_visits v ON v.id = r.visit_id;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("DROP VIEW problem_facts; DROP FUNCTION problem_most(text[], int);");

            migrationBuilder.DropTable(
                name: "problem_reports");

            migrationBuilder.DropTable(
                name: "site_releases");

            migrationBuilder.DropTable(
                name: "problems");
        }
    }
}
