import { act, renderHook, waitFor } from '@testing-library/react';
import { apiClient } from '../../../api/client';
import { queryKeys } from '../../../api/queryKeys';
import { createQueryWrapper } from '../../../test-utils';
import { usePurgeStream, useStreamMessages, useUpdateStream } from './useJetStream';

afterEach(() => vi.restoreAllMocks());

it.each(['purge', 'trim'])('keeps only retained messages when the initial GET arrives after a %s', async operation => {
  const { queryClient, wrapper } = createQueryWrapper();
  const original = [{ sequence: 1, subject: 'orders.old' }, { sequence: 2, subject: 'orders.latest' }];
  const retained = operation === 'purge' ? [] : original.slice(1);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const get = vi.spyOn(apiClient, 'get')
    .mockImplementationOnce(async () => {
      await pending;
      return { data: original };
    })
    .mockResolvedValue({ data: retained });
  vi.spyOn(apiClient, 'post').mockResolvedValue({ data: null });
  vi.spyOn(apiClient, 'put').mockResolvedValue({ data: null });

  const { result } = renderHook(() => ({
    messages: useStreamMessages('dev', 'orders', 1, 25),
    purge: usePurgeStream('dev'),
    update: useUpdateStream('dev'),
  }), { wrapper });
  expect(get).toHaveBeenCalledTimes(1);

  const write = operation === 'purge'
    ? result.current.purge.mutateAsync('orders')
    : result.current.update.mutateAsync({ name: 'orders', subjects: ['orders.>'], maxMessages: 1 });
  try {
    await waitFor(() => expect(result.current.messages.data).toEqual(retained));
  } finally {
    await act(async () => {
      release();
      await write;
    });
  }

  expect(queryClient.getQueryData(queryKeys.streamMessages('dev', 'orders', 1, 25))).toEqual(retained);
});

it('purging invalidates all message pages and stream lists only within the affected scope', async () => {
  const { queryClient, wrapper } = createQueryWrapper();
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: null });
  const affected = [
    queryKeys.streams('dev'),
    queryKeys.streams('dev', { page: 2 }),
    queryKeys.streamDetail('dev', 'orders'),
    queryKeys.streamMessages('dev', 'orders'),
    queryKeys.streamMessages('dev', 'orders', 25, 10),
  ];
  const unaffected = [
    queryKeys.streams('prod'),
    queryKeys.streamMessages('prod', 'orders'),
    queryKeys.streamMessages('dev', 'returns'),
    queryKeys.streamMessages('dev'),
  ];
  for (const key of [...affected, ...unaffected]) queryClient.setQueryData(key, []);
  const { result } = renderHook(() => usePurgeStream('dev'), { wrapper });
  await act(async () => { await result.current.mutateAsync('orders'); });

  expect(post).toHaveBeenCalledWith(expect.stringContaining('/orders/purge'), null, {
    headers: { 'X-Confirm': 'true' },
  });
  for (const key of affected) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of unaffected) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
});
