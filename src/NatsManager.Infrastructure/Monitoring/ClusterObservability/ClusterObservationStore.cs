using System.Collections.Concurrent;
using Microsoft.Extensions.Options;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Application.Modules.Monitoring;
using NatsManager.Application.Modules.Monitoring.Models.ClusterObservability;
using NatsManager.Application.Modules.Monitoring.Ports.ClusterObservability;

namespace NatsManager.Infrastructure.Monitoring.ClusterObservability;

/// <summary>
/// In-memory store for cluster observations with a bounded ring buffer per environment.
/// Freshness transitions are managed here per the data-model state machine.
/// No payload, JWT, or credential data is retained.
/// </summary>
public sealed class ClusterObservationStore(IOptions<MonitoringOptions> options)
    : IClusterObservationStore, IEnvironmentScopedStore
{
    private readonly ConcurrentDictionary<Guid, EnvironmentHistory<ClusterObservation>> _store = new();

    public ClusterObservation? GetLatest(Guid environmentId)
    {
        if (!_store.TryGetValue(environmentId, out var buffer) || buffer.GetLatest() is not { } latest)
            return null;

        if (latest.Freshness is not (ObservationFreshness.Live or ObservationFreshness.Partial)
            || ClusterHealthDerivation.DeriveServerFreshness(latest.ObservedAt, DateTimeOffset.UtcNow,
                options.Value.StaleThresholdSeconds) != ObservationFreshness.Stale)
        {
            return latest;
        }

        var warnings = latest.Warnings.ToList();
        var servers = latest.Servers.Select(server =>
        {
            if (server.Freshness is ObservationFreshness.Unavailable or ObservationFreshness.Stale)
                return server;

            warnings.Add(ClusterWarning.StaleServer(server.ServerId));
            return server with
            {
                Freshness = ObservationFreshness.Stale,
                Status = ServerStatus.Stale,
                MetricStates = [.. server.MetricStates.Select(state =>
                    state == MetricState.Unavailable ? state : MetricState.Stale)]
            };
        }).ToList();

        return latest with
        {
            Freshness = ObservationFreshness.Stale,
            Status = ClusterHealthDerivation.DeriveClusterStatus(servers),
            DegradedServerCount = servers.Count(s => s.Status is ServerStatus.Warning or ServerStatus.Stale or ServerStatus.Unavailable),
            Servers = servers,
            Warnings = warnings,
            Topology = [.. latest.Topology.Select(edge => edge.Freshness == ObservationFreshness.Unavailable
                ? edge
                : edge with { Freshness = ObservationFreshness.Stale, Status = RelationshipStatus.Stale })]
        };
    }

    public void StoreObservation(ClusterObservation observation)
    {
        var buffer = _store.GetOrAdd(observation.EnvironmentId,
            _ => new EnvironmentHistory<ClusterObservation>(options.Value.MaxRetainedObservations));
        buffer.Add(observation);
    }

    public IReadOnlyList<ClusterObservation> GetRetained(Guid environmentId) =>
        _store.TryGetValue(environmentId, out var buffer)
            ? buffer.GetAll()
            : [];

    public void EvictEnvironment(Guid environmentId) => _store.TryRemove(environmentId, out _);
}
