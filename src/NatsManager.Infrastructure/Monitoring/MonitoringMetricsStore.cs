using System.Collections.Concurrent;
using Microsoft.Extensions.Options;
using NatsManager.Application.Modules.Environments.Ports;
using NatsManager.Application.Modules.Monitoring;
using NatsManager.Application.Modules.Monitoring.Models;
using NatsManager.Application.Modules.Monitoring.Ports;

namespace NatsManager.Infrastructure.Monitoring;

public sealed class MonitoringMetricsStore(IOptions<MonitoringOptions> options)
    : IMonitoringMetricsStore, IEnvironmentScopedStore
{
    private readonly ConcurrentDictionary<Guid, EnvironmentHistory<MonitoringSnapshot>> _store = new();

    public void AddSnapshot(MonitoringSnapshot snapshot)
    {
        var buffer = _store.GetOrAdd(snapshot.EnvironmentId,
            _ => new EnvironmentHistory<MonitoringSnapshot>(options.Value.MaxSnapshotsPerEnvironment));
        buffer.Add(snapshot);
    }

    public IReadOnlyList<MonitoringSnapshot> GetHistory(Guid environmentId) =>
        _store.TryGetValue(environmentId, out var buffer)
            ? buffer.GetAll()
            : [];

    public MonitoringSnapshot? GetLatest(Guid environmentId) =>
        _store.TryGetValue(environmentId, out var buffer) ? buffer.GetLatest() : null;

    public void EvictEnvironment(Guid environmentId) => _store.TryRemove(environmentId, out _);
}

internal sealed class EnvironmentHistory<T>(int maxCapacity) where T : class
{
    private readonly Queue<T> _queue = new();
    private readonly Lock _lock = new();
    private T? _latest;

    public void Add(T item)
    {
        lock (_lock)
        {
            while (_queue.Count >= maxCapacity)
                _queue.Dequeue();
            _queue.Enqueue(item);
            _latest = item;
        }
    }

    public IReadOnlyList<T> GetAll()
    {
        lock (_lock)
            return [.. _queue];
    }

    public T? GetLatest()
    {
        lock (_lock)
            return _latest;
    }
}
