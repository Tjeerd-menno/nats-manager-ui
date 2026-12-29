using Shouldly;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NatsManager.Domain.Modules.Auth;
using NatsManager.Infrastructure.Auth;
using NatsManager.Infrastructure.Configuration;
using NatsManager.Infrastructure.Persistence;

namespace NatsManager.Infrastructure.Tests.Persistence;

public sealed class DatabaseInitializerTests
{
    [Fact]
    public async Task InitializeAsync_WhenDatabaseIsEmptyAndBootstrapCredentialsMissing_ShouldThrow()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = await CreateOpenConnectionAsync();
        await using var context = CreateContext(connection);
        var initializer = CreateInitializer(context, new BootstrapAdminOptions());

        var act = () => initializer.InitializeAsync(ct);

        (await Should.ThrowAsync<InvalidOperationException>(act)).Message.ShouldContain("BootstrapAdmin:Username and BootstrapAdmin:Password");
    }

    [Fact]
    public async Task InitializeAsync_WhenBootstrapCredentialsAreConfigured_ShouldSeedAdministrator()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = await CreateOpenConnectionAsync();
        await using var context = CreateContext(connection);
        var initializer = CreateInitializer(context, new BootstrapAdminOptions
        {
            Username = "bootstrap-admin",
            Password = "Bootstrap123!",
            DisplayName = "Bootstrap Admin"
        });

        await initializer.InitializeAsync(ct);

        var admin = await context.Users.SingleAsync(ct);
        admin.Username.ShouldBe("bootstrap-admin");
        admin.DisplayName.ShouldBe("Bootstrap Admin");

        var adminRole = await context.Roles.SingleAsync(role => role.Name == Role.PredefinedNames.Administrator, ct);
        var assignment = await context.UserRoleAssignments.SingleAsync(ct);
        assignment.UserId.ShouldBe(admin.Id);
        assignment.RoleId.ShouldBe(adminRole.Id);
    }

    [Fact]
    public async Task InitializeAsync_WhenUsersAlreadyExist_ShouldNotRequireBootstrapCredentials()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = await CreateOpenConnectionAsync();

        await using (var initialContext = CreateContext(connection))
        {
            var initialInitializer = CreateInitializer(initialContext, new BootstrapAdminOptions
            {
                Username = "bootstrap-admin",
                Password = "Bootstrap123!"
            });

            await initialInitializer.InitializeAsync(ct);
        }

        await using (var existingContext = CreateContext(connection))
        {
            var initializer = CreateInitializer(existingContext, new BootstrapAdminOptions());

            var act = () => initializer.InitializeAsync(ct);

            await Should.NotThrowAsync(act);
        }
    }

    [Fact]
    public async Task InitializeAsync_WhenBootstrapAdminAlreadyExists_ShouldUpdatePasswordToConfiguredValue()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = await CreateOpenConnectionAsync();

        await using (var initialContext = CreateContext(connection))
        {
            var initialInitializer = CreateInitializer(initialContext, new BootstrapAdminOptions
            {
                Username = "admin",
                Password = "Original123!",
                DisplayName = "Administrator"
            });

            await initialInitializer.InitializeAsync(ct);
        }

        await using (var updatedContext = CreateContext(connection))
        {
            var initializer = CreateInitializer(updatedContext, new BootstrapAdminOptions
            {
                Username = "admin",
                Password = "Updated123!",
                DisplayName = "Administrator"
            });

            await initializer.InitializeAsync(ct);
        }

        await using (var assertionContext = CreateContext(connection))
        {
            var admin = await assertionContext.Users.SingleAsync(ct);
            PasswordHasher.Verify("Updated123!", admin.PasswordHash).ShouldBeTrue();
            PasswordHasher.Verify("Original123!", admin.PasswordHash).ShouldBeFalse();

            var adminRole = await assertionContext.Roles.SingleAsync(role => role.Name == Role.PredefinedNames.Administrator, ct);
            var assignments = await assertionContext.UserRoleAssignments
                .Where(assignment => assignment.UserId == admin.Id && assignment.RoleId == adminRole.Id)
                .ToListAsync(ct);

            assignments.Count().ShouldBe(1);
        }
    }

    [Fact]
    public async Task DeleteEnvironment_AfterMigration_RemovesOnlyItsScopedAssignments()
    {
        await using var connection = await CreateOpenConnectionAsync();
        await using var context = CreateContext(connection);
        await VerifyScopedAssignmentDeletionAsync(context, "20260501000000_AddEnvironmentMonitoring");
    }

    internal static async Task VerifyScopedAssignmentDeletionAsync(AppDbContext context, string previousMigration)
    {
        var cancellationToken = TestContext.Current.CancellationToken;
        await context.Database.MigrateAsync(previousMigration, cancellationToken);
        var user = User.Create("operator", "Operator", "hash");
        var role = Role.Create(Role.PredefinedNames.Operator, "Operator");
        var target = Domain.Modules.Environments.Environment.Create("Target", "nats://localhost:4222");
        var other = Domain.Modules.Environments.Environment.Create("Other", "nats://localhost:4223");
        var global = UserRoleAssignment.Create(user.Id, role.Id, null, user.Id);
        var scoped = UserRoleAssignment.Create(user.Id, role.Id, target.Id, user.Id);
        var retained = UserRoleAssignment.Create(user.Id, role.Id, other.Id, user.Id);
        context.AddRange(user, role, target, other, global, scoped, retained);
        await context.SaveChangesAsync(cancellationToken);
        context.ChangeTracker.Clear();

        await context.Database.MigrateAsync(cancellationToken);
        (await context.UserRoleAssignments.CountAsync(cancellationToken)).ShouldBe(3);
        await context.Environments.Where(e => e.Id == target.Id).ExecuteDeleteAsync(cancellationToken);

        var remaining = await context.UserRoleAssignments.ToDictionaryAsync(a => a.Id, a => a.EnvironmentId, cancellationToken);
        remaining.Count.ShouldBe(2);
        remaining[global.Id].ShouldBeNull();
        remaining[retained.Id].ShouldBe(other.Id);
    }

    private static async Task<SqliteConnection> CreateOpenConnectionAsync()
    {
        var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync(TestContext.Current.CancellationToken);
        return connection;
    }

    private static AppDbContext CreateContext(SqliteConnection connection)
        => new(new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(connection)
            .Options);

    private static DatabaseInitializer CreateInitializer(AppDbContext context, BootstrapAdminOptions options)
        => new(context, Options.Create(options), new PasswordHasher(), NullLogger<DatabaseInitializer>.Instance);
}
