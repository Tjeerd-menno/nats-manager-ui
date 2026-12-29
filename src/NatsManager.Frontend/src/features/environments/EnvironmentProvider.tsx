import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { EnvironmentContext, SELECTED_ENVIRONMENT_KEY } from './EnvironmentContext';

export function EnvironmentProvider({ children }: { readonly children: ReactNode }) {
  const { key, state } = useLocation();
  const navigationType = useNavigationType();
  // BrowserRouter gives every direct visit the same "default" key, even across documents.
  const [initialKey] = useState(() => crypto.getRandomValues(new Uint32Array(2)).join('-'));
  const entry = key === 'default' ? history.state?.natsEntry ?? initialKey : key;
  const entryKey = `${SELECTED_ENVIRONMENT_KEY}:${entry}`;
  const [selection, setSelection] = useState<{ entryKey: string; id: string | null }>();
  const selectEnvironment = useCallback((id: string | null) => {
    setSelection({ entryKey, id });
  }, [entryKey]);

  // A POP may belong to a prior login. Only trust targets from new bookmark pushes.
  const target = navigationType === 'PUSH' ? state?.environmentId : null;
  const selectedEnvironmentId = selection?.entryKey === entryKey
    ? selection.id
    : (sessionStorage.getItem(entryKey) ?? target ?? sessionStorage.getItem(SELECTED_ENVIRONMENT_KEY)) || null;

  useLayoutEffect(() => {
    if (key === 'default' && !history.state?.natsEntry) {
      history.replaceState({ ...history.state, natsEntry: entry }, '');
    }
    sessionStorage.setItem(entryKey, selectedEnvironmentId ?? '');
    if (selectedEnvironmentId) {
      sessionStorage.setItem(SELECTED_ENVIRONMENT_KEY, selectedEnvironmentId);
    } else {
      sessionStorage.removeItem(SELECTED_ENVIRONMENT_KEY);
    }
  }, [key, entry, entryKey, selectedEnvironmentId]);

  const value = useMemo(
    () => ({ selectedEnvironmentId, selectEnvironment }),
    [selectedEnvironmentId, selectEnvironment],
  );

  return (
    <EnvironmentContext.Provider value={value}>
      {children}
    </EnvironmentContext.Provider>
  );
}
