import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { renderWithProviders } from '../../test-utils';
import { EnvironmentContext } from '../environments/EnvironmentContext';
import KvPage from './KvPage';

const buckets = '/environments/env-1/kv/buckets';
const keys = `${buckets}/config/keys`;
const bucket = { bucketName: 'config', keyCount: 3, byteCount: 1024, history: 3, ttl: 30 };
const entries = [
  { key: 'app.name', revision: 5, operation: 'Put', size: 3, createdAt: '2026-01-03T00:00:00Z' },
  { key: 'expired', revision: 4, operation: 'Del', size: 0, createdAt: '2026-01-02T00:00:00Z' },
  { key: 'removed', revision: 3, operation: 'Purge', size: 0, createdAt: '2026-01-01T00:00:00Z' },
];

function openKv(route: string) {
  renderWithProviders(
    <EnvironmentContext.Provider value={{ selectedEnvironmentId: 'env-1', selectEnvironment: vi.fn() }}>
      <Routes>
        <Route path="/kv/buckets/:bucketName?/keys?/:keyName?" element={<KvPage />} />
      </Routes>
    </EnvironmentContext.Provider>,
    { route },
  );
}

afterEach(() => vi.restoreAllMocks());

it('searches within the selected bucket and opens a key with its operation history', async () => {
  const user = userEvent.setup();
  const get = vi.spyOn(apiClient, 'get').mockImplementation(async (url, config) => {
    if (url === buckets) return { data: { items: [bucket] } };
    if (url === `${buckets}/config`) return { data: bucket };
    if (url === keys) {
      const params = config?.params;
      const filtered = params && typeof params === 'object' && 'search' in params;
      return { data: { items: filtered ? entries.slice(0, 1) : entries } };
    }
    if (url === `${keys}/app.name`) return { data: { ...entries[0], value: 'YXBw' } };
    if (url === `${keys}/app.name/history`) {
      return { data: { items: entries.map(({ revision, operation, size, createdAt }) => ({ revision, operation, size, createdAt })) } };
    }
    throw new Error(`Unexpected request ${url}`);
  });
  openKv('/kv/buckets');
  await user.click(await screen.findByText('config'));
  expect(await screen.findByText('expired')).toBeVisible();
  expect(screen.getByText('30s')).toBeVisible();
  expect(screen.getByText('Purge')).toBeVisible();

  await user.type(screen.getByPlaceholderText('Search keys...'), 'a');
  const key = await screen.findByText('app.name');
  expect(screen.queryByText('expired')).not.toBeInTheDocument();
  await user.click(key);
  expect(get).toHaveBeenCalledWith(keys, { params: { search: 'a' } });
  expect(await screen.findByText('app')).toBeVisible();
  const history = within(screen.getByRole('table'));
  await history.findByRole('cell', { name: 'Put' });
  for (const entry of entries) {
    expect(history.getByRole('row', { name: new RegExp(`^${entry.revision} ${entry.operation} `) })).toBeVisible();
  }
});

it('shows a non-expiring empty bucket and allows cancelling key creation', async () => {
  const user = userEvent.setup();
  vi.spyOn(apiClient, 'get').mockImplementation(async url => ({
    data: url === keys ? { items: [] } : { ...bucket, keyCount: 0, byteCount: 0, ttl: null },
  }));
  openKv('/kv/buckets/config');
  expect(screen.getByText('Loading bucket details...')).toBeInTheDocument();
  expect(await screen.findByText('None')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Add Key' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Create Key');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('does not offer edits or deletion for a missing key', async () => {
  vi.spyOn(apiClient, 'get').mockRejectedValue({ isAxiosError: true, response: { status: 404 } });
  openKv('/kv/buckets/config/keys/gone');
  expect(await screen.findByText('Key not found')).toBeVisible();
  expect(screen.queryByRole('button', { name: /edit|delete/i })).not.toBeInTheDocument();
});
