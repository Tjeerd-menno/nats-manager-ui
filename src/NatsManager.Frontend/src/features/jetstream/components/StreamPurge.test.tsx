import { ModalsProvider } from '@mantine/modals';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import { EnvironmentContext } from '../../environments/EnvironmentContext';
import { StreamDetail } from './StreamDetail';

vi.mock('../../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'Europe West (Production)' }));
vi.mock('../../../shared/useCanOperate', () => ({ useCanOperate: () => true }));

afterEach(() => vi.restoreAllMocks());

it('refreshes configuration and retained messages when an edit reduces the stream limit', async () => {
  const user = userEvent.setup();
  const stream = '/environments/env-1/jetstream/streams/orders';
  let maxMessages = 2;
  let releaseMessages!: () => void;
  const pendingMessages = new Promise<void>(resolve => { releaseMessages = resolve; });
  const messages = ['orders.old', 'orders.latest'].map((subject, i) => ({
    subject, sequence: i + 1, headers: {}, size: 4, timestamp: '2026-03-01',
  }));
  vi.spyOn(apiClient, 'get').mockImplementation(async (url) => {
    if (url === `${stream}/messages`) {
      await pendingMessages;
      return { data: messages.slice(-maxMessages) };
    }
    const config = { name: 'orders', subjects: ['orders.>'], maxMessages, maxBytes: -1, replicas: 1 };
    const info = { ...config, messages: maxMessages, bytes: 4 * maxMessages, consumerCount: 0 };
    return { data: { config, info, consumers: [] } };
  });
  vi.spyOn(apiClient, 'put').mockImplementation(async (url, body) => {
    if (url === stream) maxMessages = (body as { maxMessages: number }).maxMessages;
    return { data: null };
  });

  renderWithProviders(
    <EnvironmentContext.Provider value={{ selectedEnvironmentId: 'env-1', selectEnvironment: vi.fn() }}>
      <ModalsProvider>
        <StreamDetail streamName="orders" onConsumerSelect={vi.fn()} />
      </ModalsProvider>
    </EnvironmentContext.Provider>,
  );

  expect(await screen.findByText('Message Browser')).toBeVisible();
  expect(screen.getByText('Fetching messages...')).toBeInTheDocument();
  releaseMessages();
  expect(await screen.findByText('orders.old')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Edit' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(screen.getByRole('dialog')).toHaveTextContent('West (Production)');
  expect(screen.getByRole('dialog')).toHaveTextContent('orders');
  const limit = dialog.getByLabelText('Max Messages');
  await user.clear(limit);
  await user.type(limit, '1');
  vi.mocked(apiClient.put).mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } });
  await user.click(dialog.getByRole('button', { name: 'Update' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent('Review the latest stream configuration');
  expect(limit).toHaveDisplayValue('1');
  await user.click(dialog.getByRole('button', { name: 'Update' }));
  await waitFor(() => expect(screen.getByText('Max Messages:').parentElement).toHaveTextContent('Max Messages:1'));
  await waitFor(() => expect(screen.queryByText('orders.old')).not.toBeInTheDocument());
  expect(screen.getByText('orders.latest')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: 'Edit' }));
  expect(within(await screen.findByRole('dialog')).getByLabelText('Max Messages')).toHaveDisplayValue('1');
});

it('refreshes both message count and visible messages after a confirmed purge', async () => {
  const user = userEvent.setup();
  const stream = '/environments/env-1/jetstream/streams/orders';
  let messages = [{ sequence: 42, subject: 'orders.new', headers: {}, size: 4, timestamp: '2026-03-01' }];
  vi.spyOn(apiClient, 'get').mockImplementation(async (url) => {
    if (url === `${stream}/messages`) return { data: messages };
    const config = { name: 'orders', subjects: ['orders.>'], maxMessages: -1, maxBytes: -1, replicas: 1 };
    const info = { ...config, messages: messages.length, bytes: 4 * messages.length, consumerCount: 1 };
    return { data: { config, info, consumers: [] } };
  });
  vi.spyOn(apiClient, 'post').mockImplementation(async (url) => {
    if (url === `${stream}/purge`) messages = [];
    return { data: null };
  });

  renderWithProviders(
    <EnvironmentContext.Provider value={{ selectedEnvironmentId: 'env-1', selectEnvironment: vi.fn() }}>
      <ModalsProvider>
        <StreamDetail streamName="orders" onConsumerSelect={vi.fn()} />
      </ModalsProvider>
    </EnvironmentContext.Provider>,
  );

  expect(await screen.findByText('Message Browser')).toBeVisible();
  expect(await screen.findByText('orders.new')).toBeInTheDocument();
  const count = screen.getByText('Messages').parentElement;
  expect(count).toHaveTextContent('Messages1');
  const remove = screen.getByRole('button', { name: 'Delete' });
  await user.click(remove);
  expect(await screen.findByRole('dialog')).toHaveTextContent('1 message and 1 consumer?');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(remove).toHaveFocus());
  await user.click(screen.getByRole('button', { name: 'Purge' }));
  const prompt = within(await screen.findByRole('dialog'));
  expect(prompt.getByText(/Europe West/)).toBeVisible();
  expect(prompt.getByText(/last count: 1/)).toBeVisible();
  const confirm = prompt.getByRole('button', { name: 'Purge' });
  expect(confirm).toBeDisabled();
  await user.type(prompt.getByRole('textbox'), 'orders');
  await user.click(confirm);
  await waitFor(() => expect(count).toHaveTextContent('Messages0'));
  expect(await screen.findByText('No messages found')).toBeInTheDocument();
  expect(screen.queryByText('orders.new')).not.toBeInTheDocument();
});
