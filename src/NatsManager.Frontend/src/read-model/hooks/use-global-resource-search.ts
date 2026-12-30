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

    function matchesWithFilters(resource: ResourceIndexItemRecord) {
      if (environmentId && resource.environmentId !== environmentId) return false;
      if (resourceType && resource.resourceType !== resourceType) return false;
      if (status && resource.status !== status) return false;
      if (freshness && resource.freshness !== freshness) return false;
      return resource.searchableText.includes(normalizedQuery);
    }

    const matches: ResourceMatch = environmentId || resourceType || status || freshness
      ? matchesWithFilters
      : resource => resource.searchableText.includes(normalizedQuery);

    // The index is already in display name order, including within each group.
    if (sortBy === 'name') return data.filter(matches);
    if (sortBy === 'resourceType') return groupByType(data, matches);
    return rankByRelevance(data, matches, normalizedQuery);
  }, [data, normalizedQuery, environmentId, freshness, resourceType, sortBy, status]);
}

type ResourceMatch = (resource: ResourceIndexItemRecord) => boolean;

function groupByType(data: ResourceIndexItemRecord[], matches: ResourceMatch) {
  const byType = new Map<string, ResourceIndexItemRecord[]>();
  for (const resource of data) {
    if (!matches(resource)) continue;
    const group = byType.get(resource.resourceType);
    if (group) group.push(resource);
    else byType.set(resource.resourceType, [resource]);
  }

  const result: ResourceIndexItemRecord[] = [];
  for (const type of Array.from(byType.keys()).sort(textCollator.compare)) {
    for (const resource of byType.get(type)!) result.push(resource);
  }
  return result;
}

function rankByRelevance(data: ResourceIndexItemRecord[], matches: ResourceMatch, query: string) {
  const wordQuery = ` ${query}`;
  const prefixes: ResourceIndexItemRecord[] = [];
  const words: ResourceIndexItemRecord[] = [];
  const substrings: ResourceIndexItemRecord[] = [];

  for (const resource of data) {
    if (!matches(resource)) continue;
    const text = resource.searchableText;
    if (text.startsWith(query)) prefixes.push(resource);
    else if (text.includes(wordQuery)) words.push(resource);
    else substrings.push(resource);
  }

  if (words.length === 0 && substrings.length === 0) return prefixes;
  if (prefixes.length === 0 && substrings.length === 0) return words;
  if (prefixes.length === 0 && words.length === 0) return substrings;
  return prefixes.concat(words, substrings);
}
