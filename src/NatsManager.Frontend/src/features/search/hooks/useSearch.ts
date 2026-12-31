import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../../api/client';
import { queryKeys } from '../../../api/queryKeys';
import { refreshList } from '../../../api/refreshList';
import type { SearchResult, BookmarkDto, UserPreferenceDto, CreateBookmarkRequest } from '../types';
import { useGlobalResourceSearch } from '../../../read-model/hooks/use-global-resource-search';
import { syncSearchResults } from '../../../read-model/sync/resource-query-sync';

export function useSearch(query: string, resourceType?: string) {
  const serverSearch = useQuery({
    queryKey: queryKeys.search(query, resourceType),
    queryFn: async ({ signal }) => {
      const params: Record<string, string> = { q: query };
      if (resourceType) params.type = resourceType;
      const res = await apiClient.get<SearchResult[]>('/search', { params, signal });
      syncSearchResults(res.data);
      return res.data;
    },
    enabled: query.length >= 2,
  });

  // Skip local resource-index subscription and sorting once server results are available.
  const useLocalFallback = serverSearch.data === undefined;
  const localSearch = useGlobalResourceSearch({
    query: useLocalFallback ? query : '',
    resourceType: resourceType ?? null,
    sortBy: 'relevance',
  });

  const localResults = useMemo<SearchResult[] | undefined>(() => {
    if (!useLocalFallback || localSearch.length === 0) return undefined;
    return localSearch.map(result => ({
      resourceType: result.resourceType,
      resourceId: result.resourceId,
      displayName: result.displayName,
      environmentId: result.environmentId,
      description: result.description ?? undefined,
    }));
  }, [useLocalFallback, localSearch]);

  return {
    ...serverSearch,
    data: serverSearch.data ?? localResults,
  };
}

export function useBookmarks() {
  return useQuery({
    queryKey: queryKeys.bookmarks(),
    queryFn: async () => {
      const res = await apiClient.get<BookmarkDto[]>('/bookmarks');
      return res.data;
    },
  });
}

function useInvalidateBookmarks() {
  const queryClient = useQueryClient();
  return () => Promise.all([queryKeys.bookmarks(), queryKeys.searchRoot()].map(queryKey => refreshList(queryClient, queryKey)));
}

export function useCreateBookmark() {
  const invalidate = useInvalidateBookmarks();
  return useMutation({
    mutationFn: async (data: CreateBookmarkRequest) => {
      await apiClient.post('/bookmarks', data);
    },
    onSuccess: invalidate,
  });
}

export function useDeleteBookmark() {
  const invalidate = useInvalidateBookmarks();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/bookmarks/${id}`);
    },
    onSuccess: invalidate,
  });
}

export function usePreferences() {
  return useQuery({
    queryKey: queryKeys.preferences(),
    queryFn: async () => {
      const res = await apiClient.get<UserPreferenceDto[]>('/preferences');
      return res.data;
    },
  });
}

export function useSetPreference() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ key, value }: { key: string; value: string }) => {
      await apiClient.put(`/preferences/${key}`, { value });
    },
    onSuccess: () => refreshList(queryClient, queryKeys.preferences()),
  });
}
