using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class UniqueRacerNames : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Keep the most established claim. Only duplicate owners move, to previously unused
            // numbers of the same title. Never renumber the rest of the field.
            migrationBuilder.Sql("""
                LOCK TABLE players IN SHARE ROW EXCLUSIVE MODE;
                WITH ranked AS (
                    SELECT id, handle_title, row_number() OVER (
                        PARTITION BY handle_title, handle_number ORDER BY races DESC, created_at, id) AS pos
                    FROM players
                ), duplicates AS (
                    SELECT id, handle_title, row_number() OVER (PARTITION BY handle_title ORDER BY id) AS slot
                    FROM ranked WHERE pos > 1
                ), free AS (
                    SELECT t.handle_title, n, row_number() OVER (PARTITION BY t.handle_title ORDER BY n) AS slot
                    FROM (SELECT DISTINCT handle_title FROM duplicates) t CROSS JOIN generate_series(1,9999) AS n
                    WHERE NOT EXISTS (SELECT FROM players p WHERE p.handle_title = t.handle_title AND p.handle_number = n)
                )
                UPDATE players p SET handle_number = f.n
                FROM duplicates d JOIN free f USING (handle_title, slot) WHERE p.id = d.id;
                """);
            migrationBuilder.CreateIndex(
                name: "ix_players_handle_title_handle_number",
                table: "players",
                columns: new[] { "handle_title", "handle_number" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "ix_players_handle_title_handle_number",
                table: "players");
        }
    }
}
