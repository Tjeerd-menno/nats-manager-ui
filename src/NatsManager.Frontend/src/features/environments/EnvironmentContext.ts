import { createContext, useContext } from 'react';

export const SELECTED_ENVIRONMENT_KEY = 'nats-admin:selectedEnvironmentId';

export function clearEnvironmentSelections() {
  sessionStorage.removeItem(SELECTED_ENVIRONMENT_KEY);
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith(`${SELECTED_ENVIRONMENT_KEY}:`)) sessionStorage.removeItem(key);
  }
}

export function resourceScope(path: string, search: string) {
  const detail = /^\/(?:jetstream\/streams|kv\/buckets|objectstore\/buckets|services)\/[^/]+/i.test(path);
  const ids = detail ? new URLSearchParams(search).getAll('environmentId') : [];
  const invalid = ids.length > 1 || (ids[0] !== undefined && !/^[\w-]+$/.test(ids[0]));
  return { detail, invalid, id: ids[0] };
}

export interface EnvironmentContextValue {
  selectedEnvironmentId: string | null;
  selectEnvironment: (id: string | null) => void;
}

export const EnvironmentContext = createContext<EnvironmentContextValue | null>(null);

export function useEnvironmentContext() {
  const context = useContext(EnvironmentContext);
  if (!context) {
    throw new Error('useEnvironmentContext must be used within an EnvironmentProvider');
  }

  return context;
}
