import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { environmentDetailQuery, useEnvironments } from './useEnvironments';

const EMPTY_ITEMS: never[] = [];

export function useEnvironmentChoices(ids: (string | null | undefined)[]) {
  const { data } = useEnvironments({ pageSize: 100 });
  const items = data?.data.items ?? EMPTY_ITEMS;
  const hasNext = data?.data.hasNext ?? false;

  const itemIds = useMemo(() => {
    if (!hasNext) return null;
    return new Set(items.map(env => env.id));
  }, [hasNext, items]);

  // Resolve only the requested off-page IDs through the authorized detail endpoint.
  const queries = useMemo(() => {
    if (!itemIds) return [];
    const missingIds = new Set<string>();
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      if (id && !itemIds.has(id)) {
        missingIds.add(id);
      }
    }
    return Array.from(missingIds, environmentDetailQuery);
  }, [ids, itemIds]);

  const details = useQueries({ queries });

  if (details.length === 0) return items;
  return [...items, ...details.flatMap(query => query.isSuccess ? [query.data] : [])];
}
