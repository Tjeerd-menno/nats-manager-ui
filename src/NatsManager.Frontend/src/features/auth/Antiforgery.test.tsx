import { BroadcastChannel as NodeBroadcastChannel } from 'node:worker_threads';
import { act, fireEvent, screen } from '@testing-library/react';
import { apiClient } from '../../api/client';
import { renderWithProviders } from '../../test-utils';
import { AuthProvider } from './AuthProvider';
import { useAuth } from './useAuth';

const originalAdapter = apiClient.defaults.adapter;

function mockSession(token?: string) {
  apiClient.defaults.adapter = async config => ({
    config,
    status: 200,
    statusText: 'OK',
    data: config.url === '/auth/me' ? { username: 'operator', authProvider: 'oidc' } : {},
    headers: { 'x-xsrf-token': config.url === '/auth/me' ? token : 'unrelated' },
  });
}

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
  vi.restoreAllMocks();
});

it('echoes only the session bootstrap token on unsafe same-origin API requests', async () => {
  mockSession('current');
  await apiClient.get('/auth/me');
  const read = await apiClient.get('/environments');
  const write = await apiClient.post('/environments', {});
  const external = await apiClient.delete('https://other.example/api/resource');
  const nonApi = await apiClient.put('/resource', {}, { baseURL: '/other' });

  expect(write.config.headers.get('X-XSRF-TOKEN')).toBe('current');
  expect(write.config.withXSRFToken).toBe(false);
  for (const { config } of [read, external, nonApi]) {
    expect(config.headers.has('X-XSRF-TOKEN')).toBe(false);
  }
});

it('discards the previous token when a new bootstrap response omits it', async () => {
  mockSession('previous');
  await apiClient.get('/auth/me');
  mockSession();
  await apiClient.get('/auth/me');

  const response = await apiClient.post('/auth/logout');
  expect(response.config.headers.has('X-XSRF-TOKEN')).toBe(false);
});

function SignOut() {
  const { user, logout } = useAuth();
  return user && <button onClick={() => void logout()}>Sign out</button>;
}

it('posts the session token in the OIDC logout form without reading a cookie', async () => {
  mockSession('oidc-session');
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(vi.fn());
  renderWithProviders(<AuthProvider><SignOut /></AuthProvider>);

  const signOut = await screen.findByRole('button', { name: 'Sign out' });

  // Another Vitest worker signs out between finding the button and dispatching the click.
  const worker = new NodeBroadcastChannel('nats-admin:session');
  const witness = new NodeBroadcastChannel('nats-admin:session');
  try {
    await act(async () => {
      const delivered = new Promise<void>(resolve => { witness.onmessage = () => resolve(); });
      worker.postMessage('/login');
      await delivered;
    });
  } finally {
    worker.close();
    witness.close();
  }
  fireEvent.click(signOut);

  expect(submit).toHaveBeenCalledOnce();
  const form = submit.mock.contexts[0] as HTMLFormElement;
  form.remove();
  expect(form.method).toBe('post');
  expect(form.action).toContain('/api/auth/oidc/logout?returnUrl=%2Flogin');
  expect(new FormData(form).get('__RequestVerificationToken')).toBe('oidc-session');
});
