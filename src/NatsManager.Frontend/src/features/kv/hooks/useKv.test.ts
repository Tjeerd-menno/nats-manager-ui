import { createQueryWrapper } from '../../../test-utils';
import { act, renderHook, waitFor } from '@testing-library/react';
import { apiClient } from '../../../api/client';
import { queryKeys } from '../../../api/queryKeys';
import { useDeleteKvKey, usePutKvKey } from './useKv';

vi.mock('../../../api/client', () => ({
  apiClient: {
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

const mockApiClient = vi.mocked(apiClient);

it.each(['put', 'delete'])('%s invalidates every search in the changed bucket only', async operation => {
  const { queryClient, wrapper } = createQueryWrapper();
  const all = queryKeys.kvKeys('dev', 'config');
  const filtered = queryKeys.kvKeys('dev', 'config', 'app');
  const otherBucket = queryKeys.kvKeys('dev', 'flags', 'app');
  const otherEnvironment = queryKeys.kvKeys('prod', 'config', 'app');
  for (const key of [all, filtered, otherBucket, otherEnvironment]) {
    queryClient.setQueryData(key, { items: [] });
  }

  mockApiClient.put.mockResolvedValue({ data: { revision: 1 } });
  mockApiClient.delete.mockResolvedValue({ data: undefined });
  const { result } = renderHook(() => ({
    put: usePutKvKey('dev', 'config'),
    delete: useDeleteKvKey('dev', 'config'),
  }), { wrapper });
  await act(async () => {
    if (operation === 'put') await result.current.put.mutateAsync({ key: 'app.name', value: 'updated' });
    else await result.current.delete.mutateAsync('app.name');
  });

  expect(queryClient.getQueryState(all)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(filtered)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(otherBucket)?.isInvalidated).toBe(false);
  expect(queryClient.getQueryState(otherEnvironment)?.isInvalidated).toBe(false);
});

describe('usePutKvKey', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApiClient.put.mockResolvedValue({ data: { revision: 1 } });
  });

  it('invalidates bucket summaries after writing a key', async () => {
    const { queryClient, wrapper } = createQueryWrapper();
    let finishRefresh!: () => void;
    const refresh = new Promise<void>(resolve => { finishRefresh = resolve; });
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries').mockReturnValueOnce(refresh);

    const { result } = renderHook(() => usePutKvKey('env-1', 'qa-bucket'), { wrapper });

    result.current.mutate({ key: 'hello', value: 'world' });

    await waitFor(() => expect(invalidateQueries).toHaveBeenCalledTimes(5));
    expect(queryClient.isMutating()).toBe(1);
    finishRefresh();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvBucket('env-1', 'qa-bucket') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvBuckets('env-1') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvKeysRoot('env-1', 'qa-bucket') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvKey('env-1', 'qa-bucket', 'hello') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvKeyHistory('env-1', 'qa-bucket', 'hello') });
  });
});

describe('useDeleteKvKey', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApiClient.delete.mockResolvedValue({ data: undefined });
  });

  it('invalidates per-key and key-history queries after deleting a key', async () => {
    const { queryClient, wrapper } = createQueryWrapper();
    let finishRefresh!: () => void;
    const refresh = new Promise<void>(resolve => { finishRefresh = resolve; });
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries').mockReturnValueOnce(refresh);

    const { result } = renderHook(() => useDeleteKvKey('env-1', 'qa-bucket'), { wrapper });

    result.current.mutate('my-key');

    await waitFor(() => expect(invalidateQueries).toHaveBeenCalledTimes(5));
    expect(queryClient.isMutating()).toBe(1);
    finishRefresh();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvKey('env-1', 'qa-bucket', 'my-key') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvKeyHistory('env-1', 'qa-bucket', 'my-key') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvKeysRoot('env-1', 'qa-bucket') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvBucket('env-1', 'qa-bucket') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvBuckets('env-1') });
  });
});
