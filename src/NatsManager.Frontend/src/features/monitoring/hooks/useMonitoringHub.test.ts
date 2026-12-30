import { act, renderHook, waitFor } from '@testing-library/react';
import { monitoringEnvironmentStateCollection, monitoringSnapshotsCollection } from '../../../read-model/collections';
import { useMonitoringHub } from './useMonitoringHub';

const signalRMocks = vi.hoisted(() => ({
  builder: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  onReconnecting: vi.fn(),
  onReconnected: vi.fn(),
  onClose: vi.fn(),
  withUrl: vi.fn(),
  withAutomaticReconnect: vi.fn(),
}));

vi.mock('../../../api/client', () => ({
  apiClient: {
    get: vi.fn(),
  },
}));

vi.mock('@microsoft/signalr', () => ({
  HubConnectionBuilder: class {
    constructor() {
      signalRMocks.builder();
    }

    withUrl(...args: unknown[]) {
      signalRMocks.withUrl(...args);
      return this;
    }

    withAutomaticReconnect() {
      signalRMocks.withAutomaticReconnect();
      return this;
    }

    build() {
      return {
        start: signalRMocks.start,
        stop: signalRMocks.stop,
        invoke: signalRMocks.invoke,
        on: signalRMocks.on,
        onreconnecting: signalRMocks.onReconnecting,
        onreconnected: signalRMocks.onReconnected,
        onclose: signalRMocks.onClose,
      };
    }
  },
}));

import { apiClient } from '../../../api/client';

describe('useMonitoringHub', () => {
  beforeEach(() => {
    for (const collection of [monitoringSnapshotsCollection, monitoringEnvironmentStateCollection]) {
      if (collection.size > 0) collection.delete([...collection.keys()]);
    }
    vi.clearAllMocks();
    signalRMocks.start.mockResolvedValue(undefined);
    signalRMocks.stop.mockResolvedValue(undefined);
    signalRMocks.invoke.mockResolvedValue(undefined);
  });

  it('distinguishes a missing environment from disabled monitoring without starting a hub', async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce({ isAxiosError: true, response: { status: 404 } });

    const { result } = renderHook(() => useMonitoringHub('missing'));

    await waitFor(() => expect(result.current.error).toBe('Environment not found.'));
    expect(result.current.connectionStatus).toBe('disconnected');
    expect(result.current.isNotConfigured).toBe(false);
    expect(signalRMocks.builder).not.toHaveBeenCalled();
  });

  it('keeps live monitoring available after a history outage and resubscribes after reconnect', async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce({ isAxiosError: true, response: { status: 503 } });
    const { result } = renderHook(() => useMonitoringHub('live'));
    await waitFor(() => expect(signalRMocks.invoke).toHaveBeenCalledWith('SubscribeToEnvironment', 'live'));

    act(signalRMocks.onReconnecting.mock.calls[0]![0]);
    expect(result.current.connectionStatus).toBe('reconnecting');
    act(signalRMocks.onReconnected.mock.calls[0]![0]);
    await waitFor(() => expect(result.current.connectionStatus).toBe('connected'));
    expect(signalRMocks.invoke).toHaveBeenNthCalledWith(2, 'SubscribeToEnvironment', 'live');

    const snapshot = {
      environmentId: 'live', timestamp: '2026-01-01T00:01:00Z', server: server(),
      jetStream: null, status: 'Ok', healthStatus: 'Ok',
    };
    expect(signalRMocks.on).toHaveBeenCalledWith('ReceiveMonitoringSnapshot', expect.any(Function));
    act(() => { signalRMocks.on.mock.calls[0]![1](snapshot); });
    expect(result.current.latestSnapshot).toEqual(snapshot);

    act(signalRMocks.onClose.mock.calls[0]![0]);
    expect(result.current.connectionStatus).toBe('disconnected');
    expect(result.current.error).toMatch(/connection lost/i);
    expect(result.current.latestSnapshot).toEqual(snapshot);
  });

  it('does not label retained samples live when resubscription fails', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { snapshots: [] } });
    const { result } = renderHook(() => useMonitoringHub('rejected'));
    await waitFor(() => expect(result.current.connectionStatus).toBe('connected'));
    act(signalRMocks.onReconnecting.mock.calls[0]![0]);
    signalRMocks.invoke.mockRejectedValueOnce(new Error('Subscription denied'));
    act(signalRMocks.onReconnected.mock.calls[0]![0]);
    await waitFor(() => expect(result.current.connectionStatus).toBe('disconnected'));
    expect(result.current.error).toMatch(/could not subscribe/i);
  });

  it('stops the old hub even if unsubscribe fails and ignores its late callbacks', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { snapshots: [] } })
      .mockResolvedValueOnce({ data: { snapshots: [] } });
    const { result, rerender } = renderHook(id => useMonitoringHub(id), { initialProps: 'old' });
    await waitFor(() => expect(signalRMocks.invoke).toHaveBeenCalledWith('SubscribeToEnvironment', 'old'));
    const [reconnected] = signalRMocks.onReconnected.mock.calls[0]!;
    const [closed] = signalRMocks.onClose.mock.calls[0]!;
    signalRMocks.invoke.mockRejectedValueOnce(new Error('Already disconnected'));

    rerender('current');
    await waitFor(() => expect(signalRMocks.invoke).toHaveBeenCalledWith('SubscribeToEnvironment', 'current'));
    expect(signalRMocks.invoke).toHaveBeenCalledWith('UnsubscribeFromEnvironment', 'old');
    expect(signalRMocks.stop).toHaveBeenCalledTimes(1);

    act(() => {
      reconnected();
      closed();
    });
    expect(signalRMocks.invoke).toHaveBeenCalledTimes(3);
    expect(result.current.connectionStatus).toBe('connected');
    expect(result.current.error).toBeNull();
  });

  it('reports a failed handshake without subscribing', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { snapshots: [] } });
    signalRMocks.start.mockRejectedValueOnce(new Error('Hub unavailable'));

    const { result } = renderHook(() => useMonitoringHub('offline'));

    await waitFor(() => expect(result.current.error).toBe('Hub unavailable'));
    expect(result.current.connectionStatus).toBe('disconnected');
    expect(signalRMocks.invoke).not.toHaveBeenCalled();

    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { snapshots: [] } });
    act(result.current.reconnect);
    await waitFor(() => expect(result.current.connectionStatus).toBe('connected'));
    expect(signalRMocks.invoke).toHaveBeenCalledWith('SubscribeToEnvironment', 'offline');
  });

  it('loads history and subscribes to monitoring hub', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: {
        environmentId: 'env-1',
        snapshots: [
          { environmentId: 'env-1', timestamp: '2026-01-01T00:00:00Z', server: server(), jetStream: null, status: 'Ok', healthStatus: 'Ok' },
        ],
      },
    });

    const { result } = renderHook(() => useMonitoringHub('env-1'));

    await waitFor(() => expect(result.current.connectionStatus).toBe('connected'));

    expect(result.current.latestSnapshot?.environmentId).toBe('env-1');
    expect(signalRMocks.start).toHaveBeenCalled();
    expect(signalRMocks.invoke).toHaveBeenCalledWith('SubscribeToEnvironment', 'env-1');
  });

  it('returns not configured and does not start SignalR when history returns 400', async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 400 },
    });

    const { result } = renderHook(() => useMonitoringHub('env-1'));

    await waitFor(() => expect(result.current.isNotConfigured).toBe(true));

    expect(result.current.connectionStatus).toBe('disconnected');
    expect(result.current.snapshots).toEqual([]);
    expect(signalRMocks.builder).not.toHaveBeenCalled();
  });
});

function server() {
  return {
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
  };
}
