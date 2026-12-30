import type { QueryClient, QueryKey } from '@tanstack/react-query';

export async function refreshList(client: QueryClient, queryKey: QueryKey) {
  // Invalidation alone reuses a pending first load, which may have read the list before the write.
  await client.cancelQueries({ queryKey });
  return client.invalidateQueries({ queryKey });
}
