using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using NatsManager.Infrastructure.Persistence;
using Shouldly;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Infrastructure.Tests.Persistence;

public sealed class EnvironmentRepositoryTests
{
    [Fact]
    public async Task GetPagedAsync_ShouldReturnAndCountOnlyPermittedEnvironments()
    {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();
        await using var context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await context.Database.EnsureCreatedAsync();
        var first = Environment.Create("First", "nats://first:4222");
        var second = Environment.Create("Second", "nats://second:4222");
        context.Environments.AddRange(first, second);
        await context.SaveChangesAsync();
        var repository = new EnvironmentRepository(context);

        var restricted = await repository.GetPagedAsync(1, 25, restrictToIds: new HashSet<Guid> { second.Id });
        var none = await repository.GetPagedAsync(1, 25, restrictToIds: []);
        var unrestricted = await repository.GetPagedAsync(1, 25, restrictToIds: null);

        restricted.Items.Select(e => e.Name).ShouldBe(["Second"]);
        restricted.TotalCount.ShouldBe(1);
        none.Items.ShouldBeEmpty();
        none.TotalCount.ShouldBe(0);
        unrestricted.TotalCount.ShouldBe(2);
    }
}
