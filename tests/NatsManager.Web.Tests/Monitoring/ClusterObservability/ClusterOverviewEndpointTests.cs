using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;
using NatsManager.Application.Modules.Monitoring;
using NatsManager.Application.Modules.Monitoring.Queries.ClusterObservability;
using NatsManager.Infrastructure.Monitoring.ClusterObservability;
using NSubstitute;
using Shouldly;
using NatsManager.Application.Modules.Monitoring.Models.ClusterObservability;
using Environment = NatsManager.Domain.Modules.Environments.Environment;

namespace NatsManager.Web.Tests.Monitoring.ClusterObservability;

public sealed class ClusterOverviewEndpointTests : IClassFixture<NatsManagerWebAppFactory>
{
    private readonly HttpClient _client;
    private readonly NatsManagerWebAppFactory _factory;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        Converters = { new JsonStringEnumConverter() }
    };

    public ClusterOverviewEndpointTests(NatsManagerWebAppFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
    }

    private static ClusterObservation BuildObservation(Guid environmentId) => new(
        EnvironmentId: environmentId,
        ObservedAt: DateTimeOffset.UtcNow,
        Status: ClusterStatus.Healthy,
        Freshness: ObservationFreshness.Live,
        ServerCount: 2,
        DegradedServerCount: 0,
        JetStreamAvailable: true,
        ConnectionCount: 42,
        InMsgsPerSecond: 100.0,
        OutMsgsPerSecond: 50.0,
        Warnings: [],
        Servers: [],
        Topology: []);

    [Fact]
    public async Task DisabledEnvironment_ExpiredObservationIsStaleAcrossOverviewAndTopology()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");
        env.UpdateMonitoringSettings("http://localhost:8222", 30);
        env.Disable();
        _factory.EnvironmentRepository.GetByIdAsync(env.Id, Arg.Any<CancellationToken>()).Returns(env);

        var store = new ClusterObservationStore(Options.Create(new MonitoringOptions { StaleThresholdSeconds = 10 }));
        var observedAt = DateTimeOffset.UtcNow.AddSeconds(-30);
        var server = new ServerObservation(env.Id, "srv-1", "n1", null, null, 30, ServerStatus.Healthy,
            ObservationFreshness.Live, 5, null, 0, null, null, null, null, null, null, observedAt, [MetricState.Live]);
        var route = new TopologyRelationship(env.Id, "route-1", server.ServerId, "srv-2", TopologyRelationshipType.Route,
            RelationshipDirection.Bidirectional, RelationshipStatus.Healthy, ObservationFreshness.Live,
            observedAt, MonitoringEndpoint.Routez, "n2");
        store.StoreObservation(BuildObservation(env.Id) with
        {
            ObservedAt = observedAt,
            ServerCount = 1,
            Servers = [server],
            Topology = [route]
        });
        _factory.ClusterObservationStore.GetLatest(env.Id).Returns(_ => store.GetLatest(env.Id));

        var ct = TestContext.Current.CancellationToken;
        var path = $"/api/environments/{env.Id}/monitoring/cluster";
        var overview = await _client.GetFromJsonAsync<ClusterObservation>($"{path}/overview", JsonOptions, ct);
        overview.ShouldNotBeNull().Freshness.ShouldBe(ObservationFreshness.Stale);
        overview.ObservedAt.ShouldBe(observedAt);
        overview.Status.ShouldBe(ClusterStatus.Degraded);
        overview.DegradedServerCount.ShouldBe(1);
        var staleServer = overview.Servers.ShouldHaveSingleItem();
        staleServer.Status.ShouldBe(ServerStatus.Stale);
        staleServer.Freshness.ShouldBe(ObservationFreshness.Stale);
        staleServer.MetricStates.ShouldHaveSingleItem().ShouldBe(MetricState.Stale);
        overview.Warnings.ShouldContain(w => w.Code == "StaleServer" && w.ServerId == server.ServerId);

        var graph = await _client.GetFromJsonAsync<ClusterTopologyGraphResult>($"{path}/topology", JsonOptions, ct);
        graph.ShouldNotBeNull().Freshness.ShouldBe(ObservationFreshness.Stale);
        graph.Nodes.ShouldContain(node => node.ServerId == server.ServerId && node.Status == "Stale");
        graph.Edges.ShouldHaveSingleItem().Freshness.ShouldBe(ObservationFreshness.Stale);
        graph.Edges[0].Status.ShouldBe(RelationshipStatus.Stale);
        var filtered = await _client.GetFromJsonAsync<ClusterTopologyGraphResult>($"{path}/topology?includeStale=false", JsonOptions, ct);
        filtered.ShouldNotBeNull().Edges.ShouldBeEmpty();
        store.GetRetained(env.Id).ShouldHaveSingleItem().Freshness.ShouldBe(ObservationFreshness.Live);
    }

    [Fact]
    public async Task GetClusterOverview_WhenEnvironmentNotFound_Returns404()
    {
        var envId = Guid.NewGuid();
        _factory.EnvironmentRepository
            .GetByIdAsync(envId, Arg.Any<CancellationToken>())
            .Returns((Environment?)null);

        var response = await _client.GetAsync(
            $"/api/environments/{envId}/monitoring/cluster/overview",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task GetClusterOverview_WhenMonitoringNotConfigured_Returns400()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");
        // No monitoring URL configured
        _factory.EnvironmentRepository
            .GetByIdAsync(env.Id, Arg.Any<CancellationToken>())
            .Returns(env);

        var response = await _client.GetAsync(
            $"/api/environments/{env.Id}/monitoring/cluster/overview",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task GetClusterOverview_WhenNoObservationData_Returns503()
    {
        var env = Environment.Create("Test", "nats://localhost:4222");
        env.UpdateMonitoringSettings("http://localhost:8222", 30);
        _factory.EnvironmentRepository
            .GetByIdAsync(env.Id, Arg.Any<CancellationToken>())
            .Returns(env);
        _factory.ClusterObservationStore
            .GetLatest(env.Id)
            .Returns((ClusterObservation?)null);

        var response = await _client.GetAsync(
            $"/api/environments/{env.Id}/monitoring/cluster/overview",
            TestContext.Current.CancellationToken);

        response.StatusCode.ShouldBe(HttpStatusCode.ServiceUnavailable);
    }

    [Fact]
    public async Task GetClusterOverview_WhenObservationAvailable_Returns200WithData()
    {
        var ct = TestContext.Current.CancellationToken;
        var env = Environment.Create("Test", "nats://localhost:4222");
        env.UpdateMonitoringSettings("http://localhost:8222", 30);
        var obs = BuildObservation(env.Id);

        _factory.EnvironmentRepository
            .GetByIdAsync(env.Id, Arg.Any<CancellationToken>())
            .Returns(env);
        _factory.ClusterObservationStore
            .GetLatest(env.Id)
            .Returns(obs);

        var response = await _client.GetAsync($"/api/environments/{env.Id}/monitoring/cluster/overview", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await response.Content.ReadFromJsonAsync<ClusterObservation>(JsonOptions, ct);
        body.ShouldNotBeNull();
        body!.EnvironmentId.ShouldBe(env.Id);
        body.Status.ShouldBe(ClusterStatus.Healthy);
        body.ServerCount.ShouldBe(2);
    }

    [Fact]
    public async Task GetClusterOverview_WhenClusterDegraded_Returns200WithDegradedStatus()
    {
        var ct = TestContext.Current.CancellationToken;
        var env = Environment.Create("Test", "nats://localhost:4222");
        env.UpdateMonitoringSettings("http://localhost:8222", 30);
        var obs = BuildObservation(env.Id) with
        {
            Status = ClusterStatus.Degraded,
            DegradedServerCount = 1,
            Warnings =
            [
                new ClusterWarning(
                    Code: "ServerUnavailable",
                    Severity: "Warning",
                    Message: "server-2 is unavailable",
                    ServerId: "server-2")
            ]
        };

        _factory.EnvironmentRepository
            .GetByIdAsync(env.Id, Arg.Any<CancellationToken>())
            .Returns(env);
        _factory.ClusterObservationStore
            .GetLatest(env.Id)
            .Returns(obs);

        var response = await _client.GetAsync($"/api/environments/{env.Id}/monitoring/cluster/overview", ct);

        response.StatusCode.ShouldBe(HttpStatusCode.OK);
        var body = await response.Content.ReadFromJsonAsync<ClusterObservation>(JsonOptions, ct);
        body!.Status.ShouldBe(ClusterStatus.Degraded);
        body.Warnings.Count.ShouldBe(1);
    }
}
