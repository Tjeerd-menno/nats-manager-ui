using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using NatsManager.Application.Modules.Audit.Queries;
using NatsManager.Domain.Modules.Audit;
using NatsManager.Domain.Modules.Common;
using NatsManager.Infrastructure.Persistence;
using Shouldly;

namespace NatsManager.Infrastructure.Tests.Persistence;

public sealed class AuditEventRepositoryTests
{
    [Fact]
    public async Task GetPagedAsync_OnSqlite_FiltersBeforeCountingAndPaging()
    {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync(TestContext.Current.CancellationToken);
        await using var context = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await VerifyFilteredPagesAsync(context);
    }

    internal static async Task VerifyFilteredPagesAsync(AppDbContext context)
    {
        var ct = TestContext.Current.CancellationToken;
        await context.Database.MigrateAsync(ct);
        var repository = new AuditEventRepository(context);
        var actor = Guid.NewGuid();
        var environment = Guid.NewGuid();
        var start = DateTimeOffset.UnixEpoch;

        async Task<Guid> AddEvent(int minute, Guid actorId, Guid environmentId,
            ActionType action = ActionType.Create, ResourceType resource = ResourceType.Stream,
            AuditSource source = AuditSource.UserInitiated)
        {
            var entry = AuditEvent.Create(actorId, "operator", action,
                new AuditTarget(resource, "orders", "Orders", environmentId), Outcome.Success, null, source);
            context.Entry(entry).Property(e => e.Timestamp).CurrentValue = start.AddMinutes(minute);
            await repository.AddAsync(entry, ct);
            return entry.Id;
        }

        var middle = await AddEvent(1, actor, environment);
        var oldest = await AddEvent(0, actor, environment);
        var newest = await AddEvent(2, actor, environment);

        // Each excluded row fails exactly one filter.
        await AddEvent(-1, actor, environment);
        await AddEvent(3, actor, environment);
        await AddEvent(1, Guid.NewGuid(), environment);
        await AddEvent(1, actor, Guid.NewGuid());
        await AddEvent(1, actor, environment, action: ActionType.Delete);
        await AddEvent(1, actor, environment, resource: ResourceType.Consumer);
        await AddEvent(1, actor, environment, source: AuditSource.SystemGenerated);

        Task<(IReadOnlyList<AuditEvent> Items, int TotalCount)> Page(int page) =>
            repository.GetPagedAsync(new GetAuditEventsQuery
            {
                Page = page,
                PageSize = 2,
                ActorId = actor,
                ActionType = ActionType.Create,
                ResourceType = ResourceType.Stream,
                EnvironmentId = environment,
                FromDate = start,
                ToDate = start.AddMinutes(2),
                Source = AuditSource.UserInitiated
            }, ct);

        var first = await Page(1);
        var second = await Page(2);
        first.Items.Select(e => e.Id).ShouldBe([newest, middle]);
        second.Items.Select(e => e.Id).ShouldBe([oldest]);
        first.TotalCount.ShouldBe(3);
        second.TotalCount.ShouldBe(3);
    }
}
