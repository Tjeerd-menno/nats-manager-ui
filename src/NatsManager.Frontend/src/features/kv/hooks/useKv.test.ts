import { createQueryWrapper } from '../../../test-utils';
import { renderHook, waitFor } from '@testing-library/react';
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
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvKeys('env-1', 'qa-bucket') });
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
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvKeys('env-1', 'qa-bucket') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvBucket('env-1', 'qa-bucket') });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.kvBuckets('env-1') });
  });
});
