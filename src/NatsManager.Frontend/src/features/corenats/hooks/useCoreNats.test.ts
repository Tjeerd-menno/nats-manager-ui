import { createQueryWrapper } from '../../../test-utils';
import { renderHook, waitFor, act } from '@testing-library/react';
import { usePublishMessage, useSubjects, useLiveMessages } from './useCoreNats';
import type { NatsLiveMessage } from '../types';

vi.mock('../../../api/client', () => ({
  apiClient: {
    post: vi.fn(() => Promise.resolve({ data: { published: true } })),
    get: vi.fn(),
  },
}));

import { apiClient } from '../../../api/client';

class MockEventSource {
  static CLOSED = 2;
  readyState = 0;
  static instances: MockEventSource[] = [];

  url: string;
  private listeners = new Map<string, ((e: Event | MessageEvent) => void)[]>();
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, handler: (e: Event | MessageEvent) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type)!.push(handler);
  }

  emit(type: string, data?: NatsLiveMessage) {
    const handlers = this.listeners.get(type) ?? [];
    const event =
      type === 'message'
        ? new MessageEvent(type, { data: JSON.stringify(data) })
        : new Event(type);
    for (const h of handlers) h(event);
  }

  close() {
    this.closed = true;
  }

  static reset() {
    MockEventSource.instances = [];
  }

  /** The instance constructed at the given index, failing loudly if the hook never opened one. */
  static instanceAt(index: number): MockEventSource {
    const instance = MockEventSource.instances[index];
    if (!instance) {
      throw new Error(
        `Expected an EventSource at index ${index}, but ${MockEventSource.instances.length} were constructed.`,
      );
    }
    return instance;
  }
}

function makeMsg(subject = 'test'): NatsLiveMessage {
  return {
    subject,
    receivedAt: new Date().toISOString(),
    payloadBase64: btoa('hello'),
    payloadSize: 5,
    headers: {},
    isBinary: false,
  };
}

describe('usePublishMessage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('invalidates core-nats-status query on successful publish', async () => {
    const { queryClient, wrapper } = createQueryWrapper();

    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => usePublishMessage('env-1'), { wrapper });

    result.current.mutate({
      subject: 'test.subject',
      payload: 'hello',
      payloadFormat: 'PlainText',
      headers: {},
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(apiClient.post).toHaveBeenCalledWith('/environments/env-1/core-nats/publish', {
      subject: 'test.subject',
      payload: 'hello',
      payloadFormat: 'PlainText',
      headers: {},
    });

    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        queryKey: ['core-nats', 'status', 'env-1'],
      }),
    );
  });

  it('does not invalidate query on failed publish', async () => {
    vi.mocked(apiClient.post).mockRejectedValueOnce(new Error('Network error'));

    const { queryClient, wrapper } = createQueryWrapper();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => usePublishMessage('env-1'), { wrapper });

    result.current.mutate({ subject: 'test.subject', payloadFormat: 'PlainText', headers: {} });

    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(invalidateSpy).not.toHaveBeenCalled();
  });
});

describe('useSubjects', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('isMonitoringAvailable is true when x-subjects-source is "monitoring"', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: [{ subject: 'orders.>', subscriptions: 2 }],
      headers: { 'x-subjects-source': 'monitoring' },
    });

    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useSubjects('env-1'), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.data).toHaveLength(1);
    expect(result.current.isMonitoringAvailable).toBe(true);
  });

  it('isMonitoringAvailable is false when x-subjects-source is "unavailable"', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: [],
      headers: { 'x-subjects-source': 'unavailable' },
    });

    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useSubjects('env-1'), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.isMonitoringAvailable).toBe(false);
  });

  it('surfaces errors so React Query can redirect on 401', async () => {
    const error = new Error('Unauthorized');
    vi.mocked(apiClient.get).mockRejectedValueOnce(error);

    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useSubjects('env-1'), { wrapper });

    await waitFor(() => expect(result.current.error).not.toBeNull());

    expect(result.current.error).toBe(error);
  });
});

describe('useLiveMessages', () => {
  beforeEach(() => {
    MockEventSource.reset();
    vi.stubGlobal('EventSource', MockEventSource);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('subscribe creates an EventSource with the correct URL', () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useLiveMessages('env-1'), { wrapper });

    act(() => {
      result.current.subscribe('orders.>');
    });

    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instanceAt(0).url).toContain('/api/environments/env-1/core-nats/stream');
    expect(MockEventSource.instanceAt(0).url).toContain('orders.%3E');
    expect(result.current.activeSubject).toBe('orders.>');
    expect(result.current.subscriptionStatus).toBe('connecting');
  });

  it('unsubscribe closes the EventSource and resets connection state', () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useLiveMessages('env-1'), { wrapper });

    act(() => {
      result.current.subscribe('test.>');
    });
    const es = MockEventSource.instanceAt(0);
    act(() => {
      es.emit('open');
    });
    expect(result.current.isConnected).toBe(true);

    act(() => {
      result.current.unsubscribe();
    });

    expect(es.closed).toBe(true);
    expect(result.current.isConnected).toBe(false);
    expect(result.current.activeSubject).toBeNull();
    expect(result.current.subscriptionStatus).toBe('idle');
  });

  it('open event marks the subscription as connected', () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useLiveMessages('env-1'), { wrapper });

    act(() => {
      result.current.subscribe('orders.>');
    });

    const es = MockEventSource.instanceAt(0);
    act(() => {
      es.emit('open');
    });

    expect(result.current.isConnected).toBe(true);
    expect(result.current.subscriptionStatus).toBe('connected');
  });

  it('error event marks the subscription as reconnecting while keeping the subject', () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useLiveMessages('env-1'), { wrapper });

    act(() => {
      result.current.subscribe('orders.>');
    });

    const es = MockEventSource.instanceAt(0);
    act(() => {
      es.emit('error');
    });

    expect(result.current.isConnected).toBe(false);
    expect(result.current.activeSubject).toBe('orders.>');
    expect(result.current.subscriptionStatus).toBe('reconnecting');
  });

  it('unlocks a closed subscription and ignores late events after retry', () => {
    const { result } = renderHook(() => useLiveMessages('env-1'));
    act(() => result.current.subscribe('orders'));
    const es = MockEventSource.instanceAt(0);
    es.readyState = MockEventSource.CLOSED;
    act(() => es.emit('error'));
    expect(result.current.subscriptionStatus).toBe('closed');
    expect(result.current.activeSubject).toBeNull();
    act(() => result.current.subscribe('billing'));
    act(() => es.emit('error'));
    expect(result.current.subscriptionStatus).toBe('connecting');
    expect(result.current.activeSubject).toBe('billing');
  });

  it('unmount closes the EventSource', () => {
    const { wrapper } = createQueryWrapper();
    const { result, unmount } = renderHook(() => useLiveMessages('env-1'), { wrapper });

    act(() => {
      result.current.subscribe('test.>');
    });
    const es = MockEventSource.instanceAt(0);

    unmount();

    expect(es.closed).toBe(true);
  });

  it('messages are prepended and capped to cap value', () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useLiveMessages('env-1'), { wrapper });

    act(() => {
      result.current.subscribe('test');
    });
    const es = MockEventSource.instanceAt(0);

    act(() => {
      for (let i = 0; i < 120; i++) {
        es.emit('message', makeMsg(`s${i}`));
      }
    });

    expect(result.current.messages.length).toBe(100);
    expect(result.current.messages[0]!.subject).toBe('s119');
  });

  it('pause buffers incoming messages and resume flushes them', () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useLiveMessages('env-1'), { wrapper });

    act(() => {
      result.current.subscribe('test');
    });
    const es = MockEventSource.instanceAt(0);

    act(() => {
      es.emit('message', makeMsg('before'));
    });
    expect(result.current.messages.length).toBe(1);

    act(() => {
      result.current.pause();
    });

    act(() => {
      es.emit('message', makeMsg('during-1'));
      es.emit('message', makeMsg('during-2'));
    });

    expect(result.current.messages.length).toBe(1);
    expect(result.current.pendingCount).toBe(2);

    act(() => {
      result.current.resume();
    });

    expect(result.current.pendingCount).toBe(0);
    expect(result.current.messages.length).toBe(3);
  });

  it('pending buffer is capped when paused on a high-volume subject', () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useLiveMessages('env-1'), { wrapper });

    act(() => {
      result.current.subscribe('test');
    });
    const es = MockEventSource.instanceAt(0);

    act(() => {
      result.current.pause();
    });

    act(() => {
      for (let i = 0; i < 150; i++) {
        es.emit('message', makeMsg(`s${i}`));
      }
    });

    expect(result.current.pendingCount).toBeLessThanOrEqual(100);
  });

  it('clear empties the message list', () => {
    const { wrapper } = createQueryWrapper();
    const { result } = renderHook(() => useLiveMessages('env-1'), { wrapper });

    act(() => {
      result.current.subscribe('test');
    });
    const es = MockEventSource.instanceAt(0);

    act(() => {
      es.emit('message', makeMsg());
      es.emit('message', makeMsg());
    });
    expect(result.current.messages.length).toBe(2);

    act(() => {
      result.current.clear();
    });

    expect(result.current.messages.length).toBe(0);
  });
});
