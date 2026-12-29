import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import { KvKeyDetail } from './KvKeyDetail';

vi.mock('../../../api/client', () => ({
  apiClient: { get: vi.fn(), put: vi.fn() },
}));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: () => ({ selectedEnvironmentId: 'env-1' }),
}));

describe('KvKeyDetail', () => {
  function renderKey(value: string) {
    const entry = {
      key: 'app.setting',
      value,
      revision: 3,
      createdAt: '2026-01-02T00:00:00Z',
      operation: 'Put',
      size: atob(value).length,
    };
    vi.mocked(apiClient.get).mockImplementation(async (url) => ({
      data: url.endsWith('/history') ? { items: [] } : entry,
    }));
    vi.mocked(apiClient.put).mockResolvedValue({ data: { revision: 4 } });
    renderWithProviders(<KvKeyDetail bucketName="config" keyName="app.setting" />);
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads the key and displays its value and metadata', async () => {
    renderKey('aGVsbG8=');
    expect(screen.getByText(/loading key details/i)).toBeInTheDocument();
    expect(await screen.findByText('app.setting')).toBeInTheDocument();
    expect(screen.getByText('hello')).toBeInTheDocument();
    expect(screen.getByText('5 bytes')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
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
