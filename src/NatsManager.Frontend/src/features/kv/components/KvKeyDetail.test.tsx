import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import type { KvKeyHistoryEntry } from '../types';
import { KvBucketDetail } from './KvBucketDetail';
import { KvKeyDetail } from './KvKeyDetail';

vi.mock('../../../api/client', () => ({
  apiClient: { get: vi.fn(), put: vi.fn() },
}));

vi.mock('../../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'West (Production)' }));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: () => ({ selectedEnvironmentId: 'env-1' }),
}));

describe('KvKeyDetail', () => {
  const revision = { revision: 2, operation: 'Put', size: 12, createdAt: '2026-01-01T00:00:00Z' };

  function renderKey(value: string, history: () => KvKeyHistoryEntry[] = () => []) {
    const entry = {
      key: 'app.setting',
      value,
      revision: 3,
      createdAt: '2026-01-02T00:00:00Z',
      operation: 'Put',
      size: atob(value).length,
    };
    vi.mocked(apiClient.get).mockImplementation(async (url) => ({
      data: url.endsWith('/history') ? { items: history() } : entry,
    }));
    vi.mocked(apiClient.put).mockResolvedValue({ data: { revision: 4 } });
    return renderWithProviders(<KvKeyDetail bucketName="config" keyName="app.setting" />);
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads the key and displays its value and metadata', async () => {
    renderKey('aGVsbG8=');
    expect(screen.getByRole('status')).toHaveTextContent(/loading key details/i);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(await screen.findByText('app.setting')).toBeInTheDocument();
    expect(screen.getByText('hello')).toBeInTheDocument();
    expect(screen.getByText('5 bytes')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(await screen.findByText('No history for this key.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('distinguishes a history failure from an empty result and retries only history', async () => {
    const user = userEvent.setup();
    const history = vi.fn(() => [revision]).mockImplementationOnce(() => { throw new Error('Unavailable'); });
    renderKey(btoa('hello'), history);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load key history.');
    expect(screen.getByText('hello')).toBeVisible();
    expect(screen.queryByText('No history for this key.')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('cell', { name: '12 bytes' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(history).toHaveBeenCalledTimes(2);
    expect(apiClient.get).toHaveBeenCalledTimes(3);
  });

  it('marks cached history stale after a failed refresh', async () => {
    const user = userEvent.setup();
    const history = vi.fn(() => [revision]);
    renderKey(btoa('hello'), history);
    await screen.findByRole('cell', { name: '12 bytes' });
    history.mockImplementation(() => { throw new Error('Unavailable'); });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Update' }));
    expect(await screen.findByText('Stale')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(/Showing data from/);
    expect(screen.getByRole('cell', { name: '12 bytes' })).toBeVisible();
  });

  it('keeps all revision metadata visible in compact rows and opens a key by keyboard', async () => {
    const user = userEvent.setup();
    const original = window.matchMedia;
    const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: query === '(max-width: 62em)',
    }));
    try {
      const { rerender } = renderKey(btoa('hello'), () => [revision]);
      expect(await screen.findByRole('cell')).toHaveTextContent(/Revision 2.*Put.*12 bytes.*Updated/);
      const open = vi.fn();
      vi.mocked(apiClient.get).mockImplementation(async url => ({
        data: url.endsWith('/keys') ? { items: [{ ...revision, key: 'app.setting' }] } : { keyCount: 1, byteCount: 12 },
      }));
      rerender(<KvBucketDetail bucketName="config" canOperate onKeySelect={open} />);
      const button = await screen.findByRole('button', { name: 'Open app.setting' });
      expect(screen.getAllByRole('cell')).toHaveLength(2);
      expect(screen.getAllByRole('cell')[0]).toHaveTextContent(/app.setting.*Revision 2.*Put.*12 bytes.*Updated/);
      button.focus();
      await user.keyboard('{Enter}');
      expect(open).toHaveBeenCalledWith('app.setting');
      expect(open).toHaveBeenCalledTimes(1);
    } finally {
      match.mockRestore();
    }
  });

  it('preserves a conflicting draft and requires review before targeting the latest revision', async () => {
    const user = userEvent.setup();
    renderKey(btoa('old'));
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('West (Production) · config / app.setting');
    await user.clear(screen.getByLabelText('Value'));
    await user.type(screen.getByLabelText('Value'), 'draft');
    vi.mocked(apiClient.put).mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } });
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: {
      key: 'app.setting', revision: 4, operation: 'Put', value: btoa('latest'), size: 6, createdAt: '2026-01-03T00:00:00Z',
    } });
    const update = screen.getByRole('button', { name: 'Update' });
    await user.click(update);
    const compare = await screen.findByRole('button', { name: 'Compare latest value' });
    expect(update).toBeDisabled();
    await user.click(compare);
    await user.click(await screen.findByRole('button', { name: /target revision 4/ }));
    expect(screen.getByLabelText('Value')).toHaveValue('draft');
    await user.click(update);
    await waitFor(() => expect(apiClient.put).toHaveBeenLastCalledWith(
      '/environments/env-1/kv/buckets/config/keys/app.setting',
      { value: btoa('draft'), expectedRevision: 4 },
    ));
  });

  it('keeps the edited revision in history when the initial history response arrives late', async () => {
    const user = userEvent.setup();
    const url = '/environments/env-1/kv/buckets/config/keys/app.setting';
    const previous = {
      key: 'app.setting', value: btoa('old'), revision: 1,
      createdAt: '2026-01-02T00:00:00Z', operation: 'Put', size: 3,
    };
    const updated = { ...previous, value: btoa('new'), revision: 2 };
    let current = previous;
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(apiClient.get).mockImplementation(async path => {
      if (path === url) return { data: current };
      const items = current === previous ? [previous] : [updated, previous];
      if (current === previous) await pending;
      return { data: { items } };
    });
    vi.mocked(apiClient.put).mockImplementation(async () => {
      current = updated;
      return { data: { revision: updated.revision } };
    });

    renderWithProviders(<KvKeyDetail bucketName="config" keyName="app.setting" />);
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(apiClient.get).toHaveBeenCalledWith(`${url}/history`);
    const value = screen.getByLabelText('Value');
    await user.clear(value);
    await user.type(value, 'new');
    await user.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(screen.getByText('Revision:').parentElement).toHaveTextContent('Revision:2'));
    expect(apiClient.put).toHaveBeenCalledWith(url, { value: updated.value, expectedRevision: 1 });

    await act(async () => { release(); await pending; });
    expect(await screen.findByRole('cell', { name: '1' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '2' })).toBeInTheDocument();
  });

  it('round-trips UTF-8 text including emoji through the editor', async () => {
    const user = userEvent.setup();
    renderKey('Y2Fmw6kg8J+agA==');
    expect(await screen.findByText('café 🚀')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Value')).toHaveValue('café 🚀');
    await user.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith(
      '/environments/env-1/kv/buckets/config/keys/app.setting',
      { value: 'Y2Fmw6kg8J+agA==', expectedRevision: 3 },
    ));
  });

  it('lets users explicitly edit legacy Latin-1 text without changing its encoding or revision', async () => {
    const user = userEvent.setup();
    renderKey('Y2Fm6Q==');
    expect(await screen.findByText('Y2Fm6Q==')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit as Latin-1' }));
    const value = screen.getByLabelText('Value');
    expect(value).toHaveValue('café');
    await user.type(value, '!');
    await user.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith(
      '/environments/env-1/kv/buckets/config/keys/app.setting',
      { value: 'Y2Fm6SE=', expectedRevision: 3 },
    ));
  });

  it('rejects characters that cannot be saved as Latin-1 without changing the stored bytes', async () => {
    const user = userEvent.setup();
    renderKey('Y2Fm6Q==');
    await user.click(await screen.findByRole('button', { name: 'Edit as Latin-1' }));
    await user.type(screen.getByLabelText('Value'), '€');
    await user.click(screen.getByRole('button', { name: 'Update' }));
    expect(await screen.findByText('Use printable Latin-1 characters only.')).toBeInTheDocument();
    expect(apiClient.put).not.toHaveBeenCalled();
  });

  it.each(['/wA=', 'AAEC', 'gA=='])('keeps binary data read-only and shows its Base64 value (%s)', async (value) => {
    renderKey(value);
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(screen.getByText(/binary.*base64/i)).toBeInTheDocument();
    expect(screen.getByText(value)).toBeInTheDocument();
  });

  it('keeps the empty placeholder out of an unchanged update', async () => {
    const user = userEvent.setup();
    renderKey('');
    expect(await screen.findByText('(empty)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Value')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith(
      '/environments/env-1/kv/buckets/config/keys/app.setting',
      { value: '', expectedRevision: 3 },
    ));
  });
});
