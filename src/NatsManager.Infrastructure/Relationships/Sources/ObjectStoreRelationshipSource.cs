using NatsManager.Application.Modules.ObjectStore.Models;
using NatsManager.Application.Modules.ObjectStore.Ports;
using NatsManager.Application.Modules.Relationships.Models;
using NatsManager.Application.Modules.Relationships.Ports;
using NatsManager.Domain.Modules.Common.Errors;

namespace NatsManager.Infrastructure.Relationships.Sources;

/// <summary>Object Store relationship source: bucket→backing stream, bucket→objects.</summary>
public sealed class ObjectStoreRelationshipSource(IObjectStoreAdapter objectStoreAdapter) : IRelationshipSource
{
    public RelationshipSourceModule SourceModule => RelationshipSourceModule.ObjectStore;

    public async Task<IReadOnlyList<RelationshipEdge>> GetEdgesForAsync(
        FocalResource focal, MapFilter filters, CancellationToken ct)
    {
        var edges = new List<RelationshipEdge>();

        if (focal.ResourceType == ResourceType.ObjectBucket)
        {
            var bucketNodeId = ResourceNode.BuildNodeId(focal.EnvironmentId, ResourceType.ObjectBucket, focal.ResourceId);

            // Bucket → backing JetStream stream (OBJ_{name})
            var backingStreamName = $"OBJ_{focal.ResourceId}";
            var streamNodeId = ResourceNode.BuildNodeId(focal.EnvironmentId, ResourceType.Stream, backingStreamName);
            var evidence = new RelationshipEvidence(
                SourceModule: RelationshipSourceModule.ObjectStore,
                EvidenceType: "ObjectBucketBackingStream",
                ObservedAt: DateTimeOffset.UtcNow,
                Freshness: RelationshipFreshness.Live,
                Summary: $"Object bucket {focal.ResourceId} is backed by JetStream stream {backingStreamName}",
                SafeFields: new Dictionary<string, string> { ["bucket"] = focal.ResourceId, ["stream"] = backingStreamName });

            edges.Add(RelationshipEdge.ObservedHealthy(
                focal.EnvironmentId, bucketNodeId, streamNodeId,
                RelationshipType.BackedByStream, RelationshipDirection.Outbound, evidence));

            // Bucket → objects (sampled)
            var objects = await objectStoreAdapter.ListObjectsAsync(focal.EnvironmentId, focal.ResourceId, ct);
            if (objects is null) return [];

            foreach (var objectName in objects.Take(20).Select(obj => obj.Name))
            {
                var objectNodeId = ResourceNode.BuildNodeId(focal.EnvironmentId, ResourceType.ObjectStoreObject, $"{focal.ResourceId}/{objectName}");
                var objEvidence = new RelationshipEvidence(
                    SourceModule: RelationshipSourceModule.ObjectStore,
                    EvidenceType: "ObjectInBucket",
                    ObservedAt: DateTimeOffset.UtcNow,
                    Freshness: RelationshipFreshness.Live,
                    Summary: $"Object {objectName} exists in bucket {focal.ResourceId}",
                    SafeFields: new Dictionary<string, string> { ["bucket"] = focal.ResourceId, ["object"] = objectName });

                edges.Add(RelationshipEdge.ObservedHealthy(
                    focal.EnvironmentId, bucketNodeId, objectNodeId,
                    RelationshipType.Contains, RelationshipDirection.Outbound, objEvidence));
            }
        }

        return edges;
    }

    public async Task<IReadOnlyList<ResourceNode>> ResolveNodesAsync(
        IEnumerable<string> nodeIds, Guid environmentId, CancellationToken ct)
    {
        var nodes = new List<ResourceNode>();
        var buckets = await objectStoreAdapter.ListBucketsAsync(environmentId, ct);
        var bucketMap = buckets.ToDictionary(b => b.BucketName);

        foreach (var nodeId in nodeIds)
        {
            var parts = nodeId.Split(':', 3);
            if (parts.Length != 3) continue;

            if (parts[1] == "objectbucket" && bucketMap.TryGetValue(parts[2], out var bucket))
            {
                nodes.Add(new ResourceNode(
                    NodeId: nodeId,
                    EnvironmentId: environmentId,
                    ResourceType: ResourceType.ObjectBucket,
                    ResourceId: parts[2],
                    DisplayName: bucket.BucketName,
                    Status: ResourceHealthStatus.Healthy,
                    Freshness: RelationshipFreshness.Live,
                    IsFocal: false,
                    DetailRoute: null,
                    Metadata: new Dictionary<string, string>()));
            }
            else if (parts[1] == "objectstoreobject")
            {
                var objectParts = parts[2].Split('/', 2);
                if (objectParts.Length != 2 || !bucketMap.ContainsKey(objectParts[0]))
                    continue;

                var node = await ResolveObjectAsync(environmentId, nodeId, parts[2], objectParts[0], objectParts[1], ct);
                if (node is not null)
                    nodes.Add(node);
            }
        }

        return nodes;
    }

    private async Task<ResourceNode?> ResolveObjectAsync(
        Guid environmentId, string nodeId, string resourceId, string bucket, string name, CancellationToken ct)
    {
        ObjectInfo? obj;
        try
        {
            obj = await objectStoreAdapter.GetObjectInfoAsync(environmentId, bucket, name, ct);
        }
        catch (ConnectionException)
        {
            // The bucket listing established membership even if this metadata read failed.
            return new ResourceNode(
                nodeId, environmentId, ResourceType.ObjectStoreObject, resourceId, name,
                ResourceHealthStatus.Unavailable, RelationshipFreshness.Unavailable,
                IsFocal: false, DetailRoute: null, Metadata: new Dictionary<string, string>());
        }

        return obj is null
            ? null
            : new ResourceNode(
                NodeId: nodeId,
                EnvironmentId: environmentId,
                ResourceType: ResourceType.ObjectStoreObject,
                ResourceId: resourceId,
                DisplayName: obj.Name,
                Status: ResourceHealthStatus.Healthy,
                Freshness: RelationshipFreshness.Live,
                IsFocal: false,
                DetailRoute: $"/objectstore/buckets/{Uri.EscapeDataString(bucket)}/objects/{Uri.EscapeDataString(name)}",
                Metadata: new Dictionary<string, string>
                {
                    ["bucket"] = bucket,
                    ["size"] = obj.Size.ToString(System.Globalization.CultureInfo.InvariantCulture),
                    ["chunks"] = obj.Chunks.ToString(System.Globalization.CultureInfo.InvariantCulture),
                });
    }
}
