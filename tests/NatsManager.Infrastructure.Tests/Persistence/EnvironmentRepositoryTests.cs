using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using NatsManager.Domain.Modules.Common;
using NatsManager.Domain.Modules.Common.Errors;
using NatsManager.Infrastructure.Persistence;
using Shouldly;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Infrastructure.Tests.Persistence;

public sealed class EnvironmentRepositoryTests
{
    [Theory]
    [InlineData("nats://other:4222", CredentialType.Token, null, ConnectionStatus.Unknown)]
    [InlineData("nats://server:4222", CredentialType.Token, "new-reference", ConnectionStatus.Unknown)]
    [InlineData("nats://server:4222", CredentialType.NKey, null, ConnectionStatus.Unknown)]
    [InlineData("nats://server:4222", CredentialType.Token, null, ConnectionStatus.Available)]
    public async Task UpdateAsync_HealthSavedDuringEditShouldApplyOnlyToSameConnection(
        string serverUrl, CredentialType type, string? reference, ConnectionStatus expected)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync(ct);
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using var poller = new AppDbContext(options);
        await poller.Database.EnsureCreatedAsync(ct);
        var target = Environment.Create("Original", "nats://server:4222",
            credentialType: CredentialType.Token, credentialReference: "original-reference");
        var health = new EnvironmentRepository(poller);
        await health.AddAsync(target, ct);

        await using var editor = new AppDbContext(options);
        var repository = new EnvironmentRepository(editor);
        var snapshot = (await repository.GetByIdAsync(target.Id, ct)).ShouldNotBeNull();
        var version = target.UpdatedAt;
        target.UpdateConnectionStatus(ConnectionStatus.Available);
        (await health.TryUpdateHealthAsync(target, version, ct)).ShouldBeTrue();

        snapshot.Update("Renamed", serverUrl, credentialType: type, credentialReference: reference);
        await repository.UpdateAsync(snapshot, ct);

        var saved = await poller.Environments.AsNoTracking().SingleAsync(ct);
        saved.Name.ShouldBe("Renamed");
        saved.ServerUrl.ShouldBe(serverUrl);
        saved.CredentialType.ShouldBe(type);
        saved.CredentialReference.ShouldBe(reference ?? target.CredentialReference);
        saved.ConnectionStatus.ShouldBe(expected);
        saved.LastSuccessfulContact.ShouldBe(expected == ConnectionStatus.Available ? target.LastSuccessfulContact : null);
    }

    [Fact]
    public async Task UpdateAsync_ServerChangeConflictsWithConcurrentCredentialAddition()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync(ct);
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using var admin = new AppDbContext(options);
        await admin.Database.EnsureCreatedAsync(ct);
        var target = Environment.Create("Original", "nats://original:4222");
        var adminRepository = new EnvironmentRepository(admin);
        await adminRepository.AddAsync(target, ct);

        await using var editor = new AppDbContext(options);
        var repository = new EnvironmentRepository(editor);
        var snapshot = (await repository.GetByIdAsync(target.Id, ct)).ShouldNotBeNull();
        target.Update(target.Name, target.ServerUrl, credentialType: CredentialType.Token, credentialReference: "original-reference");
        await adminRepository.UpdateAsync(target, ct);

        snapshot.Update(snapshot.Name, "nats://other:4222");
        await Should.ThrowAsync<ConflictException>(() => repository.UpdateAsync(snapshot, ct));

        await using var reader = new AppDbContext(options);
        var saved = (await new EnvironmentRepository(reader).GetByIdAsync(target.Id, ct)).ShouldNotBeNull();
        saved.ServerUrl.ShouldBe("nats://original:4222");
        saved.CredentialType.ShouldBe(CredentialType.Token);
        saved.CredentialReference.ShouldBe("original-reference");
    }

    [Fact]
    public async Task UpdateAsync_OperatorRenamePreservesConcurrentProductionAndMonitoringChanges()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync(ct);
        var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options;
        await using var admin = new AppDbContext(options);
        await admin.Database.EnsureCreatedAsync(ct);
        var target = Environment.Create("Original", "nats://server:4222");
        admin.Environments.Add(target);
        await admin.SaveChangesAsync(ct);

        await using var editor = new AppDbContext(options);
        var repository = new EnvironmentRepository(editor);
        var snapshot = (await repository.GetByIdAsync(target.Id, ct)).ShouldNotBeNull();
        target.Update(target.Name, target.ServerUrl, isProduction: true);
        target.UpdateMonitoringSettings("https://server:8222", 30);
        await admin.SaveChangesAsync(ct);

        snapshot.Update("Renamed", snapshot.ServerUrl, isProduction: snapshot.IsProduction);
        await repository.UpdateAsync(snapshot, ct);

        var saved = await admin.Environments.AsNoTracking().SingleAsync(ct);
        saved.Name.ShouldBe("Renamed");
        saved.IsProduction.ShouldBeTrue();
        saved.MonitoringUrl.ShouldBe("https://server:8222");
    }

    [Fact]
    public async Task GetPagedAsync_ShouldReturnAndCountOnlyPermittedEnvironments()
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync(ct);
        await using var context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await context.Database.EnsureCreatedAsync(ct);
        var first = Environment.Create("First", "nats://first:4222");
        var second = Environment.Create("Second", "nats://second:4222");
        context.Environments.AddRange(first, second);
        await context.SaveChangesAsync(ct);
        var repository = new EnvironmentRepository(context);

        var restricted = await repository.GetPagedAsync(1, 25, restrictToIds: new HashSet<Guid> { second.Id }, cancellationToken: ct);
        var none = await repository.GetPagedAsync(1, 25, restrictToIds: [], cancellationToken: ct);
        var unrestricted = await repository.GetPagedAsync(1, 25, restrictToIds: null, cancellationToken: ct);

        restricted.Items.Select(e => e.Name).ShouldBe(["Second"]);
        restricted.TotalCount.ShouldBe(1);
        none.Items.ShouldBeEmpty();
        none.TotalCount.ShouldBe(0);
        unrestricted.TotalCount.ShouldBe(2);
    }
}
