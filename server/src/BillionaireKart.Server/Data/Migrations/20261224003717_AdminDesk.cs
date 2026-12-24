using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class AdminDesk : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "home_city",
                table: "known_people",
                type: "character varying(80)",
                maxLength: 80,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "home_country",
                table: "known_people",
                type: "character varying(2)",
                maxLength: 2,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "kept_pictures",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    name = table.Column<string>(type: "character varying(160)", maxLength: 160, nullable: false),
                    address = table.Column<string>(type: "character varying(1500)", maxLength: 1500, nullable: false),
                    at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_kept_pictures", x => x.id);
                });

            migrationBuilder.CreateTable(
                name: "posted_links",
                columns: table => new
                {
                    id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    name = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    tag = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    source = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    path = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    made_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_posted_links", x => x.id);
                });

            migrationBuilder.CreateIndex(
                name: "ix_posted_links_tag",
                table: "posted_links",
                column: "tag",
                unique: true);

            // the owner could only say who they are by a name: "Me", or "Me (...)". From now on that is a mark (Desk/You.cs), and all that was joined with it is theirs too
            migrationBuilder.Sql("""
                INSERT INTO person_links (a, b, same, at)
                SELECT DISTINCT ON (visitor_id) visitor_id, '0e0e0e0e-0001-4000-8000-000000000000'::uuid, true, set_at FROM known_people
                WHERE visitor_id IS NOT NULL AND name ~* '^\s*me\s*(\(.*\))?\s*$' ORDER BY visitor_id, set_at DESC;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "kept_pictures");

            migrationBuilder.DropTable(
                name: "posted_links");

            // a home without a name was never written before
            migrationBuilder.Sql("DELETE FROM known_people WHERE name = ''");

            migrationBuilder.DropColumn(
                name: "home_city",
                table: "known_people");

            migrationBuilder.DropColumn(
                name: "home_country",
                table: "known_people");
        }
    }
}
