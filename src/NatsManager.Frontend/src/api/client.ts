import axios from 'axios';
import type { DataFreshness, ProblemDetails } from './types';

export const apiClient = axios.create({
  baseURL: '/api',
  withCredentials: true,
  withXSRFToken: false,
  headers: {
    'Content-Type': 'application/json',
  },
});

let antiforgeryToken: string | undefined;

export function getAntiforgeryToken() {
  return antiforgeryToken;
}

apiClient.interceptors.request.use(config => {
  if (antiforgeryToken && ['post', 'put', 'patch', 'delete'].includes(config.method ?? '')) {
    const target = new URL(apiClient.getUri(config), globalThis.location.href);
    if (target.origin === globalThis.location.origin && target.pathname.startsWith('/api/')) {
      config.headers.set('X-XSRF-TOKEN', antiforgeryToken);
    }
  }
  return config;
});

apiClient.interceptors.response.use(
  response => {
    const { config } = response;
    if (config.method === 'get' && config.url === '/auth/me' && config.baseURL === '/api') {
      antiforgeryToken = response.headers['x-xsrf-token'];
    }
    return response;
  },
  (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      // Don't redirect on initial auth check or when already on login page
      const isAuthCheck = error.config?.url === '/auth/me';
      const isOnLoginPage = window.location.pathname === '/login';
      if (!isAuthCheck && !isOnLoginPage) {
        const { pathname, search, hash } = window.location;
        window.location.href = `/login?returnUrl=${encodeURIComponent(pathname + search + hash)}`;
      }
    }
    return Promise.reject(error);
  }
);

export function extractProblemDetails(error: unknown): ProblemDetails | null {
  if (axios.isAxiosError(error) && error.response?.data) {
    return error.response.data as ProblemDetails;
  }
  return null;
}

export function extractDataFreshness(headers: Record<string, unknown> = {}): DataFreshness {
  const freshness = headers['x-data-freshness'];
  const timestamp = headers['x-data-timestamp'];
  return {
    freshness: freshness === 'live' || freshness === 'recent' || freshness === 'stale' ? freshness : 'unknown',
    timestamp: typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp)) ? timestamp : undefined,
  };
}
