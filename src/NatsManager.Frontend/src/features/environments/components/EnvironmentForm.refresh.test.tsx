import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import { useEnvironment } from '../hooks/useEnvironments';
import type { EnvironmentDetail } from '../types';
import { EnvironmentForm } from './EnvironmentForm';

vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ hasRole: () => true }) }));

afterEach(() => vi.restoreAllMocks());

const orders: EnvironmentDetail = {
  id: 'orders', name: 'Orders', description: 'Original', serverUrl: 'nats://orders:4222',
  credentialType: 'Token', connectionStatus: 'Available', isProduction: false, isEnabled: true,
  canManageAdminSettings: true, monitoringUrl: null, monitoringPollingIntervalSeconds: null,
  createdAt: '2026-05-01T00:00:00Z', updatedAt: '2026-05-01T00:00:30Z',
  lastSuccessfulContact: '2026-05-01T00:00:30Z',
};

it.each([
  { type: 'Token', field: 'Token', value: 'sample'.repeat(128), error: 'Token is required' },
  { type: 'UserPassword', field: 'Password', value: 'sample', error: 'Password is required' },
  { type: 'NKey', field: 'NKey Seed or File Path', value: '/dev/test.seed', error: 'NKey seed or file path is required' },
  { type: 'CredsFile', field: 'Credentials File Path', value: '/dev/test.creds', error: 'Credentials file path is required' },
])('requires and encodes a replacement $type credential before updating', async ({ type, field, value, error }) => {
  const user = userEvent.setup();
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { ...orders, credentialType: type } });
  const update = vi.spyOn(apiClient, 'put').mockResolvedValue({ data: {} });
  const onClose = vi.fn();

  renderWithProviders(<EnvironmentForm opened onClose={onClose} environment={orders} />);
  await screen.findByLabelText(field);
  const save = screen.getByRole('button', { name: 'Update' });
  await user.click(save);
  expect(await screen.findByText(error)).toBeVisible();
  expect(update).not.toHaveBeenCalled();
  if (type === 'UserPassword') {
    expect(screen.getByText('Username is required')).toBeVisible();
    await user.type(screen.getByLabelText('Username'), 'operator');
  }
  await user.click(screen.getByLabelText(field));
  await user.paste(value);
  await user.click(save);

  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(update).toHaveBeenCalledWith('/environments/orders', expect.objectContaining({
    credentialType: type, credential: type === 'UserPassword' ? 'operator:sample' : value,
  }));
});

it('clears a credential when leaving its type, including before switching back', async () => {
  const user = userEvent.setup();
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: orders });
  renderWithProviders(<EnvironmentForm opened onClose={vi.fn()} environment={orders} />);
  await user.type(await screen.findByLabelText('Token'), 'draft');
  for (const option of screen.getAllByRole('option', { hidden: true })) option.scrollIntoView = vi.fn();
  await user.click(screen.getByRole('combobox', { name: 'Credential Type' }));
  await user.click(await screen.findByRole('option', { name: 'NKey' }));
  const seed = screen.getByLabelText('NKey Seed or File Path');
  expect(seed).toHaveAttribute('type', 'password');
  await user.type(seed, 'draft');
  for (const option of screen.getAllByRole('option', { hidden: true })) option.scrollIntoView = vi.fn();
  await user.click(screen.getByRole('combobox', { name: 'Credential Type' }));
  await user.click(await screen.findByRole('option', { name: 'Token' }));
  expect(screen.getByLabelText('Token')).toHaveValue('');
  await user.click(screen.getByRole('combobox', { name: 'Credential Type' }));
  await user.click(await screen.findByRole('option', { name: 'None' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Updating Orders will remove its saved credential.');
});

it('blocks edits until the settings load successfully', async () => {
  vi.spyOn(apiClient, 'get').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ data: orders });
  renderWithProviders(<EnvironmentForm opened onClose={vi.fn()} environment={orders} />);
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(screen.queryByRole('button', { name: 'Update' })).not.toBeInTheDocument();
  fireEvent.click(retry);
  expect(await screen.findByDisplayValue('Orders')).toBeVisible();
});

it('prevents a second submit or dismissal during a save', async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  let finish!: () => void;
  const pending = new Promise<{ data: object }>(resolve => {
    finish = () => resolve({ data: {} });
  });
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: orders });
  const put = vi.spyOn(apiClient, 'put').mockReturnValue(pending);
  renderWithProviders(<EnvironmentForm opened onClose={onClose} environment={orders} />);
  await user.type(await screen.findByLabelText('Token'), 'sample');
  const save = screen.getByRole('button', { name: 'Update' });
  await user.click(save);
  expect(save).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await user.keyboard('{Escape}');
  expect(onClose).not.toHaveBeenCalled();
  finish();
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(put).toHaveBeenCalledOnce();
});

it('rejects whitespace-only settings, empty server lists and malformed URLs', async () => {
  const user = userEvent.setup();
  const register = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });
  renderWithProviders(<EnvironmentForm opened onClose={vi.fn()} />);
  const server = screen.getByPlaceholderText('nats://localhost:4222');
  const save = screen.getByRole('button', { name: 'Register' });
  await user.type(screen.getByPlaceholderText('production-us-east'), ' ');
  await user.type(server, ' , ');
  await user.type(screen.getByLabelText('Monitoring URL'), 'invalid');
  await user.click(save);

  expect(await screen.findByText('Name is required')).toBeVisible();
  expect(screen.getByText('Server URL is required')).toBeVisible();
  expect(screen.getByText(/Monitoring URL must be a valid/)).toBeVisible();

  await user.type(server, 'nats://a:4222,invalid');
  await user.click(save);
  expect(await screen.findByText(/Server URL must use/)).toBeVisible();
  expect(register).not.toHaveBeenCalled();
});

function LastContact() {
  return <output>{useEnvironment(orders.id).data?.lastSuccessfulContact}</output>;
}

it('keeps unsaved settings and credentials when a health refresh completes on tab return', async () => {
  const user = userEvent.setup();
  const nextContact = '2026-05-01T00:01:00Z';
  vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ data: orders })
    .mockResolvedValue({ data: { ...orders, lastSuccessfulContact: nextContact, updatedAt: nextContact } });
  renderWithProviders(
    <>
      <EnvironmentForm opened onClose={vi.fn()} environment={orders} />
      <LastContact />
    </>,
  );

  await user.type(await screen.findByDisplayValue('Original'), ' draft');
  await user.type(screen.getByLabelText('Token'), 'draft');
  fireEvent(document, new Event('visibilitychange', { bubbles: true }));

  expect(await screen.findByText(nextContact)).toBeInTheDocument();
  expect(screen.getByLabelText('Description')).toHaveValue('Original draft');
  expect(screen.getByLabelText('Token')).toHaveValue('draft');
});

it('discards canceled inputs when reopening the same environment', async () => {
  const user = userEvent.setup();
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: orders });
  const form = (opened: boolean) => <EnvironmentForm opened={opened} onClose={vi.fn()} environment={orders} />;
  const { rerender } = renderWithProviders(form(true));
  await user.type(await screen.findByDisplayValue('Original'), ' draft');
  await user.type(screen.getByLabelText('Token'), 'draft');

  rerender(form(false));
  rerender(form(true));

  expect(screen.getByLabelText('Description')).toHaveValue('Original');
  expect(screen.getByLabelText('Token')).toHaveValue('');
});

it('clears the previous draft while a different environment loads', async () => {
  const user = userEvent.setup();
  const billing = { ...orders, id: 'billing', name: 'Billing', serverUrl: 'nats://billing:4222' };
  vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: orders }).mockResolvedValue({ data: billing });
  const { rerender } = renderWithProviders(<EnvironmentForm opened onClose={vi.fn()} environment={orders} />);
  await user.type(await screen.findByLabelText('Token'), 'draft');

  rerender(<EnvironmentForm opened onClose={vi.fn()} environment={billing} />);

  expect(screen.queryByDisplayValue('draft')).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue(orders.serverUrl)).not.toBeInTheDocument();
  expect(await screen.findByDisplayValue('Billing')).toBeInTheDocument();
  expect(screen.getByLabelText('Token')).toHaveValue('');
});

it('refreshes pristine settings when the saved server configuration changes', async () => {
  vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ data: orders })
    .mockResolvedValue({ data: { ...orders, serverUrl: 'nats://new:4222' } });
  renderWithProviders(<EnvironmentForm opened onClose={vi.fn()} environment={orders} />);
  expect(await screen.findByDisplayValue(orders.serverUrl)).toBeInTheDocument();

  fireEvent(document, new Event('visibilitychange', { bubbles: true }));

  expect(await screen.findByDisplayValue('nats://new:4222')).toBeInTheDocument();
});
