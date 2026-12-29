using Microsoft.Extensions.Logging.Abstractions;
using NatsManager.Application.Modules.JetStream.Models;
using NatsManager.Application.Modules.JetStream.Ports;
using NatsManager.Application.Modules.KeyValue.Models;
using NatsManager.Application.Modules.ObjectStore.Models;
using NatsManager.Application.Modules.Relationships.Models;
using NatsManager.Application.Modules.Relationships.Queries;
using NatsManager.Infrastructure.Relationships;
using NatsManager.Infrastructure.Relationships.Sources;
using Shouldly;

namespace NatsManager.Infrastructure.Tests.Relationships;

public sealed class BucketRelationshipMapTests
{
    [Theory]
    [InlineData(ResourceType.KvBucket, "KV_orders")]
    [InlineData(ResourceType.ObjectBucket, "OBJ_orders")]
    public async Task HandleAsync_WhenBackingStreamIsHiddenFromListing_ShouldKeepLink(ResourceType type, string streamName)
    {
        var environmentId = Guid.NewGuid();
        var kv = new KeyValueRelationshipSourceTests.FakeKvStoreAdapter
        {
            Buckets = [new KvBucketInfo("orders", 1, -1, -1, null, 0, 0)],
        };
        var objects = new ObjectStoreRelationshipSourceTests.FakeObjectStoreAdapter
        {
            Buckets = [new ObjectBucketInfo("orders", 0, 0, null)],
        };
        var streams = new FakeJetStreamAdapter(environmentId, streamName);
        var handler = new GetRelationshipMapQueryHandler(
            new FocalResourceResolver(streams, kv, objects, null!, null!),
            new RelationshipProjectionService(
                [new KeyValueRelationshipSource(kv), new ObjectStoreRelationshipSource(objects), new JetStreamRelationshipSource(streams)],
                NullLogger<RelationshipProjectionService>.Instance));

        var result = await handler.HandleAsync(new GetRelationshipMapQuery(environmentId, type, "orders", MapFilter.Default),
            TestContext.Current.CancellationToken);

        var map = result.Map.ShouldNotBeNull();
        var edge = map.Edges.ShouldHaveSingleItem();
        var module = type == ResourceType.KvBucket ? RelationshipSourceModule.KeyValue : RelationshipSourceModule.ObjectStore;
        edge.EdgeId.ShouldBe($"{edge.SourceNodeId}__BackedByStream__{edge.TargetNodeId}__{module}");
        edge.Direction.ShouldBe(RelationshipDirection.Outbound);
        edge.Evidence.ShouldHaveSingleItem().SafeFields["stream"].ShouldBe(streamName);
        edge.RelationshipType.ShouldBe(RelationshipType.BackedByStream);
        edge.TargetNodeId.ShouldBe(ResourceNode.BuildNodeId(environmentId, ResourceType.Stream, streamName));
        map.Nodes.Single(node => node.NodeId == edge.TargetNodeId).DisplayName.ShouldBe(streamName);
        map.OmittedCounts.FilteredEdges.ShouldBe(0);
    }

    private sealed class FakeJetStreamAdapter(Guid expectedEnvironment, string backingStream) : IJetStreamAdapter
    {
        public Task<IReadOnlyList<StreamInfo>> ListStreamsAsync(Guid environmentId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<StreamInfo>>([]);

        public Task<StreamInfo?> GetStreamAsync(Guid environmentId, string streamName, CancellationToken cancellationToken = default) =>
            Task.FromResult<StreamInfo?>(environmentId == expectedEnvironment && streamName == backingStream
                ? new StreamInfo(streamName, "", [], "Limits", "File", 0, 0, 0, DateTimeOffset.UtcNow, new StreamState(0, 0, null, null, 0, 0))
                : null);

        public Task<StreamConfig?> GetStreamConfigAsync(Guid environmentId, string streamName, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<ConsumerInfo>> ListConsumersAsync(Guid environmentId, string streamName, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<ConsumerInfo?> GetConsumerAsync(Guid environmentId, string streamName, string consumerName, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<StreamMessage>> GetStreamMessagesAsync(Guid environmentId, string streamName, long? startSequence, int count, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }
}
