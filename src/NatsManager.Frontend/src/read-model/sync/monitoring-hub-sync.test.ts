import { monitoringEnvironmentStateCollection, monitoringSnapshotsCollection } from '../collections';
import type { MonitoringSnapshot } from '../../features/monitoring/types';
import {
  toMonitoringSnapshot, toMonitoringSnapshotRecord, writeMonitoringHistory,
  writeMonitoringSnapshot, writeMonitoringState,
} from './monitoring-hub-sync';

describe('monitoring read-model sync', () => {
  beforeEach(() => {
    clearMonitoringCollections();
  });

  it('round-trips JetStream metrics and distinguishes disabled JetStream from missing counters', () => {
    const snapshot = createSnapshot({
      jetStream: { streamCount: 2, consumerCount: 5, totalMessages: 11, totalBytes: 123 },
    });
    const record = toMonitoringSnapshotRecord(snapshot, 'Connected');
    expect(toMonitoringSnapshot(record)).toEqual(snapshot);

    const missing = toMonitoringSnapshotRecord(createSnapshot(), 'Disconnected');
    expect(toMonitoringSnapshot(missing).jetStream).toBeNull();
    expect(toMonitoringSnapshot({
      ...missing, jetStreamEnabled: true, serverVersion: null, uptimeSeconds: null,
      memoryBytes: null, healthStatus: 'Unknown',
    })).toMatchObject({
      jetStream: { streamCount: 0, consumerCount: 0, totalMessages: 0, totalBytes: 0 },
      server: { version: '', uptimeSeconds: 0, memoryBytes: 0 },
      healthStatus: 'Unavailable',
    });
  });

  it('retains the last good sample on disconnect and clears stale state on recovery', () => {
    const sample = createSnapshot();
    writeMonitoringHistory('env-1', [sample]);
    writeMonitoringState('env-1', 'Disconnected', 'Connection lost', false);
    expect(monitoringEnvironmentStateCollection.get('env-1')).toMatchObject({
      connectionStatus: 'Disconnected', healthStatus: 'Ok', errorMessage: 'Connection lost',
      latestSnapshotId: `env-1:${sample.timestamp}`, lastReceivedAtUtc: sample.timestamp,
      staleSinceUtc: expect.any(String),
    });

    const next = createSnapshot({ timestamp: '2026-01-01T00:01:00.000Z' });
    writeMonitoringSnapshot(next);
    expect(monitoringEnvironmentStateCollection.get('env-1')).toMatchObject({
      connectionStatus: 'Connected', latestSnapshotId: `env-1:${next.timestamp}`,
      staleSinceUtc: null, errorMessage: null,
    });
  });

  it('distinguishes empty history from an unconfigured environment', () => {
    writeMonitoringHistory('env-1', []);
    writeMonitoringState('env-2', 'Disconnected', 'Not configured', true);
    expect(monitoringEnvironmentStateCollection.get('env-1')).toMatchObject({
      connectionStatus: 'Connected', healthStatus: 'Unknown', isNotConfigured: false,
      latestSnapshotId: null, lastReceivedAtUtc: null, staleSinceUtc: null,
    });
    expect(monitoringEnvironmentStateCollection.get('env-2')).toMatchObject({
      healthStatus: 'Unavailable', isNotConfigured: true, latestSnapshotId: null,
    });
  });

  it('upserts duplicate snapshots', () => {
    const snapshot = createSnapshot({ environmentId: 'env-1', timestamp: '2026-01-01T00:00:00.000Z' });

    writeMonitoringSnapshot(snapshot);
    writeMonitoringSnapshot({ ...snapshot, server: { ...snapshot.server, connections: 42 } });

    const records = monitoringSnapshotsCollection.toArray.filter(record => record.environmentId === 'env-1');
    expect(records).toHaveLength(1);
    expect(records[0]?.connections).toBe(42);
  });

  it('trims snapshots per environment without leaking between environments', () => {
    for (let index = 0; index < 121; index += 1) {
      writeMonitoringSnapshot(createSnapshot({
        environmentId: 'env-1',
        timestamp: new Date(Date.parse('2026-01-01T00:00:00.000Z') + index * 1000).toISOString(),
      }));
    }
    writeMonitoringSnapshot(createSnapshot({ environmentId: 'env-2', timestamp: '2026-01-01T00:00:00.000Z' }));

    expect(monitoringSnapshotsCollection.toArray.filter(record => record.environmentId === 'env-1')).toHaveLength(120);
    expect(monitoringSnapshotsCollection.toArray.filter(record => record.environmentId === 'env-2')).toHaveLength(1);
    expect(monitoringEnvironmentStateCollection.get('env-1')?.latestSnapshotId).toBe('env-1:2026-01-01T00:02:00.000Z');
  });

  it('batch-ingests and trims monitoring history while deduplicating duplicate timestamps', () => {
    const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
    const history = Array.from({ length: 125 }, (_, index) =>
      createSnapshot({
        environmentId: 'env-1',
        timestamp: new Date(baseMs + index * 1000).toISOString(),
        server: { ...createSnapshot().server, connections: index },
      }),
    );
    // Duplicate latest timestamp with updated connection count should overwrite in batch.
    history.push(createSnapshot({
      environmentId: 'env-1',
      timestamp: new Date(baseMs + 124 * 1000).toISOString(),
      server: { ...createSnapshot().server, connections: 999 },
    }));

    writeMonitoringHistory('env-1', history);

    const records = monitoringSnapshotsCollection.toArray.filter(record => record.environmentId === 'env-1');
    expect(records).toHaveLength(120);
    const latestId = `env-1:${new Date(baseMs + 124 * 1000).toISOString()}`;
    expect(monitoringSnapshotsCollection.get(latestId)?.connections).toBe(999);
    expect(monitoringEnvironmentStateCollection.get('env-1')?.latestSnapshotId).toBe(latestId);
  });
});

function clearMonitoringCollections() {
  const snapshotIds = monitoringSnapshotsCollection.toArray.map(record => record.id);
  if (snapshotIds.length > 0) monitoringSnapshotsCollection.delete(snapshotIds);

  const stateIds = monitoringEnvironmentStateCollection.toArray.map(record => record.environmentId);
  if (stateIds.length > 0) monitoringEnvironmentStateCollection.delete(stateIds);
}

function createSnapshot(overrides: Partial<MonitoringSnapshot> = {}): MonitoringSnapshot {
  return {
    environmentId: overrides.environmentId ?? 'env-1',
    timestamp: overrides.timestamp ?? '2026-01-01T00:00:00.000Z',
    server: {
      version: '2.10.0',
      connections: 1,
      totalConnections: 1,
      maxConnections: 100,
      inMsgsTotal: 0,
      outMsgsTotal: 0,
      inBytesTotal: 0,
      outBytesTotal: 0,
      inMsgsPerSec: 0,
      outMsgsPerSec: 0,
      inBytesPerSec: 0,
      outBytesPerSec: 0,
      uptimeSeconds: 0,
      memoryBytes: 0,
    },
    jetStream: null,
    status: 'Ok',
    healthStatus: 'Ok',
    ...overrides,
  };
}
