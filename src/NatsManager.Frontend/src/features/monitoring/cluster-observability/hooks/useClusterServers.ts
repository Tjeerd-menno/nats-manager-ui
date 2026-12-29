import { useMemo } from 'react';
import type { ServerObservation, ServerStatus } from '../types';
import { useClusterOverview } from './useClusterOverview';

const STATUS_ORDER: Record<ServerStatus, number> = {
  Healthy: 0,
  Warning: 1,
  Stale: 2,
  Unavailable: 3,
  Unknown: 4,
};

const EMPTY_SERVERS: ServerObservation[] = [];

interface IndexedServer {
  server: ServerObservation;
  searchableId: string;
  searchableName: string;
}

interface UseClusterServersOptions {
  search?: string;
}

export function useClusterServers(envId: string, { search = '' }: UseClusterServersOptions = {}) {
  const { data, isLoading, isError, error } = useClusterOverview(envId);

  // Pre-sort and pre-lowercase once per server snapshot so search keystrokes only run an O(N) filter.
  const indexedServers = useMemo<IndexedServer[]>(() => {
    const all = data?.servers;
    if (!all || all.length === 0) return [];

    const sorted = [...all].sort((a, b) => {
      const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (statusDiff !== 0) return statusDiff;
      return a.serverId.localeCompare(b.serverId);
    });

    return sorted.map(server => ({
      server,
      searchableId: server.serverId.toLowerCase(),
      searchableName: (server.serverName ?? '').toLowerCase(),
    }));
  }, [data?.servers]);

  const sortedServers = useMemo(
    () => (indexedServers.length === 0 ? EMPTY_SERVERS : indexedServers.map(item => item.server)),
    [indexedServers],
  );

  const servers = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return sortedServers;

    const filtered: ServerObservation[] = [];
    for (let i = 0; i < indexedServers.length; i += 1) {
      const entry = indexedServers[i]!;
      if (entry.searchableId.includes(term) || entry.searchableName.includes(term)) {
        filtered.push(entry.server);
      }
    }
    return filtered;
  }, [indexedServers, sortedServers, search]);

  return { servers, isLoading, isError, error };
}
