import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useMatch, useNavigate, useNavigationType } from 'react-router-dom';
import { EnvironmentContext, resourceScope, SELECTED_ENVIRONMENT_KEY } from './EnvironmentContext';

export function EnvironmentProvider({ children }: { readonly children: ReactNode }) {
  const { key, state, pathname, search, hash } = useLocation();
  const { detail, invalid: invalidScope, id: linkedId } = resourceScope(pathname, search);
  const navigate = useNavigate();
  const cluster = useMatch('/environments/:envId/monitoring/cluster');
  const map = useMatch('/environments/:envId/relationships');
  const routeId = (cluster ?? map)?.params.envId;
  const navigationType = useNavigationType();
  // BrowserRouter gives every direct visit the same "default" key, even across documents.
  const [initialKey] = useState(() => crypto.getRandomValues(new Uint32Array(2)).join('-'));
  const entry = key === 'default' ? history.state?.natsEntry ?? initialKey : key;
  const entryKey = `${SELECTED_ENVIRONMENT_KEY}:${entry}`;
  const previousKey = useRef(entryKey);
  const [selection, setSelection] = useState<{ entryKey: string; id: string | null }>();
  const selectEnvironment = useCallback((id: string | null) => {
    if (invalidScope) {
      void navigate('/dashboard', { state: { environmentId: id } });
      return;
    }
    if (routeId) {
      // A graph belongs to one environment. Never carry its selection into another.
      const path = id && cluster ? `/environments/${id}/monitoring/cluster` : '/dashboard';
      void navigate(path, { state: { environmentId: id } });
      return;
    }
    setSelection({ entryKey, id });
  }, [entryKey, routeId, cluster, navigate, invalidScope]);

  // A POP may belong to a prior login. Only trust targets from new bookmark pushes.
  const target = navigationType === 'PUSH' ? state?.environmentId : undefined;
  const savedId = sessionStorage.getItem(entryKey) ?? (target === null ? '' : target) ?? sessionStorage.getItem(SELECTED_ENVIRONMENT_KEY);
  const currentId = selection?.entryKey === entryKey ? selection.id : linkedId ?? (savedId || null);
  const selectedEnvironmentId = invalidScope ? null : routeId ?? currentId;

  // Replace only this entry so Back still visits the list with its original filters.
  useEffect(() => {
    if (!detail || invalidScope) return;
    const params = new URLSearchParams(search);
    if (params.get('environmentId') === selectedEnvironmentId) return;
    if (selectedEnvironmentId) params.set('environmentId', selectedEnvironmentId);
    else params.delete('environmentId');
    void navigate({ pathname, search: params.toString(), hash }, { replace: true, state });
  }, [detail, invalidScope, selectedEnvironmentId, pathname, search, hash, navigate, state]);

  useLayoutEffect(() => {
    if (invalidScope) return;
    if (key === 'default' && !history.state?.natsEntry) {
      history.replaceState({ ...history.state, natsEntry: entry }, '');
    }
    if (navigationType === 'REPLACE' && previousKey.current !== entryKey) {
      sessionStorage.removeItem(previousKey.current);
    }
    previousKey.current = entryKey;
    sessionStorage.setItem(entryKey, selectedEnvironmentId ?? '');
    if (selectedEnvironmentId) {
      sessionStorage.setItem(SELECTED_ENVIRONMENT_KEY, selectedEnvironmentId);
    } else {
      sessionStorage.removeItem(SELECTED_ENVIRONMENT_KEY);
    }
  }, [key, entry, entryKey, selectedEnvironmentId, navigationType, invalidScope]);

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
