import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { apiClient } from '../../api/client';
import { clearEnvironmentSelections } from '../environments/EnvironmentContext';
import { preloadAppLayout } from './loadAppLayout';
import { AuthContext } from './AuthContext';
import { browserLocation } from './browserLocation';
import type { AuthConfig, AuthUser, LoginRequest } from './types';

const OIDC_LOGIN_PENDING = 'nats-admin:oidcLoginPending';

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

      if (!isDisposed) {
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

        setIsLoading(false);
      }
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
    browserLocation.replace('/dashboard');
  }, []);

  const loginWithOidc = useCallback(() => {
    clearEnvironmentSelections();
    sessionStorage.setItem(OIDC_LOGIN_PENDING, 'true');
    const returnUrl = '/dashboard';
    browserLocation.assign(`${authConfig.oidcLoginPath}?returnUrl=${encodeURIComponent(returnUrl)}`);
  }, [authConfig.oidcLoginPath]);

  const logout = useCallback(async () => {
    const isOidc = user?.authProvider === 'oidc';
    if (!isOidc) await apiClient.post('/auth/logout');

    clearEnvironmentSelections();
    setUser(null);
    sessionChannel.current?.postMessage('/login');

    if (isOidc) {
      const returnUrl = '/login';
      const form = globalThis.document.createElement('form');
      form.method = 'post';
      form.action = `/api/auth/oidc/logout?returnUrl=${encodeURIComponent(returnUrl)}`;

      const cookieValue = globalThis.document.cookie
        .split('; ')
        .find((row) => row.startsWith('XSRF-TOKEN='))
        ?.split('=', 2)[1];

      if (cookieValue) {
        const token = globalThis.document.createElement('input');
        token.type = 'hidden';
        token.name = '__RequestVerificationToken';
        token.value = decodeURIComponent(cookieValue);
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
    (role: string) => user?.roles.includes(role) ?? false,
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

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
