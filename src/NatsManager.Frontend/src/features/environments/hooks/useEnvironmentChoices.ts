import { useQueries } from '@tanstack/react-query';
import { environmentDetailQuery, useEnvironments } from './useEnvironments';

export function useEnvironmentChoices(ids: (string | null | undefined)[]) {
  const { data } = useEnvironments({ pageSize: 100 });
  const items = data?.data.items ?? [];
  // Resolve only the requested off-page IDs through the authorized detail endpoint.
  const queries = data?.data.hasNext
    ? [...new Set(ids)]
      .filter((id): id is string => !!id && !items.some(env => env.id === id))
      .map(environmentDetailQuery)
    : [];
  const details = useQueries({ queries });
  return [...items, ...details.flatMap(query => query.isSuccess ? [query.data] : [])];
}
