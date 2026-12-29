using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using NatsManager.Application.Behaviors;
using NatsManager.Application.Common;
using NatsManager.Application.Modules.Environments.Commands;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Domain.Modules.Common;
using NatsManager.Infrastructure.Persistence;
using NatsManager.Web.BackgroundServices;
using NSubstitute;
using Shouldly;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Web.Tests.BackgroundServices;

public sealed class EnvironmentHealthPollerTests
{
    [Theory]
    [InlineData(true, false)]
    [InlineData(false, false)]
    [InlineData(true, true)]
    public async Task SuccessfulCheck_OnlyRefreshesContactForUnchangedEnvironment(bool editDuringCheck, bool manual)
    {
        var ct = TestContext.Current.CancellationToken;
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync(ct);
        await using var services = new ServiceCollection()
            .AddDbContext<AppDbContext>(options => options.UseSqlite(connection))
            .AddScoped<IEnvironmentRepository, EnvironmentRepository>()
            .BuildServiceProvider();
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await db.Database.EnsureCreatedAsync(ct);
        var target = Environment.Create("first", "nats://old:4222");
        if (!editDuringCheck)
            target.UpdateConnectionStatus(ConnectionStatus.Available);
        db.Environments.AddRange(target, Environment.Create("second", "nats://second:4222"));
        await db.SaveChangesAsync(ct);

        var nextCheck = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var checker = Substitute.For<INatsHealthChecker>();
        checker.CheckHealthAsync(Arg.Any<Environment>(), Arg.Any<CancellationToken>())
            .Returns(async call =>
            {
                if (call.Arg<Environment>().Id != target.Id)
                    nextCheck.SetResult();
                else if (editDuringCheck)
                {
                    target.Update("edited", "nats://new:4222", isProduction: true);
                    await db.SaveChangesAsync(ct);
                }
                return new TestConnectionResult(true, 1, null, false);
            });

        if (manual)
        {
            using var request = services.CreateScope();
            var handler = new TestConnectionCommandHandler(request.ServiceProvider.GetRequiredService<IEnvironmentRepository>(),
                checker, Substitute.For<IAuditTrail>());
            await handler.ExecuteAsync(new TestConnectionCommand { Id = target.Id },
                Substitute.For<IOutputPort<TestConnectionResult>>(), ct);
            await request.ServiceProvider.GetRequiredService<AppDbContext>().SaveChangesAsync(ct);
        }
        else
        {
            using var poller = new EnvironmentHealthPoller(services.GetRequiredService<IServiceScopeFactory>(),
                checker, NullLogger<EnvironmentHealthPoller>.Instance);
            await poller.StartAsync(ct);
            await nextCheck.Task.WaitAsync(TimeSpan.FromSeconds(10), ct);
            await poller.StopAsync(ct);
        }

        var saved = await db.Environments.AsNoTracking().SingleAsync(e => e.Id == target.Id, ct);
        if (editDuringCheck)
        {
            saved.ServerUrl.ShouldBe("nats://new:4222");
            saved.IsProduction.ShouldBeTrue();
            saved.ConnectionStatus.ShouldBe(ConnectionStatus.Unknown);
            saved.LastSuccessfulContact.ShouldBeNull();
        }
        else
        {
            saved.LastSuccessfulContact.ShouldNotBeNull().ShouldBeGreaterThan(target.LastSuccessfulContact!.Value);
        }
    }
}
