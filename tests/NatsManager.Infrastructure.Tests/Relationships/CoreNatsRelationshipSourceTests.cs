using Microsoft.Extensions.Logging.Abstractions;
using NatsManager.Application.Modules.CoreNats.Models;
using NatsManager.Application.Modules.CoreNats.Ports;
using NatsManager.Application.Modules.Relationships.Models;
using NatsManager.Application.Modules.Services.Models;
using NatsManager.Application.Modules.Services.Ports;
using NatsManager.Infrastructure.Relationships;
using NatsManager.Infrastructure.Relationships.Sources;
using Shouldly;

namespace NatsManager.Infrastructure.Tests.Relationships;

public sealed class CoreNatsRelationshipSourceTests
{
    private static readonly Guid EnvironmentId = Guid.NewGuid();
    private static readonly string SubjectNodeId = ResourceNode.BuildNodeId(EnvironmentId, ResourceType.Subject, "orders.create");

    [Fact]
    public async Task ResolveNodesAsync_WhenSubjectIsListed_ShouldReturnItWithItsSubscriptions()
    {
        var source = new CoreNatsRelationshipSource(new FakeCoreNatsAdapter([new NatsSubjectInfo("orders.create", 2)]));

        var node = (await source.ResolveNodesAsync([SubjectNodeId], EnvironmentId, CancellationToken.None)).ShouldHaveSingleItem();

        node.Status.ShouldBe(ResourceHealthStatus.Healthy);
        node.Metadata["subscriptions"].ShouldBe("2");
    }

    [Fact]
    public async Task ResolveNodesAsync_WhenSubjectIsNotListed_ShouldReturnItWithUnknownStatus()
    {
        var source = new CoreNatsRelationshipSource(new FakeCoreNatsAdapter([]));

        var node = (await source.ResolveNodesAsync([SubjectNodeId], EnvironmentId, CancellationToken.None)).ShouldHaveSingleItem();

        node.DisplayName.ShouldBe("orders.create");
        node.Status.ShouldBe(ResourceHealthStatus.Unknown);
        node.Metadata.ShouldNotContainKey("subscriptions");
    }

    [Fact]
    public async Task ProjectAsync_ForServiceWhenSubjectsAreNotListed_ShouldStillLinkItsSubjects()
    {
        var projection = new RelationshipProjectionService(
            [new ServicesRelationshipSource(new FakeServiceAdapter()), new CoreNatsRelationshipSource(new FakeCoreNatsAdapter([]))],
            NullLogger<RelationshipProjectionService>.Instance);
        var focal = new FocalResource(EnvironmentId, ResourceType.Service, "orders-api", "orders-api", null);

        var map = await projection.ProjectAsync(focal, MapFilter.Default, CancellationToken.None);

        map.Edges.ShouldHaveSingleItem().TargetNodeId.ShouldBe(SubjectNodeId);
        map.Nodes.ShouldContain(node => node.NodeId == SubjectNodeId);
        map.OmittedCounts.FilteredEdges.ShouldBe(0);
    }

    private sealed class FakeServiceAdapter : IServiceDiscoveryAdapter
    {
        private static readonly ServiceInfo Service =
            new("orders-api", "instance-1", "1.0.0", string.Empty, [new ServiceEndpoint("create", "orders.create", "q")], null);

        public Task<IReadOnlyList<ServiceInfo>> DiscoverServicesAsync(Guid environmentId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<ServiceInfo>>([Service]);

        public Task<ServiceInfo?> GetServiceAsync(Guid environmentId, string serviceName, CancellationToken cancellationToken = default) =>
            Task.FromResult<ServiceInfo?>(Service);

        public Task<string> TestServiceRequestAsync(Guid environmentId, string subject, string? payload, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    private sealed class FakeCoreNatsAdapter(IReadOnlyList<NatsSubjectInfo> subjects) : ICoreNatsAdapter
    {
        public Task<NatsServerInfo?> GetServerInfoAsync(Guid environmentId, CancellationToken cancellationToken = default) =>
            Task.FromResult<NatsServerInfo?>(null);

        public Task<ListSubjectsResult> ListSubjectsAsync(Guid environmentId, CancellationToken cancellationToken = default) =>
            Task.FromResult(new ListSubjectsResult(subjects, IsMonitoringAvailable: subjects.Count > 0));

        public Task<IReadOnlyList<NatsClientInfo>> ListClientsAsync(Guid environmentId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<NatsClientInfo>>([]);

        public Task PublishAsync(Guid environmentId, string subject, byte[] data, IReadOnlyDictionary<string, string>? headers = null,
            string? replyTo = null, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public IAsyncEnumerable<NatsLiveMessage> SubscribeAsync(Guid environmentId, string subject, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }
}
