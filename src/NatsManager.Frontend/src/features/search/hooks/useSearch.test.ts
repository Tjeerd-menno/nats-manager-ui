import { createQueryWrapper } from '../../../test-utils';
import { syncSearchResults } from '../../../read-model/sync/resource-query-sync';
import { act, renderHook, waitFor } from '@testing-library/react';
import { apiClient } from '../../../api/client';
import { useBookmarks, useCreateBookmark, useDeleteBookmark, usePreferences, useSearch, useSetPreference } from './useSearch';

vi.mock('../../../api/client', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
    put: vi.fn(),
  },
}));

const mockApiClient = vi.mocked(apiClient);

describe('useSearch', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('does not request results until the query has at least two characters', () => {
    const { wrapper } = createQueryWrapper();

    const { result } = renderHook(() => useSearch('a'), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(mockApiClient.get).not.toHaveBeenCalled();
  });

  it('updates local matches while waiting and respects an empty server result', async () => {
    const { wrapper } = createQueryWrapper();
    let finishSearch!: () => void;
    mockApiClient.get.mockReturnValue(new Promise(resolve => {
      finishSearch = () => resolve({ data: [] });
    }));
    const stream = { resourceType: 'Stream', resourceId: 'billing', displayName: 'Billing', environmentId: 'dev' };
    syncSearchResults([stream]);

    const { result } = renderHook(() => useSearch('billing', 'Stream'), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual([stream]));

    const renamed = { ...stream, displayName: 'Billing updates' };
    act(() => syncSearchResults([renamed, { ...stream, resourceType: 'Service' }]));
    await waitFor(() => expect(result.current.data).toEqual([renamed]));

    finishSearch();
    await waitFor(() => expect(result.current.data).toEqual([]));
  });

  it('passes the resource type filter to the search endpoint', async () => {
    const { wrapper } = createQueryWrapper();
    mockApiClient.get.mockResolvedValue({ data: [{ resourceType: 'Stream', resourceId: 'orders', displayName: 'Orders' }] });

    const { result } = renderHook(() => useSearch('orders', 'Stream'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockApiClient.get).toHaveBeenCalledWith('/search', {
      params: { q: 'orders', type: 'Stream' }, signal: expect.any(AbortSignal),
    });
  });
});

describe('bookmark and preference hooks', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('loads bookmarks from the bookmarks endpoint', async () => {
    const { wrapper } = createQueryWrapper();
    mockApiClient.get.mockResolvedValue({ data: [{ id: 'bookmark-1' }] });

    const { result } = renderHook(() => useBookmarks(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockApiClient.get).toHaveBeenCalledWith('/bookmarks');
    expect(result.current.data).toEqual([{ id: 'bookmark-1' }]);
  });

  it('invalidates bookmark queries after creating a bookmark', async () => {
    const { queryClient, wrapper } = createQueryWrapper();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    mockApiClient.post.mockResolvedValue({ data: { id: 'bookmark-1' } });

    const { result } = renderHook(() => useCreateBookmark(), { wrapper });

    result.current.mutate({
      environmentId: 'env-1',
      resourceType: 'Stream',
      resourceId: 'orders',
      displayName: 'Orders',
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockApiClient.post).toHaveBeenCalledWith('/bookmarks', {
      environmentId: 'env-1',
      resourceType: 'Stream',
      resourceId: 'orders',
      displayName: 'Orders',
    });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['bookmarks'] });
  });

  it('invalidates bookmark queries after deleting a bookmark', async () => {
    const { queryClient, wrapper } = createQueryWrapper();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    mockApiClient.delete.mockResolvedValue({ data: undefined });

    const { result } = renderHook(() => useDeleteBookmark(), { wrapper });

    result.current.mutate('bookmark-1');

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockApiClient.delete).toHaveBeenCalledWith('/bookmarks/bookmark-1');
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['bookmarks'] });
  });

  it('loads preferences from the preferences endpoint', async () => {
    const { wrapper } = createQueryWrapper();
    mockApiClient.get.mockResolvedValue({ data: [{ key: 'theme', value: 'dark' }] });

    const { result } = renderHook(() => usePreferences(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockApiClient.get).toHaveBeenCalledWith('/preferences');
    expect(result.current.data).toEqual([{ key: 'theme', value: 'dark' }]);
  });

  it('invalidates preferences after updating one', async () => {
    const { queryClient, wrapper } = createQueryWrapper();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    mockApiClient.put.mockResolvedValue({ data: undefined });

    const { result } = renderHook(() => useSetPreference(), { wrapper });

    result.current.mutate({ key: 'theme', value: 'dark' });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockApiClient.put).toHaveBeenCalledWith('/preferences/theme', { value: 'dark' });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['preferences'] });
  });
});
