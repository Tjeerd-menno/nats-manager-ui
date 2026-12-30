import { useState } from 'react';
import { act, cleanup, renderHook, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { apiClient } from '../src/api/client';
import { createQueryWrapper, renderWithProviders } from '../src/test-utils';
import { PayloadViewer } from '../src/shared/PayloadViewer';
import {
  monitoringEnvironmentStateCollection,
  monitoringSnapshotsCollection,
} from '../src/read-model/collections';
import { indexResource } from '../src/read-model/collections/resource-index.collection';
import { writeMonitoringHistory } from '../src/read-model/sync/monitoring-hub-sync';
import type { MonitoringSnapshot } from '../src/features/monitoring/types';
import type {
  ClusterObservation,
  ServerObservation,
  ServerStatus,
  TopologyRelationship,
} from '../src/features/monitoring/cluster-observability/types';
import ClusterObservabilityPage from '../src/features/monitoring/cluster-observability/ClusterObservabilityPage';
import { useClusterServers } from '../src/features/monitoring/cluster-observability/hooks/useClusterServers';
import { LiveMessageViewer } from '../src/features/corenats/components/LiveMessageViewer';
import type { NatsLiveMessage } from '../src/features/corenats/types';
import { RelationshipFlow } from '../src/features/relationships/RelationshipFlow';
import type { RelationshipMap, ResourceNode } from '../src/features/relationships/types';
import { MessageBrowser } from '../src/features/jetstream/components/MessageBrowser';
import type { StreamMessageItem } from '../src/features/jetstream/types';
import { useSearch } from '../src/features/search/hooks/useSearch';
import { KvKeyDetail } from '../src/features/kv/components/KvKeyDetail';
import type { KvEntry } from '../src/features/kv/types';
import {
  measureAsync,
  measureSync,
  recordResult,
  writeResultsIfRequested,
  type BenchmarkStats,
} from './bench-utils';

vi.mock('../src/features/corenats/hooks/useCoreNats', () => ({
  useLiveMessages: vi.fn(),
}));

vi.mock('../src/features/jetstream/hooks/useJetStream', () => ({
  useStreamMessages: vi.fn(),
}));

vi.mock('../src/features/kv/hooks/useKv', () => ({
  useKvKey: vi.fn(),
  useKvKeyHistory: vi.fn(),
  useDeleteKvKey: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  usePutKvKey: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));

vi.mock('../src/features/environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(() => ({
    selectedEnvironmentId: 'env-1',
    selectEnvironment: vi.fn(),
  })),
  clearEnvironmentSelections: vi.fn(),
  SELECTED_ENVIRONMENT_KEY: 'nats-admin:selectedEnvironmentId',
}));

import { useLiveMessages } from '../src/features/corenats/hooks/useCoreNats';
import { useStreamMessages } from '../src/features/jetstream/hooks/useJetStream';
import { useKvKey, useKvKeyHistory } from '../src/features/kv/hooks/useKv';

const mockUseLiveMessages = vi.mocked(useLiveMessages);
const mockUseStreamMessages = vi.mocked(useStreamMessages);
const mockUseKvKey = vi.mocked(useKvKey);
const mockUseKvKeyHistory = vi.mocked(useKvKeyHistory);

const results: BenchmarkStats[] = [];

function clearMonitoringCollections() {
  const snapshotIds = monitoringSnapshotsCollection.toArray.map((r) => r.id);
  if (snapshotIds.length > 0) monitoringSnapshotsCollection.delete(snapshotIds);

  const stateIds = monitoringEnvironmentStateCollection.toArray.map((r) => r.environmentId);
  if (stateIds.length > 0) monitoringEnvironmentStateCollection.delete(stateIds);
}

function makeSnapshot(envId: string, index: number): MonitoringSnapshot {
  const baseMs = Date.parse('2026-06-01T00:00:00.000Z');
  return {
    environmentId: envId,
    timestamp: new Date(baseMs + index * 5000).toISOString(),
    server: {
      version: '2.10.22',
      connections: 25 + (index % 10),
      totalConnections: 500 + index,
      maxConnections: 1000,
      inMsgsTotal: 100_000 + index * 250,
      outMsgsTotal: 98_000 + index * 240,
      inBytesTotal: 10_000_000 + index * 50_000,
      outBytesTotal: 9_800_000 + index * 48_000,
      inMsgsPerSec: 45.5 + (index % 7),
      outMsgsPerSec: 44.2 + (index % 5),
      inBytesPerSec: 120_000 + index * 100,
      outBytesPerSec: 118_000 + index * 95,
      uptimeSeconds: 86_400 + index * 5,
      memoryBytes: 64_000_000 + index * 1024,
    },
    jetStream: {
      streamCount: 12,
      consumerCount: 34,
      totalMessages: 50_000 + index * 10,
      totalBytes: 25_000_000 + index * 4096,
    },
    status: 'Ok',
    healthStatus: 'Ok',
  };
}

function toBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function makeLiveMessage(index: number): NatsLiveMessage {
  const isBinary = index % 4 === 0;
  if (isBinary) {
    const raw = new Uint8Array(4096);
    for (let i = 0; i < raw.length; i += 1) raw[i] = (i + index) & 0xff;
    let bin = '';
    for (let i = 0; i < raw.length; i += 1) bin += String.fromCharCode(raw[i]!);
    return {
      subject: `telemetry.binary.${index % 10}`,
      receivedAt: new Date(Date.parse('2026-06-01T12:00:00.000Z') + index * 100).toISOString(),
      payloadBase64: btoa(bin),
      payloadSize: raw.length,
      headers: { 'X-Trace': `trace-${index}` },
      isBinary: true,
    };
  }
  const payload = JSON.stringify({
    id: `ord-${index}`,
    subject: `orders.created.${index % 10}`,
    password: `secret-value-${index}`,
    items: Array.from({ length: 40 }, (_, k) => ({ sku: `SKU-${k}`, qty: k + 1, price: 19.99 })),
  });
  return {
    subject: `orders.created.${index % 10}`,
    receivedAt: new Date(Date.parse('2026-06-01T12:00:00.000Z') + index * 100).toISOString(),
    payloadBase64: toBase64(payload),
    payloadSize: payload.length,
    headers: { 'Nats-Msg-Id': `msg-${index}` },
    isBinary: false,
  };
}

function makeRelationshipMap(nodeCount: number, edgeCount: number): RelationshipMap {
  const resourceTypes = ['Stream', 'Consumer', 'KvBucket', 'ObjectBucket', 'Service', 'Server', 'Subject'] as const;
  const nodes: ResourceNode[] = Array.from({ length: nodeCount }, (_, i) => ({
    nodeId: `node-${i}`,
    resourceType: resourceTypes[i % resourceTypes.length]!,
    resourceId: `res-${i}`,
    displayName: `Resource ${i}`,
    environmentId: 'env-1',
    status: i % 11 === 0 ? 'Warning' : 'Healthy',
    freshness: 'Live',
    isFocal: i === 0,
    detailRoute: `/jetstream/streams/res-${i}`,
    metadata: { region: `region-${i % 4}`, tier: 'standard' },
  }));

  const edges = Array.from({ length: edgeCount }, (_, i) => ({
    edgeId: `edge-${i}`,
    sourceNodeId: `node-${i % nodeCount}`,
    targetNodeId: `node-${(i * 7 + 1) % nodeCount}`,
    relationshipType: 'ConsumesFrom' as const,
    direction: 'Directed' as const,
    observationKind: (i % 5 === 0 ? 'Inferred' : 'Observed') as 'Observed' | 'Inferred',
    confidence: 'High' as const,
    freshness: 'Live' as const,
    evidence: [
      {
        sourceModule: 'JetStream',
        evidenceType: 'SubjectBinding',
        summary: `Consumer bound to stream subject #${i}`,
        observedAt: '2026-06-01T12:00:00.000Z',
        freshness: 'Live' as const,
        safeFields: { index: String(i) },
      },
      {
        sourceModule: 'Monitoring',
        evidenceType: 'SubscriptionMatch',
        summary: `Active subscription verified #${i}`,
        observedAt: '2026-06-01T12:00:00.000Z',
        freshness: 'Live' as const,
        safeFields: { verified: 'true' },
      },
    ],
  }));

  return {
    environmentId: 'env-1',
    generatedAt: '2026-06-01T12:00:00.000Z',
    focalResource: nodes[0]!,
    nodes,
    edges,
    omittedCounts: {
      filteredNodes: 0,
      filteredEdges: 0,
      collapsedNodes: 0,
      collapsedEdges: 0,
      unsafeRelationships: 0,
    },
  };
}

function makeClusterServers(count: number): ServerObservation[] {
  const statuses: ServerStatus[] = ['Healthy', 'Warning', 'Stale', 'Unavailable', 'Unknown'];
  return Array.from({ length: count }, (_, i) => ({
    environmentId: 'west',
    serverId: `nats-srv-${String((i * 37) % count).padStart(3, '0')}`,
    serverName: `NATS Node ${i}`,
    status: statuses[i % statuses.length]!,
    lastObservedAt: '2026-06-01T12:00:00.000Z',
    clusterName: 'prod-west',
    version: '2.10.22',
    uptimeSeconds: 86_400 + i * 100,
    freshness: 'Live',
    connections: 40 + i,
    maxConnections: 1000,
    slowConsumers: 0,
    memoryBytes: 256_000_000 + i * 1_048_576,
    storageBytes: 1_000_000_000,
    inMsgsPerSecond: 120.5,
    outMsgsPerSecond: 118.2,
    inBytesPerSecond: 512_000,
    outBytesPerSecond: 500_000,
    metricStates: [],
  }));
}

function seedResourceIndex(count: number, add = indexResource) {
  const envs = ['env-dev', 'env-staging', 'env-prod-eu', 'env-prod-us', 'env-qa'];
  const types = ['Stream', 'Consumer', 'KvBucket', 'KvKey', 'ObjectBucket', 'Service', 'Subject', 'Server'] as const;
  const prefixes = ['orders', 'payments', 'billing', 'inventory', 'shipping', 'metrics', 'audit', 'auth', 'events', 'logs'];
  for (let i = 0; i < count; i += 1) {
    const envId = envs[i % envs.length]!;
    const resourceType = types[i % types.length]!;
    const prefix = prefixes[i % prefixes.length]!;
    const name = `${prefix}-${resourceType.toLowerCase()}-${i}`;
    add({
      id: `${envId}:${resourceType}:${name}`,
      environmentId: envId,
      resourceType,
      resourceId: name,
      name,
      displayName: `${prefix.toUpperCase()} ${resourceType} ${i}`,
      description: `Managed ${resourceType} for ${prefix} pipeline in ${envId}`,
      status: i % 13 === 0 ? 'Degraded' : 'Ok',
      freshness: 'Live',
      detailRoute: `/environments/${envId}/resource/${name}`,
      searchableText: `${prefix} ${resourceType} ${i} managed pipeline ${envId}`.toLowerCase(),
      lastObservedAtUtc: '2026-06-01T12:00:00.000Z',
      indexedAtUtc: '2026-06-01T12:00:00.000Z',
    });
  }
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

afterAll(() => {
  writeResultsIfRequested('BENCH_RUNTIME_OUT', results);
});

it('B1: writeMonitoringHistory ingesting 120 snapshots', () => {
  const snapshots120 = Array.from({ length: 120 }, (_, i) => makeSnapshot('env-1', i));
  const stats = measureSync(
    'B1',
    'writeMonitoringHistory (120 snapshots)',
    3,
    20,
    () => {
      writeMonitoringHistory('env-1', snapshots120);
    },
    () => {
      clearMonitoringCollections();
    },
  );
  recordResult(stats);
  results.push(stats);
  expect(monitoringSnapshotsCollection.toArray.filter((r) => r.environmentId === 'env-1')).toHaveLength(120);
});

it('B2-render: ClusterObservabilityPage initial mount on default Servers tab (20 servers, 40 topology links)', async () => {
  const servers = makeClusterServers(20);
  const topology: TopologyRelationship[] = Array.from({ length: 40 }, (_, i) => ({
    sourceNodeId: servers[i % servers.length]!.serverId,
    targetNodeId: servers[(i * 3 + 1) % servers.length]!.serverId,
    type: 'Route',
    status: 'Healthy',
    freshness: 'Live',
    safeLabel: `route-${i}`,
  }));
  const observation: ClusterObservation = {
    environmentId: 'west',
    observedAt: '2026-06-01T12:00:00.000Z',
    status: 'Healthy',
    freshness: 'Live',
    serverCount: servers.length,
    degradedServerCount: 0,
    jetStreamAvailable: true,
    connectionCount: 1000,
    inMsgsPerSecond: 2400,
    outMsgsPerSecond: 2350,
    servers,
    topology,
    warnings: [],
  };

  let mountedDomNodes = 0;

  const stats = await measureAsync(
    'B2-render',
    'ClusterObservabilityPage initial mount (20 servers, 40 topology links)',
    3,
    15,
    async () => {
      vi.spyOn(apiClient, 'get').mockResolvedValue({ data: observation });
      const { container, unmount } = renderWithProviders(
        <Routes>
          <Route path="/environments/:envId/cluster" element={<ClusterObservabilityPage />} />
        </Routes>,
        { route: '/environments/west/cluster' },
      );
      await screen.findByText('NATS Node 0');
      mountedDomNodes = container.querySelectorAll('*').length;
      unmount();
    },
    () => {
      cleanup();
      vi.restoreAllMocks();
    },
  );

  stats.extra = { mountedDomNodes };
  recordResult(stats);
  results.push(stats);
  expect(mountedDomNodes).toBeGreaterThan(0);
});

it('B3: LiveMessageViewer incremental arrival of 15 messages into 100-message buffer', () => {
  const initialMessages = Array.from({ length: 100 }, (_, i) => makeLiveMessage(i));
  const incomingMessages = Array.from({ length: 15 }, (_, i) => makeLiveMessage(100 + i));

  const baseState = {
    messages: initialMessages,
    isConnected: true,
    subscriptionStatus: 'connected' as const,
    activeSubject: 'orders.>',
    isPaused: false,
    pendingCount: 0,
    cap: 100,
    setCap: vi.fn(),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    clear: vi.fn(),
  };

  let rendered: ReturnType<typeof renderWithProviders> | null = null;

  const stats = measureSync(
    'B3',
    'LiveMessageViewer 15 incremental arrivals (100-row cap, 4KB payloads)',
    3,
    15,
    () => {
      let current = initialMessages;
      for (let i = 0; i < incomingMessages.length; i += 1) {
        current = [incomingMessages[i]!, ...current].slice(0, 100);
        mockUseLiveMessages.mockReturnValue({ ...baseState, messages: current });
        rendered!.rerender(<LiveMessageViewer environmentId="env-1" />);
      }
    },
    () => {
      rendered?.unmount();
      cleanup();
      mockUseLiveMessages.mockReturnValue({ ...baseState, messages: initialMessages });
      rendered = renderWithProviders(<LiveMessageViewer environmentId="env-1" />);
    },
  );
  rendered?.unmount();
  recordResult(stats);
  results.push(stats);
});

it('B4: RelationshipFlow node selection across 15 nodes (100 nodes, 300 edges)', () => {
  const map = makeRelationshipMap(100, 300);
  const onNodeSelect = vi.fn();
  const onEdgeSelect = vi.fn();
  const onRecenter = vi.fn();
  let rendered: ReturnType<typeof renderWithProviders> | null = null;

  const stats = measureSync(
    'B4',
    'RelationshipFlow 15 node selections (100 nodes, 300 edges)',
    3,
    15,
    () => {
      for (let i = 0; i < 15; i += 1) {
        rendered!.rerender(
          <RelationshipFlow
            map={map}
            selectedNode={map.nodes[i]!}
            onNodeSelect={onNodeSelect}
            onEdgeSelect={onEdgeSelect}
            onRecenter={onRecenter}
          />,
        );
      }
    },
    () => {
      rendered?.unmount();
      cleanup();
      rendered = renderWithProviders(
        <RelationshipFlow
          map={map}
          selectedNode={null}
          onNodeSelect={onNodeSelect}
          onEdgeSelect={onEdgeSelect}
          onRecenter={onRecenter}
        />,
      );
    },
  );
  rendered?.unmount();
  recordResult(stats);
  results.push(stats);
});

it('B5: MessageBrowser initial render with 100 messages (headers + 2KB payloads)', () => {
  const payload = JSON.stringify({
    event: 'OrderProcessed',
    data: Array.from({ length: 25 }, (_, i) => ({ item: `item-${i}`, value: i * 10, region: 'eu-west-1' })),
  });
  const messages: StreamMessageItem[] = Array.from({ length: 100 }, (_, i) => ({
    sequence: i + 1,
    subject: `orders.processed.${i % 5}`,
    timestamp: new Date(Date.parse('2026-06-01T12:00:00.000Z') + i * 1000).toISOString(),
    size: payload.length,
    data: payload,
    headers: {
      'Nats-Msg-Id': `id-${i}`,
      'X-Correlation-Id': `corr-${i}`,
      'X-Source': 'order-service',
      'X-Version': '1.0',
      'Content-Type': 'application/json',
    },
  }));

  mockUseStreamMessages.mockReturnValue({
    data: messages,
    isLoading: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useStreamMessages>);

  let mountedDomNodes = 0;

  const stats = measureSync(
    'B5',
    'MessageBrowser initial render (100 messages, 5 headers + 2KB payload each)',
    3,
    15,
    () => {
      const { container, unmount } = renderWithProviders(<MessageBrowser streamName="orders" />);
      mountedDomNodes = container.querySelectorAll('*').length;
      unmount();
    },
    () => {
      cleanup();
    },
  );
  stats.extra = { mountedDomNodes };
  recordResult(stats);
  results.push(stats);
  expect(mountedDomNodes).toBeGreaterThan(0);
});

it('B6: useSearch steady-state re-renders after server results arrive (2,000 indexed resources)', async () => {
  seedResourceIndex(2000);
  const serverResults = Array.from({ length: 25 }, (_, i) => ({
    resourceType: 'Stream',
    resourceId: `orders-stream-${i}`,
    displayName: `ORDERS Stream ${i}`,
    environmentId: 'env-prod-eu',
    description: `Server stream ${i}`,
  }));

  let hookCtx: {
    result: { current: ReturnType<typeof useSearch> };
    rerender: (props: { query: string }) => void;
    unmount: () => void;
  } | null = null;

  const stats = await measureAsync(
    'B6',
    'useSearch 20 re-renders with live resource-index updates after server results loaded',
    3,
    20,
    async () => {
      for (let i = 0; i < 20; i += 1) {
        act(() => {
          indexResource({
            id: `env-prod-eu:Stream:orders-stream-${i}`,
            environmentId: 'env-prod-eu',
            resourceType: 'Stream',
            resourceId: `orders-stream-${i}`,
            name: `orders-stream-${i}`,
            displayName: `ORDERS Stream ${i}`,
            description: `Updated ${i}`,
            status: 'Ok',
            freshness: 'Live',
            detailRoute: null,
            searchableText: `orders stream ${i} updated`,
            lastObservedAtUtc: '2026-06-01T12:00:00.000Z',
            indexedAtUtc: '2026-06-01T12:00:00.000Z',
          });
        });
        await act(async () => {
          await Promise.resolve();
        });
        hookCtx!.rerender({ query: 'orders' });
      }
      expect(hookCtx!.result.current.data).toHaveLength(25);
    },
    async () => {
      hookCtx?.unmount();
      cleanup();
      vi.restoreAllMocks();
      vi.spyOn(apiClient, 'get').mockResolvedValue({ data: serverResults });
      const { wrapper } = createQueryWrapper();
      hookCtx = renderHook(
        ({ query }: { query: string }) => useSearch(query),
        { wrapper, initialProps: { query: 'orders' } },
      );
      await waitFor(() => expect(hookCtx!.result.current.isSuccess).toBe(true));
    },
  );
  hookCtx?.unmount();
  recordResult(stats);
  results.push(stats);
});

it('B7: useGlobalResourceSearch across 2,000 indexed resources (10 queries)', async () => {
  // Earlier benchmarks populate the module-scoped index, so load the hook and its store together.
  vi.resetModules();
  const index = await import('../src/read-model/collections/resource-index.collection');
  const { useGlobalResourceSearch } = await import('../src/read-model/hooks/use-global-resource-search');
  seedResourceIndex(2000, index.indexResource);
  const queries = ['ord', 'pay', 'stream', 'prod', 'cons', 'serv', 'buck', 'eu', 'metric', 'auth'];
  let totalMatches = 0;

  const { result, rerender, unmount } = renderHook(
    ({ query, sortBy }: { query: string; sortBy: 'relevance' | 'name' }) =>
      useGlobalResourceSearch({ query, sortBy }),
    { initialProps: { query: '', sortBy: 'relevance' as const } },
  );

  const stats = measureSync(
    'B7',
    'useGlobalResourceSearch (2,000 resources, 10 queries)',
    3,
    20,
    () => {
      totalMatches = 0;
      for (let i = 0; i < queries.length; i += 1) {
        rerender({ query: queries[i]!, sortBy: i % 2 === 0 ? 'relevance' : 'name' });
        totalMatches += result.current.length;
      }
      rerender({ query: '', sortBy: 'relevance' });
    },
  );
  unmount();
  expect(index.getIndexedResources()).toHaveLength(2_000);
  expect(totalMatches).toBe(3_500);
  recordResult(stats);
  results.push(stats);
});

it('B8: useClusterServers filtering 200 servers across 10 search keystrokes', async () => {
  const servers = makeClusterServers(200);
  const observation: ClusterObservation = {
    environmentId: 'west',
    observedAt: '2026-06-01T12:00:00.000Z',
    status: 'Degraded',
    freshness: 'Live',
    serverCount: servers.length,
    degradedServerCount: 40,
    jetStreamAvailable: true,
    connectionCount: 1000,
    inMsgsPerSecond: 2400,
    outMsgsPerSecond: 2350,
    servers,
    topology: [],
    warnings: [],
  };

  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: observation });
  const { wrapper } = createQueryWrapper();
  const { result, rerender, unmount } = renderHook(
    ({ search }: { search: string }) => useClusterServers('west', { search }),
    { wrapper, initialProps: { search: '' } },
  );
  await waitFor(() => expect(result.current.servers).toHaveLength(200));

  const queries = ['n', 'na', 'nat', 'nats', 'nats-', 'nats-s', 'nats-sr', 'nats-srv', 'nats-srv-1', ''];
  let matched = 0;

  const stats = measureSync(
    'B8',
    'useClusterServers (200 servers, 10 search keystrokes)',
    5,
    25,
    () => {
      for (let i = 0; i < queries.length; i += 1) {
        rerender({ search: queries[i]! });
        matched = result.current.servers.length;
      }
    },
  );
  unmount();
  recordResult(stats);
  results.push(stats);
  expect(matched).toBe(200);
});

it('B9: KvKeyDetail decoding 64KB UTF-8 Base64 value across initial render + 5 re-renders', () => {
  const largeText = 'café 🚀 NATS JetStream configuration payload entry with unicode — '.repeat(1000);
  const base64Value = toBase64(largeText);
  const entry: KvEntry = {
    key: 'app.config',
    value: base64Value,
    revision: 12,
    createdAt: '2026-06-01T12:00:00.000Z',
    operation: 'Put',
    size: largeText.length,
  };

  mockUseKvKey.mockReturnValue({
    data: entry,
    isLoading: false,
  } as unknown as ReturnType<typeof useKvKey>);
  mockUseKvKeyHistory.mockReturnValue({
    data: { items: [] },
    isLoading: false,
  } as unknown as ReturnType<typeof useKvKeyHistory>);

  const stats = measureSync(
    'B9',
    `KvKeyDetail render + 5 re-renders (${Math.round(base64Value.length / 1024)}KB Base64 UTF-8)`,
    3,
    15,
    () => {
      const { rerender, unmount } = renderWithProviders(
        <KvKeyDetail bucketName="config" keyName="app.config" />,
      );
      for (let i = 0; i < 5; i += 1) {
        rerender(<KvKeyDetail bucketName="config" keyName="app.config" />);
      }
      unmount();
    },
    () => {
      cleanup();
    },
  );
  recordResult(stats);
  results.push(stats);
});

it('B10: PayloadViewer parent re-renders & large payload updates (278KB JSON)', () => {
  const hugePayload = JSON.stringify({
    service: 'orders-api',
    password: 'super-secret-password-value',
    api_key: 'live-api-key-1234567890',
    records: Array.from({ length: 1500 }, (_, i) => ({
      id: `rec-${i}`,
      timestamp: '2026-06-01T12:00:00.000Z',
      customer: `customer-${i}@example.com`,
      amount: (i * 17.5) % 1000,
      status: 'confirmed',
      notes: 'Standard fulfillment pipeline event payload entry',
    })),
  });
  const secondHugePayload = JSON.stringify({
    service: 'payments-api',
    token: 'secret-jwt-token-value',
    records: Array.from({ length: 1500 }, (_, i) => ({
      id: `pay-${i}`,
      timestamp: '2026-06-01T12:00:00.000Z',
      customer: `customer-${i}@example.com`,
      amount: (i * 21.25) % 1000,
      status: 'settled',
      notes: 'Standard settlement pipeline event payload entry',
    })),
  });
  const payloads = [hugePayload, secondHugePayload];

  let triggerParentRerender: (() => void) | null = null;
  let switchPayload: ((idx: number) => void) | null = null;

  function PayloadHost() {
    const [, setTick] = useState(0);
    const [payloadIndex, setPayloadIndex] = useState(0);
    triggerParentRerender = () => setTick((t) => t + 1);
    switchPayload = (idx: number) => setPayloadIndex(idx);
    return <PayloadViewer data={payloads[payloadIndex]!} maxLength={10_000} />;
  }

  let rendered: ReturnType<typeof renderWithProviders> | null = null;

  const stats = measureSync(
    'B10',
    `PayloadViewer 20 parent re-renders + 4 payload switches (${Math.round(hugePayload.length / 1024)}KB JSON)`,
    3,
    15,
    () => {
      // Simulate parent re-renders while viewing a large payload, plus switching between large payloads
      for (let i = 0; i < 10; i += 1) {
        act(() => triggerParentRerender!());
      }
      act(() => switchPayload!(1));
      for (let i = 0; i < 10; i += 1) {
        act(() => triggerParentRerender!());
      }
      act(() => switchPayload!(0));
      act(() => switchPayload!(1));
      act(() => switchPayload!(0));
    },
    () => {
      rendered?.unmount();
      cleanup();
      rendered = renderWithProviders(<PayloadHost />);
    },
  );
  rendered?.unmount();
  recordResult(stats);
  results.push(stats);
});
