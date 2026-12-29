import { act, renderHook } from '@testing-library/react';
import { apiClient } from '../../../api/client';
import { queryKeys } from '../../../api/queryKeys';
import { createQueryWrapper } from '../../../test-utils';
import { usePurgeStream } from './useJetStream';

afterEach(() => vi.restoreAllMocks());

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
