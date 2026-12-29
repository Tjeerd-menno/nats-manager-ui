import type { MonitoringSnapshot } from './types';

export function createSnapshot(overrides: Partial<MonitoringSnapshot> = {}): MonitoringSnapshot {
  return {
    environmentId: 'env-1',
    timestamp: '2026-05-03T12:00:00Z',
    status: 'Ok',
    healthStatus: 'Ok',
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
      uptimeSeconds: 60,
      memoryBytes: 1024,
    },
    jetStream: null,
    ...overrides,
  };
}
