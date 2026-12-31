import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Center } from '@mantine/core';
import { isAxiosError } from 'axios';
import { useLocation } from 'react-router-dom';
import { apiClient, getAntiforgeryToken } from '../../api/client';
import { clearEnvironmentSelections } from '../environments/EnvironmentContext';
import { preloadAppLayout } from './loadAppLayout';
import { AuthContext } from './AuthContext';
import { browserLocation } from './browserLocation';
import type { Role } from './roles';
import type { AuthConfig, AuthUser, LoginRequest } from './types';

const OIDC_LOGIN_PENDING = 'nats-admin:oidcLoginPending';

function loginDestination(search: string) {
  const path = new URLSearchParams(search).get('returnUrl');
  if (!path || !/^\/[a-z]/i.test(path) || path.includes('\\')) return '/dashboard';

  const target = new URL(path, globalThis.location.origin);
  const workspace = /^\/(dashboard|environments|monitoring|jetstream|kv|objectstore|services|core-nats|audit|admin)(\/|$)/;
  return workspace.test(target.pathname) ? target.pathname + target.search + target.hash : '/dashboard';
}

const defaultAuthConfig: AuthConfig = {
  oidcEnabled: false,
  oidcLoginPath: '/api/auth/oidc/login',
};

interface AuthProviderProps {
  readonly children: ReactNode;
  readonly skipCurrentUserBootstrap?: boolean;
}

export function AuthProvider({
  children,
  skipCurrentUserBootstrap = false,
}: AuthProviderProps) {
  const { search } = useLocation();
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);
  const signingOut = useRef(false);
  const sessionChannel = useRef<BroadcastChannel | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfig>(defaultAuthConfig);
  const [isLoading, setIsLoading] = useState(() => !skipCurrentUserBootstrap);

  // `skipCurrentUserBootstrap` is a fixed composition-time flag, so the initial
  // `isLoading` value above already covers both paths; the effect only owns the fetch.
  useEffect(() => {
    let isDisposed = false;
    const channel = new BroadcastChannel('nats-admin:session');
    sessionChannel.current = channel;
    channel.onmessage = ({ data }) => {
      if (data !== '/login' && data !== '/dashboard') return;
      isDisposed = true;
      clearEnvironmentSelections();
      setIsLoading(true);
      setUser(null);
      browserLocation.replace(data);
    };

    async function loadAuthState() {
      const [configResult, userResult] = await Promise.allSettled([
        apiClient.get<AuthConfig>('/auth/config'),
        skipCurrentUserBootstrap ? null : apiClient.get<AuthUser | null>('/auth/me'),
      ]);

      if (isDisposed) return;

      if (configResult.status === 'fulfilled' && configResult.value.data) {
        setAuthConfig(configResult.value.data);
      }

      if (userResult.status === 'fulfilled' && userResult.value) {
        setUser(userResult.value.data);
        if (sessionStorage.getItem(OIDC_LOGIN_PENDING)) {
          sessionStorage.removeItem(OIDC_LOGIN_PENDING);
          if (userResult.value.data?.authProvider === 'oidc') channel.postMessage('/dashboard');
        }
      }

      if (userResult.status === 'rejected') {
        const error = userResult.reason;
        if (!isAxiosError(error) || error.response?.status !== 401) setSessionCheckFailed(true);
      }
      setIsLoading(false);
    }

    if (!skipCurrentUserBootstrap) preloadAppLayout();
    void loadAuthState();

    return () => {
      isDisposed = true;
      channel.close();
      sessionChannel.current = null;
    };
  }, [skipCurrentUserBootstrap]);

  const login = useCallback(async (credentials: LoginRequest) => {
    await apiClient.post('/auth/login', credentials);
    clearEnvironmentSelections();
    sessionChannel.current?.postMessage('/dashboard');
    browserLocation.replace(loginDestination(search));
  }, [search]);

  const loginWithOidc = useCallback(() => {
    clearEnvironmentSelections();
    sessionStorage.setItem(OIDC_LOGIN_PENDING, 'true');
    const returnUrl = loginDestination(search);
    browserLocation.assign(`${authConfig.oidcLoginPath}?returnUrl=${encodeURIComponent(returnUrl)}`);
  }, [authConfig.oidcLoginPath, search]);

  const logout = useCallback(async () => {
    const isOidc = user?.authProvider === 'oidc';
    if (signingOut.current) return;
    signingOut.current = true;
    if (!isOidc) {
      try {
        await apiClient.post('/auth/logout');
      } catch {
        signingOut.current = false;
        const { showError } = await import('../../shared/notifications');
        showError('Could not confirm sign-out. Check your connection and try again.');
        return;
      }
    }

    clearEnvironmentSelections();
    setUser(null);
    sessionChannel.current?.postMessage('/login');

    if (isOidc) {
      const returnUrl = '/login';
      const form = globalThis.document.createElement('form');
      form.method = 'post';
      form.action = `/api/auth/oidc/logout?returnUrl=${encodeURIComponent(returnUrl)}`;

      const requestToken = getAntiforgeryToken();
      if (requestToken) {
        const token = globalThis.document.createElement('input');
        token.type = 'hidden';
        token.name = '__RequestVerificationToken';
        token.value = requestToken;
        form.appendChild(token);
      }

      globalThis.document.body.appendChild(form);
      form.submit();
      return;
    }

    // A new document isolates the next session from caches and late responses.
    browserLocation.replace('/login');
  }, [user?.authProvider]);

  const hasRole = useCallback(
    (role: Role) => user?.roles.includes(role) ?? false,
    [user]
  );

  const value = useMemo(() => ({
    user,
    authConfig,
    isLoading,
    isAuthenticated: user !== null,
    login,
    loginWithOidc,
    logout,
    hasRole,
  }), [user, authConfig, isLoading, login, loginWithOidc, logout, hasRole]);

  if (sessionCheckFailed) {
    return (
      <Center mih="100vh">
        <Alert color="red" title="Could not verify your session">
          Check your connection and try again.
          <Button display="block" mt="sm" onClick={() => browserLocation.reload()}>Retry</Button>
        </Alert>
      </Center>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
