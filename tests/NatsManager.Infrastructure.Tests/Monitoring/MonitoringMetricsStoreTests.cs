using Microsoft.Extensions.Options;
using NatsManager.Application.Modules.Monitoring;
using NatsManager.Application.Modules.Monitoring.Models;
using NatsManager.Infrastructure.Monitoring;
using NatsManager.Infrastructure.Monitoring.ClusterObservability;
using NatsManager.Infrastructure.Nats;
using Shouldly;

namespace NatsManager.Infrastructure.Tests.Monitoring;

public sealed class MonitoringMetricsStoreTests
{
    [Fact]
    public void AddSnapshot_WhenCapacityExceeded_ShouldKeepLatestSnapshotsInOrder()
    {
        var store = new MonitoringMetricsStore(Options.Create(new MonitoringOptions
        {
            MaxSnapshotsPerEnvironment = 2
        }));
        var environmentId = Guid.NewGuid();
        var first = CreateSnapshot(environmentId, 1);
        var second = CreateSnapshot(environmentId, 2);
        var third = CreateSnapshot(environmentId, 3);

        store.AddSnapshot(first);
        store.AddSnapshot(second);
        store.AddSnapshot(third);

        var history = store.GetHistory(environmentId);
        history.Count.ShouldBe(2);
        history[0].Timestamp.ShouldBe(second.Timestamp);
        history[1].Timestamp.ShouldBe(third.Timestamp);
        store.GetLatest(environmentId)!.Timestamp.ShouldBe(third.Timestamp);
    }

    [Fact]
    public void StoreObservation_ShouldApplyItsOwnLimitAndIsolateEnvironments()
    {
        var store = new ClusterObservationStore(Options.Create(new MonitoringOptions { MaxRetainedObservations = 1 }));
        var first = NatsMonitoringStateFactory.CreateUnavailableClusterObservation(Guid.NewGuid());
        var other = NatsMonitoringStateFactory.CreateUnavailableClusterObservation(Guid.NewGuid());
        var latest = first with { ObservedAt = first.ObservedAt.AddSeconds(1) };

        store.StoreObservation(first);
        store.StoreObservation(other);
        store.StoreObservation(latest);

        store.GetRetained(first.EnvironmentId).ShouldHaveSingleItem().ShouldBe(latest);
        store.EvictEnvironment(first.EnvironmentId);
        store.GetLatest(first.EnvironmentId).ShouldBeNull();
        store.GetLatest(other.EnvironmentId).ShouldBe(other);
    }

    private static MonitoringSnapshot CreateSnapshot(Guid environmentId, int offsetSeconds) =>
        new(
            environmentId,
            DateTimeOffset.UtcNow.AddSeconds(offsetSeconds),
            new ServerMetrics("", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
            null,
            MonitoringStatus.Ok,
            MonitoringStatus.Ok);
}
