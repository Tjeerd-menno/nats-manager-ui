import { fireEvent, screen } from '@testing-library/react';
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
