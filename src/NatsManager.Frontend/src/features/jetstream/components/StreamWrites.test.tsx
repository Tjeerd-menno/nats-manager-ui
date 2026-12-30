import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import { StreamList } from './StreamList';
import { StreamForm } from './StreamForm';
import { ConsumerForm } from './ConsumerForm';

vi.mock('../../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'West (Production)' }));
vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: () => ({ selectedEnvironmentId: 'west' }),
}));

vi.mock('../../../shared/useCanOperate', () => ({ useCanOperate: () => true }));

afterEach(() => vi.restoreAllMocks());

it('shows the created stream when the initial list is still pending', async () => {
  const user = userEvent.setup();
  const stream = { name: 'orders', subjects: ['orders.new'], messages: 0, bytes: 0, consumerCount: 0 };
  const get = vi.spyOn(apiClient, 'get')
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValue({ data: { items: [stream] } });
  vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} });
  renderWithProviders(<StreamList />);
  await user.click(screen.getByRole('button', { name: 'Create Stream' }));
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'orders');
  await user.type(screen.getByPlaceholderText('Type a subject and press Enter'), 'orders.new{Enter}');
  await user.click(screen.getByRole('button', { name: 'Create' }));
  expect(await screen.findByRole('link', { name: 'orders' })).toBeVisible();
  expect(get).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it.each(['stream', 'consumer'])('keeps the %s draft and explains name conflicts', async resource => {
  vi.spyOn(apiClient, 'post').mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } });
  const user = userEvent.setup();
  const onClose = vi.fn();
  renderWithProviders(resource === 'stream'
    ? <StreamForm opened onClose={onClose} />
    : <ConsumerForm opened streamName="orders" onClose={onClose} />);
  const name = screen.getByRole('textbox', { name: 'Name' });
  await user.type(name, 'billing');
  if (resource === 'stream') await user.type(screen.getByPlaceholderText('Type a subject and press Enter'), 'orders.new{Enter}');
  await user.click(screen.getByRole('button', { name: 'Create' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('name may already be in use');
  expect(name).toHaveValue('billing');
  expect(onClose).not.toHaveBeenCalled();
});
