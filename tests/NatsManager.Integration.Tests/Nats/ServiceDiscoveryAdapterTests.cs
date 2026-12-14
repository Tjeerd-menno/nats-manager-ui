using NATS.Client.Core;
using NATS.Client.Services;
using NatsManager.Infrastructure.Nats;
using NatsManager.Integration.Tests.Infrastructure;

namespace NatsManager.Integration.Tests.Nats;

public sealed class ServiceDiscoveryAdapterTests(NatsFixture fixture) : NatsIntegrationTestBase(fixture)
{
    private ServiceDiscoveryAdapter CreateAdapter() => new(ConnectionFactory, NullLogger<ServiceDiscoveryAdapter>());

    [Fact]
    public async Task DiscoverServicesAsync_WithNoServices_ShouldReturnEmptyList()
    {
        var adapter = CreateAdapter();

        var services = await adapter.DiscoverServicesAsync(EnvironmentId);

        services.ShouldNotBeNull();
        services.ShouldBeEmpty();
    }

    [Fact]
    public async Task GetServiceAsync_WithNonExistentService_ShouldReturnNull()
    {
        var adapter = CreateAdapter();

        var service = await adapter.GetServiceAsync(EnvironmentId, "nonexistent-service");

        service.ShouldBeNull();
    }

    [Fact]
    public async Task DiscoverServicesAsync_WithHandledRequests_ShouldReturnStatsFromNats()
    {
        await using var connection = new NatsConnection(new NatsOpts { Url = NatsUrl });
        await using var service = await StartServiceAsync(connection, "stats-service", "stats.ok", "stats.fail");
        await connection.RequestAsync<string, string>("stats.ok", "1");
        await connection.RequestAsync<string, string>("stats.ok", "2");
        await connection.RequestAsync<string, string>("stats.fail", "fail");

        var services = await CreateAdapter().DiscoverServicesAsync(EnvironmentId);

        var stats = services.ShouldHaveSingleItem().Stats.ShouldNotBeNull();
        stats.NumRequests.ShouldBe(3);
        stats.NumErrors.ShouldBe(1);
        stats.ProcessingTime.ShouldBeGreaterThan(TimeSpan.Zero);
        stats.ProcessingTime.ShouldBeLessThan(TimeSpan.FromMinutes(1));
        stats.Started.ShouldBe(DateTimeOffset.UtcNow, TimeSpan.FromMinutes(5));
    }

    [Fact]
    public async Task GetServiceAsync_WithSeveralInstances_ShouldTotalTheirStats()
    {
        await using var connection = new NatsConnection(new NatsOpts { Url = NatsUrl });
        await using var first = await StartServiceAsync(connection, "scaled-service", "scaled.first");
        await using var second = await StartServiceAsync(connection, "scaled-service", "scaled.second");
        await connection.RequestAsync<string, string>("scaled.first", "1");
        await connection.RequestAsync<string, string>("scaled.first", "fail");
        await connection.RequestAsync<string, string>("scaled.second", "1");

        var service = await CreateAdapter().GetServiceAsync(EnvironmentId, "scaled-service");

        var stats = service.ShouldNotBeNull().Stats.ShouldNotBeNull();
        stats.NumRequests.ShouldBe(3);
        stats.NumErrors.ShouldBe(1);
    }

    [Fact]
    public async Task DiscoverServicesAsync_WhenServiceDoesNotReportStats_ShouldStillReturnIt()
    {
        await using var connection = new NatsConnection(new NatsOpts { Url = NatsUrl });
        await using var subscription = await connection.SubscribeCoreAsync<string>("$SRV.INFO");
        await connection.PingAsync();
        var responder = Task.Run(async () =>
        {
            var request = await subscription.Msgs.ReadAsync();
            await request.ReplyAsync("""{"type":"io.nats.micro.v1.info_response","name":"silent-service","id":"silent-1","version":"1.0.0","endpoints":[]}""");
        });

        var services = await CreateAdapter().DiscoverServicesAsync(EnvironmentId);
        await responder;

        var service = services.ShouldHaveSingleItem();
        service.Name.ShouldBe("silent-service");
        service.Stats.ShouldBeNull();
    }

    [Fact]
    public async Task DiscoverServicesAsync_WhenInstancesAnswerInAnyOrder_ShouldSortByNameThenInstance()
    {
        await using var connection = new NatsConnection(new NatsOpts { Url = NatsUrl });
        await using var subscription = await connection.SubscribeCoreAsync<string>("$SRV.INFO");
        await connection.PingAsync();
        var responder = Task.Run(async () =>
        {
            var request = await subscription.Msgs.ReadAsync();
            foreach (var (name, id) in new[] { ("orders", "b"), ("payments", "c"), ("orders", "a"), ("billing", "d") })
            {
                await request.ReplyAsync($$"""{"type":"io.nats.micro.v1.info_response","name":"{{name}}","id":"{{id}}","version":"1.0.0","endpoints":[]}""");
            }
        });

        var services = await CreateAdapter().DiscoverServicesAsync(EnvironmentId);
        await responder;

        services.Select(service => $"{service.Name}/{service.Id}").ShouldBe(["billing/d", "orders/a", "orders/b", "payments/c"]);
    }

    private static async Task<INatsSvcServer> StartServiceAsync(NatsConnection connection, string name, params string[] subjects)
    {
        var service = await new NatsSvcContext(connection).AddServiceAsync(name, "1.0.0");
        foreach (var subject in subjects)
        {
            await service.AddEndpointAsync<string>(
                async message =>
                {
                    if (message.Data == "fail")
                    {
                        await message.ReplyErrorAsync(500, "failed");
                        return;
                    }

                    await message.ReplyAsync("ok");
                },
                subject.Replace('.', '-'),
                subject);
        }

        return service;
    }
}
