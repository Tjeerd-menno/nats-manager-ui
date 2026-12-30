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

  it('uses direct numeric entry without small steppers on touch screens', async () => {
    const user = userEvent.setup();
    const original = window.matchMedia;
    const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: query === '(pointer: coarse)',
    }));
    mockUseStreamMessages.mockReturnValue({ data: [] } as unknown as ReturnType<typeof useStreamMessages>);
    const { container } = renderWithProviders(<MessageBrowser streamName="orders" />);
    match.mockRestore();

    expect(container.querySelector('.mantine-NumberInput-control')).toBeNull();
    for (const label of ['Start Sequence', 'Count']) {
      const field = screen.getByLabelText(label);
      expect(field).toBeEnabled();
      expect(field).toHaveAttribute('inputmode', 'numeric');
      expect(field).toHaveStyle({ minHeight: '44px' });
    }
    const count = screen.getByLabelText('Count');
    await user.clear(count);
    await user.type(count, '10');
    await user.click(screen.getByRole('button', { name: 'Fetch' }));
    expect(mockUseStreamMessages).toHaveBeenLastCalledWith('env-1', 'orders', undefined, 10);
  });

  it('commits sequence and count together and refetches only for a repeated submission', async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    mockUseStreamMessages.mockReturnValue({ data: [], refetch } as unknown as ReturnType<typeof useStreamMessages>);
    renderWithProviders(<MessageBrowser streamName="orders" />);
    expect(screen.getByRole('heading', { name: 'Message Browser', level: 2 })).toBeVisible();
    await user.type(screen.getByLabelText('Start Sequence'), '123456');
    const count = screen.getByLabelText('Count');
    await user.click(count);
    await user.keyboard('{Control>}a{/Control}10');
    for (const [, , start, size] of mockUseStreamMessages.mock.calls) {
      expect([start, size]).toEqual([undefined, 25]);
    }
    await user.keyboard('{Enter}');
    expect(mockUseStreamMessages).toHaveBeenLastCalledWith('env-1', 'orders', 123456, 10);
    expect(refetch).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Fetch' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('keeps metadata and keyboard details together when resizing across the table threshold', async () => {
    const user = userEvent.setup();
    const timestamp = '2026-06-01T12:00:00.000Z';
    mockUseStreamMessages.mockReturnValue({
      data: [{ sequence: 17, subject: 'orders.shipped', timestamp, size: 12, data: 'Order packed', headers: {} }],
    } as unknown as ReturnType<typeof useStreamMessages>);
    const observers: ((width: number) => void)[] = [];
    vi.stubGlobal('ResizeObserver', class {
      readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) { this.callback = callback; }
      observe(target: Element) {
        const resize = (width: number) => this.callback([{ target, contentRect: { width } } as ResizeObserverEntry], this);
        observers.push(resize);
        resize(324);
      }
      unobserve() {}
      disconnect() {}
    });
    try {
      renderWithProviders(<MessageBrowser streamName="orders" />);
      expect(screen.getAllByRole('columnheader')).toHaveLength(2);
      const summary = screen.getByRole('cell', { name: /orders.shipped/ });
      expect(summary).toHaveTextContent('Sequence 17 · 12 B');
      expect(summary).toHaveTextContent(new Date(timestamp).toLocaleString());
      const toggle = screen.getByRole('button', { name: 'Toggle message 17' });
      toggle.focus();
      await user.keyboard('{Enter}');
      expect(screen.getByRole('cell', { name: /Order packed/ })).toHaveAttribute('colspan', '2');

      observers.forEach(resize => resize(700));
      expect(await screen.findByRole('columnheader', { name: 'Timestamp' })).toBeVisible();
      expect(screen.getAllByRole('columnheader')).toHaveLength(5);
      expect(screen.getByRole('cell', { name: /Order packed/ })).toHaveAttribute('colspan', '5');
      expect(toggle).toHaveFocus();
      await user.keyboard(' ');
      expect(screen.queryByText('Order packed')).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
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
