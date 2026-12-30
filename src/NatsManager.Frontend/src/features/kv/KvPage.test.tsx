import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { renderWithProviders } from '../../test-utils';
import { EnvironmentContext } from '../environments/EnvironmentContext';
import KvPage from './KvPage';
import { useCanOperate } from '../../shared/useCanOperate';

vi.mock('../../shared/useCanOperate', () => ({ useCanOperate: vi.fn(() => true) }));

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

it('shows bucket metadata without requesting keys for readers', async () => {
  vi.mocked(useCanOperate).mockReturnValueOnce(false);
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: bucket });
  openKv('/kv/buckets/config');
  expect(await screen.findByText(/operator access/)).toBeVisible();
  expect(screen.getByText('30s')).toBeVisible();
  expect(get).toHaveBeenCalledExactlyOnceWith(`${buckets}/config`);
  expect(screen.queryByRole('button', { name: 'Add Key' })).not.toBeInTheDocument();
});

it('does not request a key or history from a read-only deep link', () => {
  vi.mocked(useCanOperate).mockReturnValueOnce(false);
  const get = vi.spyOn(apiClient, 'get');
  openKv('/kv/buckets/config/keys/app.name');
  expect(screen.getByText(/operator access/)).toBeVisible();
  expect(get).not.toHaveBeenCalled();
});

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
  const open = await screen.findByRole('link', { name: 'config' });
  screen.getByRole('button', { name: 'Create Bucket' }).focus();
  await user.tab();
  expect(open).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Delete config' })).toHaveFocus();
  await user.tab({ shift: true });
  await user.keyboard('{Enter}');
  expect(await screen.findByText('expired')).toBeVisible();
  expect(screen.getByText('30s')).toBeVisible();
  expect(screen.getByText('Purge')).toBeVisible();

  await user.type(screen.getByPlaceholderText('Search keys...'), 'a');
  const key = await screen.findByText('app.name');
  expect(screen.queryByText('expired')).not.toBeInTheDocument();
  await user.click(key);
  expect(get).toHaveBeenCalledWith(keys, expect.objectContaining({ params: { search: 'a' } }));
  expect(await screen.findByText('app')).toBeVisible();
  const history = within(screen.getByRole('table'));
  await history.findByRole('cell', { name: 'Put' });
  for (const entry of entries) {
    expect(history.getByRole('row', { name: new RegExp(`^${entry.revision} ${entry.operation} `) })).toBeVisible();
  }
});

it('debounces key searches, cancels superseded queries and clears an empty result', async () => {
  const user = userEvent.setup();
  const get = vi.spyOn(apiClient, 'get').mockImplementation(async (url, config) => {
    if (url !== keys) return { data: bucket };
    const params = config?.params;
    const search = params && typeof params === 'object' && 'search' in params ? params.search : undefined;
    if (search === 'region') return new Promise(() => {});
    return { data: { items: search ? [] : entries } };
  });
  openKv('/kv/buckets/config');
  await screen.findByText('app.name');
  const input = screen.getByRole('textbox', { name: 'Search keys' });
  await user.type(input, 'region');
  expect(screen.queryByText('app.name')).not.toBeInTheDocument();
  const listRequests = () => get.mock.calls.filter(([url]) => url === keys);
  await waitFor(() => expect(listRequests()).toHaveLength(2));
  expect(listRequests()[1]?.[1]?.params).toEqual({ search: 'region' });
  await user.type(input, 's');
  expect(await screen.findByText('No keys match this search.')).toBeVisible();
  expect(listRequests()[1]?.[1]?.signal?.aborted).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Show all keys' }));
  expect(input).toHaveValue('');
  expect(await screen.findByText('app.name')).toBeVisible();
});

it('shows a newly created matching key without clearing the active search', async () => {
  const user = userEvent.setup();
  const items = entries.slice(0, 1);
  vi.spyOn(apiClient, 'get').mockImplementation(async (url, config) => {
    if (url === keys) {
      const params = config?.params;
      const search = params && typeof params === 'object' && 'search' in params ? String(params.search) : '';
      return { data: { items: items.filter(item => item.key.includes(search)) } };
    }
    return { data: bucket };
  });
  vi.spyOn(apiClient, 'put').mockImplementation(async url => {
    expect(url).toBe(`${keys}/app.port`);
    items.push({ key: 'app.port', revision: 6, operation: 'Put', size: 4, createdAt: '2026-01-04T00:00:00Z' });
    return { data: { revision: 6 } };
  });

  openKv('/kv/buckets/config');
  const search = await screen.findByPlaceholderText('Search keys...');
  await user.type(search, 'app.');
  expect(await screen.findByText('app.name')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Add Key' }));
  await user.type(screen.getByRole('textbox', { name: /Key/ }), 'app.port');
  await user.type(screen.getByLabelText('Value'), '8080');
  await user.click(screen.getByRole('button', { name: 'Create' }));

  expect(await screen.findByText('app.port')).toBeVisible();
  expect(search).toHaveValue('app.');
});

it('shows a non-expiring empty bucket and allows cancelling key creation', async () => {
  const user = userEvent.setup();
  vi.spyOn(apiClient, 'get').mockImplementation(async url => ({
    data: url === keys ? { items: [] } : { ...bucket, keyCount: 0, byteCount: 0, ttl: null },
  }));
  openKv('/kv/buckets/config');
  expect(screen.getByText('Loading bucket details...')).toBeInTheDocument();
  expect(await screen.findByText('None')).toBeVisible();
  expect(await screen.findByText('No keys in this bucket.')).toBeVisible();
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

it.each(['Create', 'Update'])('keeps a reopened %s draft when the previous save finishes refreshing', async action => {
  const user = userEvent.setup();
  const creating = action === 'Create';
  const openButton = { name: creating ? 'Add Key' : 'Edit' };
  const entry = { ...entries[0], value: btoa('original') };
  let releaseRefresh!: () => void;
  const refresh = new Promise<void>(resolve => { releaseRefresh = resolve; });
  const put = vi.spyOn(apiClient, 'put').mockResolvedValue({ data: { revision: 6 } });
  const refreshing = vi.fn();
  vi.spyOn(apiClient, 'get').mockImplementation(async url => {
    if (url === `${buckets}/config`) return { data: bucket };
    if (url.endsWith('/history')) return { data: { items: [] } };
    if (put.mock.calls.length === 0) return { data: creating ? { items: [] } : entry };
    refreshing();
    await refresh;
    const updated = { ...entry, revision: 6, value: btoa('saved') };
    return { data: creating ? { items: [updated] } : updated };
  });

  openKv(creating ? '/kv/buckets/config' : '/kv/buckets/config/keys/app.name');
  await user.click(await screen.findByRole('button', openButton));
  if (creating) await user.type(screen.getByRole('textbox', { name: /Key/ }), 'app.name');
  await user.clear(screen.getByLabelText('Value'));
  await user.type(screen.getByLabelText('Value'), 'saved');
  await user.click(screen.getByRole('button', { name: action }));
  await waitFor(() => expect(refreshing).toHaveBeenCalled());

  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await user.click(screen.getByRole('button', openButton));
  if (creating) await user.type(screen.getByRole('textbox', { name: /Key/ }), 'next');
  await user.clear(screen.getByLabelText('Value'));
  await user.type(screen.getByLabelText('Value'), 'new draft');

  releaseRefresh();
  expect(await screen.findByText(creating ? 'app.name' : 'saved')).toBeVisible();
  expect(screen.getByLabelText('Value')).toHaveValue('new draft');
  expect(screen.getByRole('textbox', { name: /Key/ })).toHaveValue(creating ? 'next' : 'app.name');
  if (!creating) expect(screen.getByText(/This will update revision 5/)).toBeVisible();
});
