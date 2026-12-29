using NatsManager.Application.Modules.JetStream.Ports;
using NatsManager.Application.Modules.Relationships.Models;
using NatsManager.Application.Modules.Relationships.Ports;

namespace NatsManager.Infrastructure.Relationships.Sources;

/// <summary>
/// Provides relationship edges from JetStream: stream→consumer (Contains),
/// stream→subject (UsesSubject), consumer→stream (BackedByStream).
/// Consumes existing IJetStreamAdapter — does not duplicate ownership.
/// </summary>
public sealed class JetStreamRelationshipSource(IJetStreamAdapter jetStreamAdapter) : IRelationshipSource
{
    private const string StreamKey = "stream";

    public RelationshipSourceModule SourceModule => RelationshipSourceModule.JetStream;

    public async Task<IReadOnlyList<RelationshipEdge>> GetEdgesForAsync(
        FocalResource focal,
        MapFilter filters,
        CancellationToken ct)
    {
        var edges = new List<RelationshipEdge>();

        if (focal.ResourceType == ResourceType.Stream)
        {
            // Stream → consumers
            var consumers = await jetStreamAdapter.ListConsumersAsync(focal.EnvironmentId, focal.ResourceId, ct);
            foreach (var consumerName in consumers.Select(consumer => consumer.Name))
            {
                var streamNodeId = ResourceNode.BuildNodeId(focal.EnvironmentId, ResourceType.Stream, focal.ResourceId);
                var consumerNodeId = ResourceNode.BuildNodeId(focal.EnvironmentId, ResourceType.Consumer, $"{focal.ResourceId}/{consumerName}");
                var evidence = new RelationshipEvidence(
                    SourceModule: RelationshipSourceModule.JetStream,
                    EvidenceType: "ConsumerParent",
                    ObservedAt: DateTimeOffset.UtcNow,
                    Freshness: RelationshipFreshness.Live,
                    Summary: $"Consumer {consumerName} belongs to stream {focal.ResourceId}",
                    SafeFields: new Dictionary<string, string> { [StreamKey] = focal.ResourceId, ["consumer"] = consumerName });

                edges.Add(RelationshipEdge.ObservedHealthy(
                    focal.EnvironmentId, streamNodeId, consumerNodeId,
                    RelationshipType.Contains, RelationshipDirection.Outbound, evidence));
            }

            // Stream → subjects
            var streamConfig = await jetStreamAdapter.GetStreamConfigAsync(focal.EnvironmentId, focal.ResourceId, ct);
            if (streamConfig?.Subjects != null)
            {
                foreach (var subject in streamConfig.Subjects)
                {
                    var streamNodeId = ResourceNode.BuildNodeId(focal.EnvironmentId, ResourceType.Stream, focal.ResourceId);
                    var subjectNodeId = ResourceNode.BuildNodeId(focal.EnvironmentId, ResourceType.Subject, subject);
                    var evidence = new RelationshipEvidence(
                        SourceModule: RelationshipSourceModule.JetStream,
                        EvidenceType: "StreamSubject",
                        ObservedAt: DateTimeOffset.UtcNow,
                        Freshness: RelationshipFreshness.Live,
                        Summary: $"Stream {focal.ResourceId} captures subject {subject}",
                        SafeFields: new Dictionary<string, string> { [StreamKey] = focal.ResourceId, ["subject"] = subject });

                    edges.Add(RelationshipEdge.ObservedHealthy(
                        focal.EnvironmentId, streamNodeId, subjectNodeId,
                        RelationshipType.UsesSubject, RelationshipDirection.Inbound, evidence));
                }
            }
        }
        else if (focal.ResourceType == ResourceType.Consumer)
        {
            // Consumer → backing stream
            var parts = focal.ResourceId.Split('/', 2);
            if (parts.Length == 2)
            {
                var streamName = parts[0];
                var consumerNodeId = ResourceNode.BuildNodeId(focal.EnvironmentId, ResourceType.Consumer, focal.ResourceId);
                var streamNodeId = ResourceNode.BuildNodeId(focal.EnvironmentId, ResourceType.Stream, streamName);
                var evidence = new RelationshipEvidence(
                    SourceModule: RelationshipSourceModule.JetStream,
                    EvidenceType: "ConsumerParent",
                    ObservedAt: DateTimeOffset.UtcNow,
                    Freshness: RelationshipFreshness.Live,
                    Summary: $"Consumer {parts[1]} is backed by stream {streamName}",
                    SafeFields: new Dictionary<string, string> { [StreamKey] = streamName, ["consumer"] = parts[1] });

                edges.Add(RelationshipEdge.ObservedHealthy(
                    focal.EnvironmentId, consumerNodeId, streamNodeId,
                    RelationshipType.BackedByStream, RelationshipDirection.Outbound, evidence));
            }
        }

        return edges;
    }

    public async Task<IReadOnlyList<ResourceNode>> ResolveNodesAsync(
        IEnumerable<string> nodeIds,
        Guid environmentId,
        CancellationToken ct)
    {
        var nodes = new List<ResourceNode>();

        foreach (var nodeId in nodeIds)
        {
            var parts = nodeId.Split(':', 3);
            if (parts.Length != 3) continue;

            ResourceType type;
            string displayName;
            if (parts[1] == StreamKey)
            {
                // The ordinary stream listing excludes KV and Object Store backing streams.
                var stream = await jetStreamAdapter.GetStreamAsync(environmentId, parts[2], ct);
                if (stream is null) continue;
                type = ResourceType.Stream;
                displayName = stream.Name;
            }
            else if (parts[1] == "consumer" && parts[2].Split('/', 2) is [var streamName, var consumerName])
            {
                var consumer = await jetStreamAdapter.GetConsumerAsync(environmentId, streamName, consumerName, ct);
                if (consumer is null) continue;
                type = ResourceType.Consumer;
                displayName = consumer.Name;
            }
            else
            {
                continue;
            }

            nodes.Add(new ResourceNode(
                NodeId: nodeId,
                EnvironmentId: environmentId,
                ResourceType: type,
                ResourceId: parts[2],
                DisplayName: displayName,
                Status: ResourceHealthStatus.Healthy,
                Freshness: RelationshipFreshness.Live,
                IsFocal: false,
                DetailRoute: null,
                Metadata: new Dictionary<string, string>()));
        }

        return nodes;
    }
}
