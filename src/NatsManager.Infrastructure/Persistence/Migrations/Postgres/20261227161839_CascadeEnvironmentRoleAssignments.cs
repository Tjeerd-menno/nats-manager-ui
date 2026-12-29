using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace NatsManager.Infrastructure.Persistence.Migrations.Postgres
{
    /// <inheritdoc />
    public partial class CascadeEnvironmentRoleAssignments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_UserRoleAssignments_Environments_EnvironmentId",
                table: "UserRoleAssignments");

            migrationBuilder.AddForeignKey(
                name: "FK_UserRoleAssignments_Environments_EnvironmentId",
                table: "UserRoleAssignments",
                column: "EnvironmentId",
                principalTable: "Environments",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_UserRoleAssignments_Environments_EnvironmentId",
                table: "UserRoleAssignments");

            migrationBuilder.AddForeignKey(
                name: "FK_UserRoleAssignments_Environments_EnvironmentId",
                table: "UserRoleAssignments",
                column: "EnvironmentId",
                principalTable: "Environments",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }
    }
}
