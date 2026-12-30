import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { renderWithProviders } from '../../test-utils';
import { AuthProvider } from '../auth/AuthProvider';
import { useAuth } from '../auth/useAuth';
import ObjectStorePage from '../objectstore/ObjectStorePage';
import { BookmarkList } from '../search/SearchPage';
import { SELECTED_ENVIRONMENT_KEY, useEnvironmentContext } from './EnvironmentContext';
import { ResourceOutlet } from './ResourceOutlet';
import { EnvironmentProvider } from './EnvironmentProvider';
import { browserLocation } from '../auth/browserLocation';

vi.mock('../../shared/useCanOperate', () => ({ useCanOperate: (id: string) => id === 'prod' }));
vi.mock('../auth/browserLocation', () => ({ browserLocation: { replace: vi.fn() } }));

function HistoryControls() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { selectedEnvironmentId, selectEnvironment } = useEnvironmentContext();
  return (
    <>
      <span data-testid="query">{search}</span>
      <output>{pathname} in {selectedEnvironmentId}</output>
      <button onClick={() => navigate(-1)}>Back</button>
      <button onClick={() => navigate(1)}>Forward</button>
      <button onClick={() => navigate('/jetstream/streams')}>Streams</button>
      <button onClick={() => navigate('?search=orders', { replace: true })}>Filter</button>
      <button onClick={() => selectEnvironment('test')}>Switch</button>
    </>
  );
}

it('opens a shared resource in its linked environment and keeps instance parameters on switch', async () => {
  sessionStorage.setItem(SELECTED_ENVIRONMENT_KEY, 'dev');
  const get = vi.spyOn(apiClient, 'get').mockImplementation(async url => ({
    data: { id: url.split('/').pop(), name: 'Production' },
  }));
  renderWithProviders(
    <EnvironmentProvider>
      <HistoryControls />
      <Routes><Route element={<ResourceOutlet />}><Route path="/services/:name" element={<p>Verified</p>} /></Route></Routes>
    </EnvironmentProvider>,
    { route: '/services/orders?instance=node1&environmentId=prod' },
  );
  expect(await screen.findByText('Verified')).toBeVisible();
  expect(get.mock.calls.map(([url]) => url)).toEqual(['/environments/prod']);
  await userEvent.click(screen.getByText('Switch'));
  expect(screen.getByTestId('query')).toHaveTextContent('?instance=node1&environmentId=test');
  expect(await screen.findByText('Verified')).toBeVisible();
});

it('rejects ambiguous targets without overwriting the current environment', () => {
  sessionStorage.setItem(SELECTED_ENVIRONMENT_KEY, 'dev');
  const get = vi.spyOn(apiClient, 'get');
  renderWithProviders(
    <EnvironmentProvider><ResourceOutlet /></EnvironmentProvider>,
    { route: '/jetstream/streams/orders?environmentId=prod&environmentId=dev' },
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Invalid environment link');
  expect(get).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(SELECTED_ENVIRONMENT_KEY)).toBe('dev');
});

it('blocks access to an unverified environment without loading a same-name resource', async () => {
  sessionStorage.setItem(SELECTED_ENVIRONMENT_KEY, 'dev');
  vi.spyOn(apiClient, 'get').mockRejectedValue({ isAxiosError: true, response: { status: 403 } });
  renderWithProviders(
    <EnvironmentProvider>
      <Routes><Route element={<ResourceOutlet />}><Route path="*" element={<p>Private data</p>} /></Route></Routes>
    </EnvironmentProvider>,
    { route: '/jetstream/streams/orders?environmentId=prod' },
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('do not have access');
  expect(screen.queryByText('Private data')).not.toBeInTheDocument();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  sessionStorage.clear();
});

it.each([
  ['/environments/prod/monitoring/cluster', '/environments/test/monitoring/cluster'],
  ['/environments/prod/relationships', '/dashboard'],
])('synchronizes %s with the selector and browser history', async (route, destination) => {
  const user = userEvent.setup();
  sessionStorage.setItem(SELECTED_ENVIRONMENT_KEY, 'dev');
  renderWithProviders(<EnvironmentProvider><HistoryControls /></EnvironmentProvider>, { route });
  expect(screen.getByRole('status')).toHaveTextContent(route + ' in prod');
  await user.click(screen.getByText('Switch'));
  expect(screen.getByRole('status')).toHaveTextContent(destination + ' in test');
  await user.click(screen.getByText('Back'));
  expect(screen.getByRole('status')).toHaveTextContent(route + ' in prod');
});

it('retires replaced filter entries while keeping environment history for Back and Forward', async () => {
  const user = userEvent.setup();
  sessionStorage.setItem(SELECTED_ENVIRONMENT_KEY, 'dev');
  renderWithProviders(<EnvironmentProvider><HistoryControls /></EnvironmentProvider>, { route: '/dashboard' });
  await user.click(screen.getByText('Streams'));
  await user.click(screen.getByText('Switch'));
  await user.click(screen.getByText('Filter'));
  await user.click(screen.getByText('Filter'));
  expect(Object.keys(sessionStorage).filter(key => key.startsWith(SELECTED_ENVIRONMENT_KEY + ':'))).toHaveLength(2);
  await user.click(screen.getByText('Back'));
  expect(screen.getByRole('status')).toHaveTextContent('/dashboard in dev');
  await user.click(screen.getByText('Forward'));
  expect(screen.getByRole('status')).toHaveTextContent('/jetstream/streams in test');
});

it('keeps the active environment for an unaddressable object but opens a literal %2F bookmark', async () => {
  const user = userEvent.setup();
  sessionStorage.setItem(SELECTED_ENVIRONMENT_KEY, 'dev');
  const bookmarks = ['folder/report', 'folder%2Freport'].map(name => ({
    id: name, environmentId: 'prod', resourceType: 'ObjectItem', resourceId: `assets/${name}`, displayName: name,
  }));
  vi.spyOn(apiClient, 'get').mockImplementation(async url => {
    if (url === '/bookmarks') return { data: bookmarks };
    if (url === '/environments') return { data: { items: [{ id: 'prod', name: 'Production' }] }, headers: {} };
    if (url === '/environments/prod/objectstore/buckets/assets/objects/folder%252Freport') {
      return { data: { name: 'folder%2Freport', size: 12, chunks: 1 } };
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  renderWithProviders(
    <EnvironmentProvider>
      <HistoryControls />
      <Routes>
        <Route path="/" element={<BookmarkList />} />
        <Route path="/objectstore/buckets/:bucketName/objects/:objectName" element={<ObjectStorePage />} />
      </Routes>
    </EnvironmentProvider>,
  );

  const nested = await screen.findByRole('button', { name: /^folder\/report.*Production/ });
  await user.click(nested);
  expect(screen.getByRole('status')).toHaveTextContent('/ in dev');
  expect(nested).toBeDisabled();
  await user.click(screen.getByRole('button', { name: /^folder%2Freport.*Production/ }));
  expect(await screen.findByRole('heading', { name: 'folder%2Freport' })).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent('/objectstore/buckets/assets/objects/folder%252Freport in prod');
});

it('restores each environment across same-path bookmark navigation and manual switches', async () => {
  const user = userEvent.setup();
  sessionStorage.setItem(SELECTED_ENVIRONMENT_KEY, 'dev');
  const items = ['dev', 'prod', 'test'].map(id => ({ id, name: id }));
  const bookmark = { id: '1', environmentId: 'prod', resourceType: 'Stream', resourceId: 'orders', displayName: 'Orders' };
  vi.spyOn(apiClient, 'get').mockImplementation(async url => ({
    data: url === '/bookmarks' ? [bookmark] : { items }, headers: {},
  }));

  renderWithProviders(
    <EnvironmentProvider><BookmarkList /><HistoryControls /></EnvironmentProvider>,
    { route: '/jetstream/streams/orders' },
  );

  await user.click(await screen.findByRole('button', { name: /^orders.*prod/i }));
  expect(screen.getByRole('status')).toHaveTextContent('/jetstream/streams/orders in prod');
  await user.click(screen.getByText('Back'));
  expect(screen.getByRole('status')).toHaveTextContent('/jetstream/streams/orders in dev');
  await user.click(screen.getByText('Switch'));
  expect(screen.getByRole('status')).toHaveTextContent('in test');
  await user.click(screen.getByText('Forward'));
  expect(screen.getByRole('status')).toHaveTextContent('in prod');
  await user.click(screen.getByText('Back'));
  expect(screen.getByRole('status')).toHaveTextContent('in test');
});

it('restores same-path bookmark targets and manual overrides after the provider remounts', async () => {
  const user = userEvent.setup();
  const items = ['dev', 'prod'].map(id => ({ id, name: id }));
  const bookmarks = items.map(({ id }) => ({
    id, environmentId: id, resourceType: 'Stream', resourceId: 'orders', displayName: 'Orders',
  }));
  vi.spyOn(apiClient, 'get').mockImplementation(async url => ({
    data: url === '/bookmarks' ? bookmarks : { items }, headers: {},
  }));

  const page = (visit: number) => (
    <EnvironmentProvider key={visit}><BookmarkList /><HistoryControls /></EnvironmentProvider>
  );
  const { rerender } = renderWithProviders(page(1));
  expect(await screen.findByRole('button', { name: 'Remove bookmark Orders from dev' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Remove bookmark Orders from prod' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: /^orders.*dev/i }));
  await user.click(screen.getByRole('button', { name: /^orders.*prod/i }));
  expect(screen.getByRole('status')).toHaveTextContent('/jetstream/streams/orders in prod');

  rerender(page(2));
  await user.click(screen.getByText('Back'));
  expect(screen.getByRole('status')).toHaveTextContent('/jetstream/streams/orders in dev');
  await user.click(screen.getByText('Switch'));
  await user.click(screen.getByText('Forward'));
  expect(screen.getByRole('status')).toHaveTextContent('/jetstream/streams/orders in prod');

  rerender(page(3));
  await user.click(screen.getByText('Back'));
  expect(screen.getByRole('status')).toHaveTextContent('/jetstream/streams/orders in test');
});

it('forgets saved history entries after logout even if a different account revisits the page', async () => {
  const user = userEvent.setup();
  let username = 'alice';
  vi.spyOn(apiClient, 'get').mockImplementation(async url => ({
    data: url === '/auth/me' ? { username } : {},
  }));
  vi.spyOn(apiClient, 'post').mockResolvedValue({ data: null });

  function Session() {
    const { user, logout } = useAuth();
    return (
      <EnvironmentProvider>
        <HistoryControls />
        <button onClick={() => void logout()}>Logout {user?.username}</button>
      </EnvironmentProvider>
    );
  }

  const page = () => renderWithProviders(<AuthProvider><Session /></AuthProvider>, { route: '/dashboard' });
  const first = page();
  await user.click(screen.getByText('Switch'));
  expect(screen.getByRole('status')).toHaveTextContent('/dashboard in test');
  await user.click(await screen.findByText('Logout alice'));
  expect(browserLocation.replace).toHaveBeenCalledWith('/login');
  first.unmount();

  username = 'bob';
  page();
  await screen.findByText('Logout bob');
  expect(screen.getByRole('status')).toHaveTextContent(/^\/dashboard in$/);
});
