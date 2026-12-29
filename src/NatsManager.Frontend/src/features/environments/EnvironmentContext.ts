import { createContext, useContext } from 'react';

export const SELECTED_ENVIRONMENT_KEY = 'nats-admin:selectedEnvironmentId';

export function clearEnvironmentSelections() {
  sessionStorage.removeItem(SELECTED_ENVIRONMENT_KEY);
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith(`${SELECTED_ENVIRONMENT_KEY}:`)) sessionStorage.removeItem(key);
  }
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
