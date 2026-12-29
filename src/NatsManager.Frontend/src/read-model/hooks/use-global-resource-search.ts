import { useMemo, useSyncExternalStore } from 'react';
import { getIndexedResources, subscribeToResources } from '../collections/resource-index.collection';
import type { GlobalResourceSearchOptions, ResourceIndexItemRecord } from '../types/resource-index-read-model';

const MIN_QUERY_LENGTH = 2;
const textCollator = new Intl.Collator(undefined);

export function useGlobalResourceSearch(options: GlobalResourceSearchOptions) {
  const { environmentId, resourceType, status, freshness, sortBy } = options;
  const normalizedQuery = options.query.trim().toLowerCase();
  const data = useSyncExternalStore(
    subscribeToResources,
    () => normalizedQuery.length >= MIN_QUERY_LENGTH ? getIndexedResources() : null,
  );

  return useMemo(() => {
    if (!data) return [];

    // `data` is pre-sorted by displayName in getIndexedResources(), so stable linear scans preserve displayName order with zero sorting.
    if (sortBy === 'name') {
      const filtered: ResourceIndexItemRecord[] = [];
      for (let i = 0; i < data.length; i += 1) {
        const resource = data[i]!;
        if (environmentId && resource.environmentId !== environmentId) continue;
        if (resourceType && resource.resourceType !== resourceType) continue;
        if (status && resource.status !== status) continue;
        if (freshness && resource.freshness !== freshness) continue;
        if (!resource.searchableText.includes(normalizedQuery)) continue;
        filtered.push(resource);
      }
      return filtered;
    }

    if (sortBy === 'resourceType') {
      const byType = new Map<string, ResourceIndexItemRecord[]>();
      for (let i = 0; i < data.length; i += 1) {
        const resource = data[i]!;
        if (environmentId && resource.environmentId !== environmentId) continue;
        if (resourceType && resource.resourceType !== resourceType) continue;
        if (status && resource.status !== status) continue;
        if (freshness && resource.freshness !== freshness) continue;
        if (!resource.searchableText.includes(normalizedQuery)) continue;
        let group = byType.get(resource.resourceType);
        if (!group) {
          group = [];
          byType.set(resource.resourceType, group);
        }
        group.push(resource);
      }

      if (byType.size === 0) return [];
      const sortedTypes = Array.from(byType.keys()).sort((a, b) => textCollator.compare(a, b));
      const result: ResourceIndexItemRecord[] = [];
      for (let i = 0; i < sortedTypes.length; i += 1) {
        const group = byType.get(sortedTypes[i]!)!;
        for (let j = 0; j < group.length; j += 1) {
          result.push(group[j]!);
        }
      }
      return result;
    }

    // Relevance sort: single-pass 3-tier bucketing over pre-sorted data needs zero sorting.
    const wordQuery = ` ${normalizedQuery}`;
    const prefixMatches: ResourceIndexItemRecord[] = [];
    const wordMatches: ResourceIndexItemRecord[] = [];
    const substringMatches: ResourceIndexItemRecord[] = [];

    for (let i = 0; i < data.length; i += 1) {
      const resource = data[i]!;
      if (environmentId && resource.environmentId !== environmentId) continue;
      if (resourceType && resource.resourceType !== resourceType) continue;
      if (status && resource.status !== status) continue;
      if (freshness && resource.freshness !== freshness) continue;
      const text = resource.searchableText;
      if (!text.includes(normalizedQuery)) continue;

      if (text.startsWith(normalizedQuery)) {
        prefixMatches.push(resource);
      } else if (text.includes(wordQuery)) {
        wordMatches.push(resource);
      } else {
        substringMatches.push(resource);
      }
    }

    if (wordMatches.length === 0 && substringMatches.length === 0) return prefixMatches;
    if (prefixMatches.length === 0 && substringMatches.length === 0) return wordMatches;
    if (prefixMatches.length === 0 && wordMatches.length === 0) return substringMatches;

    return [...prefixMatches, ...wordMatches, ...substringMatches];
  }, [data, normalizedQuery, environmentId, freshness, resourceType, sortBy, status]);
}
