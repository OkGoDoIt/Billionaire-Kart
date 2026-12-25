using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BillionaireKart.Server.Data.Migrations
{
    /// <inheritdoc />
    public partial class OneProblemForFiles : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Every file had a problem of its own, so one bad moment of a connection filled the list (#703). The signature is Intake's for "File|files".
            migrationBuilder.Sql("""
                INSERT INTO problems (signature, kind, title, created_at, status)
                SELECT 'edd0da6f5922ddddb2e35e2474441295', 'File', 'Files did not load', min(created_at), 'Open' FROM problems WHERE kind = 'File' HAVING count(*) > 0
                ON CONFLICT (signature) DO NOTHING;
                UPDATE problem_reports r SET message = coalesce(r.message, p.place), problem_id = (SELECT id FROM problems WHERE signature = 'edd0da6f5922ddddb2e35e2474441295')
                FROM problems p WHERE p.id = r.problem_id AND p.kind = 'File' AND p.signature <> 'edd0da6f5922ddddb2e35e2474441295';
                DELETE FROM problems WHERE kind = 'File' AND signature <> 'edd0da6f5922ddddb2e35e2474441295';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {

        }
    }
}
