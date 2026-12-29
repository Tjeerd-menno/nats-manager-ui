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
import { EnvironmentProvider } from './EnvironmentProvider';
import { browserLocation } from '../auth/browserLocation';

vi.mock('../auth/browserLocation', () => ({ browserLocation: { replace: vi.fn() } }));

function HistoryControls() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { selectedEnvironmentId, selectEnvironment } = useEnvironmentContext();
  return (
    <>
      <output>{pathname} in {selectedEnvironmentId}</output>
      <button onClick={() => navigate(-1)}>Back</button>
      <button onClick={() => navigate(1)}>Forward</button>
      <button onClick={() => selectEnvironment('test')}>Switch</button>
    </>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  sessionStorage.clear();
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

  const nested = await screen.findByRole('button', { name: /folder\/report.*Production/ });
  await user.click(nested);
  expect(screen.getByRole('status')).toHaveTextContent('/ in dev');
  expect(nested).toBeDisabled();
  await user.click(screen.getByRole('button', { name: /folder%2Freport.*Production/ }));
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

  await user.click(await screen.findByRole('button', { name: /orders.*prod/i }));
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
  await user.click(await screen.findByRole('button', { name: /orders.*dev/i }));
  await user.click(screen.getByRole('button', { name: /orders.*prod/i }));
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
