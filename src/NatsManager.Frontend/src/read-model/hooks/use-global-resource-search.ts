import { useMemo, useSyncExternalStore } from 'react';
import { getIndexedResources, subscribeToResources } from '../collections/resource-index.collection';
import type { GlobalResourceSearchOptions } from '../types/resource-index-read-model';

const MIN_QUERY_LENGTH = 2;

export function useGlobalResourceSearch(options: GlobalResourceSearchOptions) {
  const normalizedQuery = options.query.trim().toLowerCase();
  const data = useSyncExternalStore(
    subscribeToResources,
    () => normalizedQuery.length >= MIN_QUERY_LENGTH ? getIndexedResources() : null,
  );

  return useMemo(() => {
    if (!data) return [];

    const filtered = data.filter(resource => {
      if (options.environmentId && resource.environmentId !== options.environmentId) return false;
      if (options.resourceType && resource.resourceType !== options.resourceType) return false;
      if (options.status && resource.status !== options.status) return false;
      if (options.freshness && resource.freshness !== options.freshness) return false;
      return resource.searchableText.includes(normalizedQuery);
    });

    return filtered.sort((left, right) => {
      if (options.sortBy === 'resourceType') return left.resourceType.localeCompare(right.resourceType) || left.displayName.localeCompare(right.displayName);
      if (options.sortBy === 'name') return left.displayName.localeCompare(right.displayName);
      return relevance(right.searchableText, normalizedQuery) - relevance(left.searchableText, normalizedQuery)
        || left.displayName.localeCompare(right.displayName);
    });
  }, [data, normalizedQuery, options.environmentId, options.freshness, options.resourceType, options.sortBy, options.status]);
}

function relevance(text: string, query: string) {
  if (!query) return 0;
  if (text.startsWith(query)) return 3;
  if (text.includes(` ${query}`)) return 2;
  return text.includes(query) ? 1 : 0;
}
