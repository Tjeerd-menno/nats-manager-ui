import { Notifications } from '@mantine/notifications';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import { EnvironmentDetail } from './EnvironmentDetail';

const { selectEnvironment } = vi.hoisted(() => ({ selectEnvironment: vi.fn() }));
vi.mock('../EnvironmentContext', () => ({
  useEnvironmentContext: () => ({ selectedEnvironmentId: 'env-2', selectEnvironment }),
}));

const environment = {
  id: 'env-1', name: 'Orders', serverUrl: 'nats://old:4222', credentialType: 'None',
  isEnabled: true, connectionStatus: 'Available', createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};
const edited = { ...environment, serverUrl: 'nats://new:4222', updatedAt: '2026-01-04T00:00:00Z' };

function problem(status: number, detail: string) {
  return { isAxiosError: true, response: { status, data: { status, detail } } };
}

afterEach(() => vi.restoreAllMocks());

it('shows disabled production status and keeps the last contact when a check is unreachable', async () => {
  const user = userEvent.setup();
  const lastSuccessfulContact = '2026-04-03T15:00:00Z';
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: {
    ...environment, description: 'Customer orders', isProduction: true, isEnabled: false,
    connectionStatus: 'Unavailable', lastSuccessfulContact,
  } });
  vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: {
    reachable: false, latencyMs: null, serverVersion: null, jetStreamAvailable: false,
  } });

  renderWithProviders(<EnvironmentDetail environmentId="env-1" />);
  expect(await screen.findByText('Customer orders')).toBeVisible();
  expect(screen.getByText('Disabled')).toBeVisible();
  expect(screen.getByText('PRODUCTION')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Test Connection' }));

  expect(await screen.findByText('No')).toBeVisible();
  expect(screen.getByText('Not Available')).toBeVisible();
  expect(screen.queryByText('Server Version:')).not.toBeInTheDocument();
  expect(screen.getByText(new Date(lastSuccessfulContact).toLocaleString())).toBeVisible();
});

it('offers a retry after a failed read and only activates the inspected environment on request', async () => {
  vi.spyOn(apiClient, 'get').mockRejectedValueOnce(problem(503, 'Unavailable')).mockResolvedValue({ data: environment });
  renderWithProviders(<EnvironmentDetail environmentId="env-1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  const use = await screen.findByRole('button', { name: 'Use Orders' });
  expect(selectEnvironment).not.toHaveBeenCalled();
  fireEvent.click(use);
  expect(selectEnvironment).toHaveBeenCalledWith('env-1');
});

async function showSuccessfulCheck() {
  const user = userEvent.setup();
  const get = vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ data: environment })
    .mockResolvedValue({ data: { ...environment, updatedAt: '2026-01-03T00:00:00Z' } });
  const post = vi.spyOn(apiClient, 'post')
    .mockResolvedValueOnce({ data: { reachable: true, serverVersion: 'original-version', jetStreamAvailable: true } });
  renderWithProviders(<><Notifications /><EnvironmentDetail environmentId="env-1" /></>);
  const test = await screen.findByRole('button', { name: 'Test Connection' });
  await user.click(test);
  expect(await screen.findByText('original-version')).toBeVisible();
  return { user, get, post, test };
}

it('explains a conflicting check and refreshes the edited environment', async () => {
  const { user, get, post, test } = await showSuccessfulCheck();
  get.mockResolvedValue({ data: edited });
  post.mockRejectedValueOnce(problem(409, 'Connection settings changed during the test. Test the connection again.'));
  await user.click(test);

  expect(await screen.findByText(/Connection settings changed during the test/i)).toBeVisible();
  expect(await screen.findByText(edited.serverUrl)).toBeVisible();
  expect(screen.queryByText('Connection Test Result')).not.toBeInTheDocument();
});

it('removes a prior result when the same environment refreshes with a different server', async () => {
  const { get } = await showSuccessfulCheck();
  get.mockResolvedValue({ data: edited });
  fireEvent(window, new Event('visibilitychange'));

  expect(await screen.findByText(edited.serverUrl)).toBeVisible();
  await waitFor(() => expect(screen.queryByText('Connection Test Result')).not.toBeInTheDocument());
});

it.each([404, 403])('clears the deleted server when the follow-up read returns %i', async (status) => {
  const { user, get, post, test } = await showSuccessfulCheck();
  const missing = problem(404, 'Environment not found.');
  // Deletion also removes an operator's environment-scoped role.
  get.mockRejectedValue(status === 404 ? missing : { isAxiosError: true, response: { status } });
  post.mockRejectedValueOnce(missing);
  await user.click(test);

  await waitFor(() => expect(screen.queryByText(environment.serverUrl)).not.toBeInTheDocument());
  expect(screen.getByText(/environment.*(not found|no longer accessible)/i)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Test Connection' })).not.toBeInTheDocument();
  expect(screen.queryByText('Connection Test Result')).not.toBeInTheDocument();
});
