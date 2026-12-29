import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test-utils';
import { MessageBrowser } from './MessageBrowser';
import { useStreamMessages } from '../hooks/useJetStream';

vi.mock('../hooks/useJetStream', () => ({
  useStreamMessages: vi.fn(),
}));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(() => ({
    selectedEnvironmentId: 'env-1',
    selectEnvironment: vi.fn(),
  })),
}));

const mockUseStreamMessages = vi.mocked(useStreamMessages);

describe('MessageBrowser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps collapsed message payloads unmounted until expanded and toggles details on click', async () => {
    const user = userEvent.setup();
    mockUseStreamMessages.mockReturnValue({
      data: [
        {
          sequence: 1,
          subject: 'orders.created',
          timestamp: '2026-06-01T12:00:00.000Z',
          size: 24,
          data: '{"orderId":"ord-101"}',
          headers: { 'Nats-Msg-Id': 'msg-101' },
        },
        {
          sequence: 2,
          subject: 'orders.shipped',
          timestamp: '2026-06-01T12:01:00.000Z',
          size: 24,
          data: '{"orderId":"ord-202"}',
          headers: {},
        },
      ],
      isLoading: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useStreamMessages>);

    renderWithProviders(<MessageBrowser streamName="orders" />);

    expect(screen.getByText('orders.created')).toBeInTheDocument();
    expect(screen.getByText('orders.shipped')).toBeInTheDocument();
    expect(screen.queryByText('{"orderId":"ord-101"}')).not.toBeInTheDocument();
    expect(screen.queryByText('{"orderId":"ord-202"}')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Toggle message 1' }));
    expect(screen.getByText('{"orderId":"ord-101"}')).toBeInTheDocument();
    expect(screen.getByText('msg-101')).toBeInTheDocument();
    expect(screen.queryByText('{"orderId":"ord-202"}')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Toggle message 2' }));
    expect(screen.queryByText('{"orderId":"ord-101"}')).not.toBeInTheDocument();
    expect(screen.getByText('{"orderId":"ord-202"}')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Toggle message 2' }));
    expect(screen.queryByText('{"orderId":"ord-202"}')).not.toBeInTheDocument();
  });
});
