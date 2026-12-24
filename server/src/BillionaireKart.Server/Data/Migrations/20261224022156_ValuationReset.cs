using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class ValuationReset : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AlterColumn<string>(
                name: "name",
                table: "posted_links",
                type: "character varying(100)",
                maxLength: 100,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(80)",
                oldMaxLength: 80);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "reset_at",
                table: "players",
                type: "timestamp with time zone",
                nullable: true);

            // valuations that were reset before this was kept: a race that began with a new player's rating after one that counts, or somebody who has that rating now.
            // Nothing else can have done it: every rated race changes the rating, and until this release a voided race could not be counted again
            migrationBuilder.Sql("""
                UPDATE players p SET reset_at = w.at FROM (
                    SELECT x.player_id, max(r.started_at) AS at FROM race_results x JOIN races r ON r.id = x.race_id
                    WHERE NOT x.voided AND x.mu_before = 25 AND abs(x.sigma_before - 25.0 / 3) < 1e-9
                      AND EXISTS (SELECT 1 FROM race_results y JOIN races s ON s.id = y.race_id WHERE y.player_id = x.player_id AND y.race_id < x.race_id AND s.voided_at IS NULL AND NOT y.voided AND y.mu_after IS NOT NULL)
                    GROUP BY x.player_id) w WHERE w.player_id = p.id;
                UPDATE players p SET reset_at = now() WHERE p.mu = 25 AND abs(p.sigma - 25.0 / 3) < 1e-9
                  AND EXISTS (SELECT 1 FROM race_results y JOIN races s ON s.id = y.race_id WHERE y.player_id = p.id AND s.voided_at IS NULL AND NOT y.voided AND y.mu_after IS NOT NULL);
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "reset_at",
                table: "players");

            migrationBuilder.Sql("UPDATE posted_links SET name = left(name, 80) WHERE length(name) > 80");

            migrationBuilder.AlterColumn<string>(
                name: "name",
                table: "posted_links",
                type: "character varying(80)",
                maxLength: 80,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(100)",
                oldMaxLength: 100);
        }
    }
}
