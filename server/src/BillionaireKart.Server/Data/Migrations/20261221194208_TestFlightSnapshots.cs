using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class TestFlightSnapshots : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "testflight_snapshots",
                columns: table => new
                {
                    checked_at = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    signed_up = table.Column<int>(type: "integer", nullable: false),
                    installed = table.Column<int>(type: "integer", nullable: false),
                    pending = table.Column<int>(type: "integer", nullable: false),
                    via_link = table.Column<int>(type: "integer", nullable: false),
                    installed_via_link = table.Column<int>(type: "integer", nullable: false),
                    link_enabled = table.Column<bool>(type: "boolean", nullable: false),
                    link_limit = table.Column<int>(type: "integer", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_testflight_snapshots", x => x.checked_at);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "testflight_snapshots");
        }
    }
}
