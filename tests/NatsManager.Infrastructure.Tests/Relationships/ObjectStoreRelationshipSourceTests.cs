using Microsoft.Extensions.Logging.Abstractions;
using NatsManager.Application.Modules.ObjectStore.Models;
using NatsManager.Application.Modules.ObjectStore.Ports;
using NatsManager.Application.Modules.Relationships.Models;
using NatsManager.Domain.Modules.Common.Errors;
using NatsManager.Infrastructure.Relationships;
using NatsManager.Infrastructure.Relationships.Sources;
using Shouldly;

namespace NatsManager.Infrastructure.Tests.Relationships;

public sealed class ObjectStoreRelationshipSourceTests
{
    [Fact]
    public async Task ResolveNodesAsync_WhenObjectExists_ShouldReturnObjectNode()
    {
        var environmentId = Guid.NewGuid();
        var adapter = new FakeObjectStoreAdapter
        {
            Buckets = [new ObjectBucketInfo("qa-objects", 1, 18, "QA bucket")],
            ObjectsByBucket = new Dictionary<string, IReadOnlyList<ObjectInfo>>
            {
                ["qa-objects"] = [new ObjectInfo("qa-object.txt", 18, null, "text/plain", DateTimeOffset.UtcNow, 1, "digest")],
            },
        };
        var source = new ObjectStoreRelationshipSource(adapter);
        var nodeId = ResourceNode.BuildNodeId(environmentId, ResourceType.ObjectStoreObject, "qa-objects/qa-object.txt");

        var nodes = await source.ResolveNodesAsync([nodeId], environmentId, CancellationToken.None);

        var node = nodes.ShouldHaveSingleItem();
        node.NodeId.ShouldBe(nodeId);
        node.ResourceType.ShouldBe(ResourceType.ObjectStoreObject);
        node.ResourceId.ShouldBe("qa-objects/qa-object.txt");
        node.DisplayName.ShouldBe("qa-object.txt");
    }

    [Fact]
    public async Task GetEdgesForAsync_WhenBucketDoesNotExist_ShouldReturnNoEdges()
    {
        var focal = new FocalResource(Guid.NewGuid(), ResourceType.ObjectBucket, "missing", "missing", null);
        var source = new ObjectStoreRelationshipSource(new FakeObjectStoreAdapter());

        var edges = await source.GetEdgesForAsync(focal, MapFilter.Default, TestContext.Current.CancellationToken);

        edges.ShouldBeEmpty();
    }

    [Fact]
    public async Task ProjectAsync_WhenOneObjectReadFails_ShouldKeepSiblingLinksAndMarkOnlyThatObjectUnavailable()
    {
        var focal = new FocalResource(Guid.NewGuid(), ResourceType.ObjectBucket, "orders", "orders", null);
        var first = new ObjectInfo("first", 12, null, null, null, 1, null);
        var adapter = new FakeObjectStoreAdapter
        {
            Buckets = [new ObjectBucketInfo("orders", 3, 36, null)],
            ObjectsByBucket = new Dictionary<string, IReadOnlyList<ObjectInfo>>
            {
                ["orders"] = [first, first with { Name = "offline" }, first with { Name = "last" }],
            },
            UnavailableObject = "offline",
        };
        var projection = new RelationshipProjectionService(
            [new ObjectStoreRelationshipSource(adapter)], NullLogger<RelationshipProjectionService>.Instance);

        var map = await projection.ProjectAsync(focal, MapFilter.Default, TestContext.Current.CancellationToken);

        var children = map.Nodes.Where(node => node.ResourceType == ResourceType.ObjectStoreObject)
            .ToDictionary(node => node.ResourceId);
        children.Keys.Order().ShouldBe(["orders/first", "orders/last", "orders/offline"]);
        children["orders/first"].Status.ShouldBe(ResourceHealthStatus.Healthy);
        children["orders/last"].Status.ShouldBe(ResourceHealthStatus.Healthy);
        children["orders/offline"].Status.ShouldBe(ResourceHealthStatus.Unavailable);
        children["orders/offline"].Freshness.ShouldBe(RelationshipFreshness.Unavailable);
        map.Edges.Where(edge => edge.RelationshipType == RelationshipType.Contains)
            .Select(edge => edge.TargetNodeId).Order().ShouldBe(children.Values.Select(node => node.NodeId).Order());
    }

    internal sealed class FakeObjectStoreAdapter : IObjectStoreAdapter
    {
        public string? UnavailableObject { get; init; }
        public IReadOnlyList<ObjectBucketInfo> Buckets { get; init; } = [];
        public IReadOnlyDictionary<string, IReadOnlyList<ObjectInfo>> ObjectsByBucket { get; init; } =
            new Dictionary<string, IReadOnlyList<ObjectInfo>>();

        public Task<IReadOnlyList<ObjectBucketInfo>> ListBucketsAsync(Guid environmentId, CancellationToken cancellationToken = default) =>
            Task.FromResult(Buckets);

        public Task<ObjectBucketInfo?> GetBucketAsync(Guid environmentId, string bucketName, CancellationToken cancellationToken = default) =>
            Task.FromResult(Buckets.SingleOrDefault(bucket => bucket.BucketName == bucketName));

        public Task CreateBucketAsync(Guid environmentId, string bucketName, string? description, long? maxBucketSize, long? maxChunkSize, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task DeleteBucketAsync(Guid environmentId, string bucketName, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task<IReadOnlyList<ObjectInfo>?> ListObjectsAsync(Guid environmentId, string bucketName, CancellationToken cancellationToken = default) =>
            Task.FromResult(ObjectsByBucket.GetValueOrDefault(bucketName) ?? (Buckets.Any(bucket => bucket.BucketName == bucketName) ? [] : null));

        public Task<ObjectInfo?> GetObjectInfoAsync(Guid environmentId, string bucketName, string objectName, CancellationToken cancellationToken = default) =>
            objectName == UnavailableObject
                ? throw new ConnectionException(environmentId.ToString(), "Metadata unavailable.")
                : Task.FromResult(ObjectsByBucket.TryGetValue(bucketName, out var objects)
                    ? objects.SingleOrDefault(obj => obj.Name == objectName)
                    : null);

        public Task<byte[]?> DownloadObjectAsync(Guid environmentId, string bucketName, string objectName, CancellationToken cancellationToken = default) =>
            Task.FromResult<byte[]?>(Array.Empty<byte>());

        public Task<bool> UploadObjectAsync(Guid environmentId, string bucketName, string objectName, byte[] data, string? contentType, CancellationToken cancellationToken = default) =>
            Task.FromResult(true);

        public Task<bool> DeleteObjectAsync(Guid environmentId, string bucketName, string objectName, CancellationToken cancellationToken = default) =>
            Task.FromResult(true);
    }
}
