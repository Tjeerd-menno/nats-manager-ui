using NatsManager.Application.Modules.Relationships.Models;
using NatsManager.Application.Modules.Services.Models;
using NatsManager.Application.Modules.Services.Ports;
using NatsManager.Infrastructure.Relationships.Sources;
using Shouldly;

namespace NatsManager.Infrastructure.Tests.Relationships;

public sealed class ServicesRelationshipSourceTests
{
    private static readonly Guid EnvironmentId = Guid.NewGuid();
    private readonly IServiceDiscoveryAdapter _adapter = new TwoInstanceAdapter();

    [Fact]
    public async Task ResolveNodesAsync_WithSeveralInstancesOfAService_ShouldReturnOneNode()
    {
        var nodeId = ResourceNode.BuildNodeId(EnvironmentId, ResourceType.Service, "orders-api");

        var nodes = await new ServicesRelationshipSource(_adapter)
            .ResolveNodesAsync([nodeId], EnvironmentId, TestContext.Current.CancellationToken);

        nodes.ShouldHaveSingleItem().DisplayName.ShouldBe("orders-api");
    }

    [Fact]
    public async Task GetEdgesForAsync_WithSeveralInstancesOnASubject_ShouldReturnOneEdge()
    {
        var focal = new FocalResource(EnvironmentId, ResourceType.Subject, "orders.create", "orders.create", null);

        var edges = await new ServicesRelationshipSource(_adapter)
            .GetEdgesForAsync(focal, new MapFilter(), TestContext.Current.CancellationToken);

        var edge = edges.ShouldHaveSingleItem();
        edge.EnvironmentId.ShouldBe(EnvironmentId);
        edge.SourceNodeId.ShouldBe($"{EnvironmentId}:service:orders-api");
        edge.TargetNodeId.ShouldBe($"{EnvironmentId}:subject:orders.create");
        edge.EdgeId.ShouldBe($"{edge.SourceNodeId}__UsesSubject__{edge.TargetNodeId}__Services");
        edge.RelationshipType.ShouldBe(RelationshipType.UsesSubject);
        edge.Direction.ShouldBe(RelationshipDirection.Inbound);
        edge.ObservationKind.ShouldBe(ObservationKind.Observed);
        edge.Confidence.ShouldBe(RelationshipConfidence.High);
        edge.Freshness.ShouldBe(RelationshipFreshness.Live);
        edge.Status.ShouldBe(ResourceHealthStatus.Healthy);

        var evidence = edge.Evidence.ShouldHaveSingleItem();
        evidence.SourceModule.ShouldBe(RelationshipSourceModule.Services);
        evidence.EvidenceType.ShouldBe("ServiceEndpointSubject");
        evidence.ObservedAt.ShouldNotBeNull();
        evidence.SafeFields["subject"].ShouldBe("orders.create");
    }

    private static ServiceInfo Instance(string id) =>
        new("orders-api", id, "1.0.0", string.Empty, [new ServiceEndpoint("create", "orders.create", "q")], null);

    private sealed class TwoInstanceAdapter : IServiceDiscoveryAdapter
    {
        public Task<IReadOnlyList<ServiceInfo>> DiscoverServicesAsync(Guid environmentId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<ServiceInfo>>([Instance("instance-1"), Instance("instance-2")]);

        public Task<ServiceInfo?> GetServiceAsync(Guid environmentId, string serviceName, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<string> TestServiceRequestAsync(Guid environmentId, string subject, string? payload, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }
}
