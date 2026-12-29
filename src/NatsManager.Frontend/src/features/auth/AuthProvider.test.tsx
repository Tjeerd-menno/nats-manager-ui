import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../test-utils';
import { AppProviders } from '../../AppProviders';
import { AuthProvider } from './AuthProvider';
import { useAuth } from './useAuth';
import { apiClient } from '../../api/client';
import { useLocation } from 'react-router-dom';
import { browserLocation } from './browserLocation';

vi.mock('./browserLocation', () => ({ browserLocation: { replace: vi.fn(), assign: vi.fn() } }));

vi.mock('../../api/client', () => ({
  apiClient: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

function AuthStateProbe() {
  const { user, isAuthenticated, isLoading, logout } = useAuth();

  return (
    <div>
      <span data-testid="loading">{isLoading ? 'loading' : 'ready'}</span>
      <span data-testid="authenticated">{isAuthenticated ? 'yes' : 'no'}</span>
      <span data-testid="username">{user?.username ?? 'anonymous'}</span>
      <button onClick={() => void logout()}>Logout</button>
    </div>
  );
}

function RouteAwareAuthProvider() {
  const location = useLocation();
  const skipCurrentUserBootstrap = location.pathname === '/login';
  const authProviderKey = skipCurrentUserBootstrap ? 'public' : 'protected';

  return (
    <AuthProvider
      key={authProviderKey}
      skipCurrentUserBootstrap={skipCurrentUserBootstrap}
    >
      <AuthStateProbe />
    </AuthProvider>
  );
}

describe('AuthProvider', () => {
  const mockGet = vi.mocked(apiClient.get);
  const received = vi.fn();
  let otherTab: BroadcastChannel;

  beforeEach(() => {
    vi.clearAllMocks();
    otherTab = new BroadcastChannel('nats-admin:session');
    otherTab.onmessage = ({ data }) => received(data);
  });

  it('offers configured OIDC sign-in without requesting the current user on /login', async () => {
    mockGet.mockResolvedValue({ data: { oidcEnabled: true, oidcLoginPath: '/api/auth/oidc/login' } });

    renderWithProviders(<AppProviders />, { route: '/login' });

    expect(await screen.findByRole('button', { name: 'Sign in with OpenID Connect' })).toBeVisible();
    expect(mockGet).not.toHaveBeenCalledWith('/auth/me');
  });

  afterEach(() => {
    otherTab.close();
    sessionStorage.clear();
  });

  it.each(['/login', '/dashboard'])('drops the current identity and selection when another tab switches to %s', async (path) => {
    mockGet.mockResolvedValue({ data: { username: 'admin' } });
    sessionStorage.setItem('nats-admin:selectedEnvironmentId', 'env-private');
    renderWithProviders(<RouteAwareAuthProvider />, { route: '/dashboard' });
    await screen.findByText('admin');

    otherTab.postMessage(path);

    await waitFor(() => expect(browserLocation.replace).toHaveBeenCalledWith(path));
    expect(sessionStorage.getItem('nats-admin:selectedEnvironmentId')).toBeNull();
    expect(screen.getByTestId('authenticated')).toHaveTextContent('no');
  });

  it('ends the document and forgets the previous environment on local logout', async () => {
    mockGet.mockResolvedValue({ data: { username: 'admin', authProvider: 'local' } });
    vi.mocked(apiClient.post).mockResolvedValue({ data: null });
    sessionStorage.setItem('nats-admin:selectedEnvironmentId', 'env-private');
    renderWithProviders(<RouteAwareAuthProvider />, { route: '/dashboard' });

    await screen.findByText('admin');
    fireEvent.click(screen.getByRole('button', { name: 'Logout' }));

    await waitFor(() => expect(browserLocation.replace).toHaveBeenCalledWith('/login'));
    await waitFor(() => expect(received).toHaveBeenCalledWith('/login'));
    expect(sessionStorage.getItem('nats-admin:selectedEnvironmentId')).toBeNull();
  });

  it('starts a new document without the previous environment after signing in directly on /login', async () => {
    mockGet.mockResolvedValue({ data: null });
    vi.mocked(apiClient.post).mockResolvedValue({ data: { username: 'operator' } });
    sessionStorage.setItem('nats-admin:selectedEnvironmentId', 'env-private');
    renderWithProviders(<AppProviders />, { route: '/login' });

    fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText(/password/i, { selector: 'input' }), { target: { value: 'example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(browserLocation.replace).toHaveBeenCalledWith('/dashboard'));
    await waitFor(() => expect(received).toHaveBeenCalledWith('/dashboard'));
    expect(sessionStorage.getItem('nats-admin:selectedEnvironmentId')).toBeNull();
  });

  it('notifies other tabs after the identity provider returns an authenticated session', async () => {
    mockGet.mockResolvedValue({ data: { oidcEnabled: true, oidcLoginPath: '/api/auth/oidc/login' } });
    const page = renderWithProviders(<AppProviders />, { route: '/login' });
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with OpenID Connect' }));
    expect(browserLocation.assign).toHaveBeenCalledWith('/api/auth/oidc/login?returnUrl=%2Fdashboard');
    page.unmount();

    mockGet.mockResolvedValue({ data: { username: 'operator', authProvider: 'oidc' } });
    renderWithProviders(<RouteAwareAuthProvider />, { route: '/dashboard' });
    await screen.findByText('operator');

    await waitFor(() => expect(received).toHaveBeenCalledWith('/dashboard'));
  });

  it('loads the current user on protected routes', async () => {
    mockGet.mockResolvedValue({
      data: {
        id: 'user-1',
        username: 'admin',
        displayName: 'Administrator',
        roles: ['Administrator'],
      },
    });

    renderWithProviders(
      <RouteAwareAuthProvider />,
      { route: '/dashboard' },
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('ready');
    });

    expect(mockGet).toHaveBeenCalledWith('/auth/me');
    expect(screen.getByTestId('authenticated')).toHaveTextContent('yes');
    expect(screen.getByTestId('username')).toHaveTextContent('admin');
  });

  it('keeps the user anonymous when the current-user endpoint returns null', async () => {
    mockGet.mockResolvedValue({ data: null });

    renderWithProviders(
      <RouteAwareAuthProvider />,
      { route: '/dashboard' },
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('ready');
    });

    expect(screen.getByTestId('authenticated')).toHaveTextContent('no');
    expect(screen.getByTestId('username')).toHaveTextContent('anonymous');
  });
});
