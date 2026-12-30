import { renderHook } from '@testing-library/react';
import { indexResource } from '../collections/resource-index.collection';
import type { GlobalResourceSearchOptions, ResourceIndexItemRecord } from '../types/resource-index-read-model';
import { useGlobalResourceSearch } from './use-global-resource-search';

function add(name: string, overrides: Partial<ResourceIndexItemRecord> = {}) {
  indexResource({
    id: name, name, displayName: name, resourceId: name, resourceType: 'Stream', environmentId: 'dev',
    status: 'Ok', freshness: 'Live', description: null, detailRoute: null,
    searchableText: name.toLowerCase(), lastObservedAtUtc: null, indexedAtUtc: '2026-01-01T00:00:00Z',
    ...overrides,
  });
}

function useMatchingNames(options: GlobalResourceSearchOptions) {
  return useGlobalResourceSearch(options).map(resource => resource.displayName);
}

it('ranks prefixes before word starts and substrings, with independent name and type ordering', () => {
  add('Backorders');
  add('Orders West');
  add('New Orders', { resourceType: 'Service' });
  add('Orders East');
  add('Payments');

  const { result, rerender } = renderHook(useMatchingNames, { initialProps: { query: '  OrDeRs  ' } as GlobalResourceSearchOptions });
  expect(result.current).toEqual(['Orders East', 'Orders West', 'New Orders', 'Backorders']);

  rerender({ query: 'orders', sortBy: 'name' });
  expect(result.current).toEqual(['Backorders', 'New Orders', 'Orders East', 'Orders West']);
  rerender({ query: 'orders', sortBy: 'resourceType' });
  expect(result.current).toEqual(['New Orders', 'Backorders', 'Orders East', 'Orders West']);
});

it('applies all filters together and updates the matches when the environment changes', () => {
  add('Billing dev');
  add('Billing prod', { environmentId: 'prod' });
  add('Billing service', { resourceType: 'Service' });
  add('Billing old', { freshness: 'Stale' });
  add('Billing down', { status: 'Unavailable' });

  const filters = {
    query: 'billing', environmentId: 'dev', resourceType: 'Stream', status: 'Ok', freshness: 'Live',
  } as const;
  const { result, rerender } = renderHook(useMatchingNames, { initialProps: filters as GlobalResourceSearchOptions });
  expect(result.current).toEqual(['Billing dev']);
  rerender({ ...filters, sortBy: 'name' });
  expect(result.current).toEqual(['Billing dev']);
  rerender({ ...filters, sortBy: 'resourceType' });
  expect(result.current).toEqual(['Billing dev']);
  rerender({ ...filters, environmentId: 'prod' });
  expect(result.current).toEqual(['Billing prod']);
  rerender({ ...filters, query: ' B ' });
  expect(result.current).toEqual([]);
});
