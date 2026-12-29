using DotNet.Testcontainers.Containers;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NatsManager.Domain.Modules.Auth;
using NatsManager.Infrastructure.Auth;
using NatsManager.Infrastructure.Configuration;
using NatsManager.Infrastructure.Persistence;
using Shouldly;
using Testcontainers.PostgreSql;

namespace NatsManager.Infrastructure.Tests.Persistence;

/// <summary>
/// Integration tests that exercise <see cref="DatabaseInitializer"/> against a real PostgreSQL
/// instance. These complement the SQLite-backed unit tests in
/// <see cref="DatabaseInitializerTests"/> and protect against provider-specific regressions:
/// the PostgreSQL migration set applies cleanly, role seeding runs, the bootstrap admin is
/// created, and the SQLite-only <c>PRAGMA journal_mode=WAL</c> call is correctly skipped.
/// <para>
/// The tests require a working Docker daemon. Rather than guess at availability via
/// environment heuristics (which can yield false positives when <c>DOCKER_HOST</c> is set but
/// unreachable, or false negatives when Docker is reachable through non-default contexts),
/// we attempt to actually start the Postgres container in <see cref="InitializeAsync"/>. If
/// that fails, every test calls <see cref="Assert.Skip(string)"/> so the missing integration
/// coverage is reported as a real skip rather than a silent pass.
/// </para>
/// </summary>
public sealed class DatabaseInitializerPostgresTests : IAsyncLifetime
{
    private readonly PostgreSqlContainer _container = new PostgreSqlBuilder("postgres:17-alpine")
        .WithDatabase("natsmanager")
        .WithUsername("test")
        .WithPassword("test")
        .Build();

    private string? _skipReason;

    public async ValueTask InitializeAsync()
    {
        try
        {
            await _container.StartAsync(TestContext.Current.CancellationToken);
        }
        catch (Exception ex) when (ex is FileNotFoundException
            // Testcontainers wraps the underlying Docker.DotNet failures in these types, but we
            // also need a broad catch because the exact exception type varies across platforms
            // (TimeoutException, HttpRequestException, IOException, etc.) when the daemon is
            // missing or unreachable. Anything that prevents a successful start translates to a
            // skip — a healthy Docker setup will never throw here.
            || ex.GetType().Namespace?.StartsWith("Docker.", StringComparison.Ordinal) == true
            || ex is TimeoutException
            || ex is HttpRequestException
            || ex is IOException
            || ex is InvalidOperationException
            || ex is ResourceReaperException)
        {
            // On a developer machine a missing Docker daemon is a legitimate reason to skip.
            // On CI it is not: silently converting this suite into green skips would hide the
            // loss of provider-specific migration coverage behind a passing build.
            if (IsContinuousIntegration)
            {
                throw new InvalidOperationException(
                    "PostgreSQL integration tests require a working Docker daemon, and CI is set. "
                    + "Refusing to skip so the missing coverage is not reported as a pass.",
                    ex);
            }

            _skipReason = $"Docker is not available ({ex.GetType().Name}: {ex.Message}); skipping PostgreSQL integration tests.";
        }
    }

    /// <summary>True when running under a CI provider, where a skip must not stand in for a pass.</summary>
    private static bool IsContinuousIntegration =>
        !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI"));

    public async ValueTask DisposeAsync()
    {
        await _container.DisposeAsync();
    }

    [Fact]
    public async Task InitializeAsync_AppliesPostgresMigrationsAndSeedsBootstrapAdmin()
    {
        var ct = TestContext.Current.CancellationToken;
        Assert.SkipWhen(_skipReason is not null, _skipReason ?? string.Empty);

        await using var context = CreatePostgresContext(_container.GetConnectionString());
        var initializer = new DatabaseInitializer(
            context,
            Options.Create(new BootstrapAdminOptions
            {
                Username = "bootstrap-admin",
                Password = "Bootstrap123!",
                DisplayName = "Bootstrap Admin"
            }),
            new PasswordHasher(),
            NullLogger<DatabaseInitializer>.Instance);

        await initializer.InitializeAsync(ct);

        // The migrations applied — every aggregate table is queryable.
        var admin = await context.Users.SingleAsync(ct);
        admin.Username.ShouldBe("bootstrap-admin");
        admin.DisplayName.ShouldBe("Bootstrap Admin");

        var adminRole = await context.Roles.SingleAsync(r => r.Name == Role.PredefinedNames.Administrator, ct);
        var assignment = await context.UserRoleAssignments.SingleAsync(ct);
        assignment.UserId.ShouldBe(admin.Id);
        assignment.RoleId.ShouldBe(adminRole.Id);

        // The provider scoping discovered the Postgres migrations only.
        var providerName = context.Database.ProviderName ?? string.Empty;
        providerName.ShouldContain("Npgsql", Case.Insensitive);
        var applied = await context.Database.GetAppliedMigrationsAsync(ct);
        applied.ShouldContain(m => m.EndsWith("_InitialCreate", StringComparison.Ordinal));
    }

    [Fact]
    public async Task InitializeAsync_RunningTwice_IsIdempotentOnPostgres()
    {
        var ct = TestContext.Current.CancellationToken;
        Assert.SkipWhen(_skipReason is not null, _skipReason ?? string.Empty);

        var bootstrap = new BootstrapAdminOptions
        {
            Username = "bootstrap-admin",
            Password = "Bootstrap123!",
            DisplayName = "Bootstrap Admin"
        };

        await using (var context = CreatePostgresContext(_container.GetConnectionString()))
        {
            var initializer = new DatabaseInitializer(context, Options.Create(bootstrap), new PasswordHasher(), NullLogger<DatabaseInitializer>.Instance);
            await initializer.InitializeAsync(ct);
        }

        await using (var context = CreatePostgresContext(_container.GetConnectionString()))
        {
            var initializer = new DatabaseInitializer(context, Options.Create(bootstrap), new PasswordHasher(), NullLogger<DatabaseInitializer>.Instance);
            await initializer.InitializeAsync(ct);

            (await context.Users.CountAsync(ct)).ShouldBe(1);
            (await context.UserRoleAssignments.CountAsync(ct)).ShouldBe(1);
        }
    }

    [Fact]
    public async Task DeleteEnvironment_AfterMigration_RemovesOnlyItsScopedAssignments()
    {
        Assert.SkipWhen(_skipReason is not null, _skipReason ?? string.Empty);

        await using var context = CreatePostgresContext(_container.GetConnectionString());
        await DatabaseInitializerTests.VerifyScopedAssignmentDeletionAsync(context, "20260429104720_InitialCreate");
    }

    [Fact]
    public async Task GetPagedAsync_OnPostgres_FiltersBeforeCountingAndPaging()
    {
        Assert.SkipWhen(_skipReason is not null, _skipReason ?? string.Empty);

        await using var context = CreatePostgresContext(_container.GetConnectionString());
        await AuditEventRepositoryTests.VerifyFilteredPagesAsync(context);
    }

    private static AppDbContext CreatePostgresContext(string connectionString)
        => new(new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(connectionString)
            .Options);
}
