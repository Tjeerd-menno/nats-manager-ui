import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test-utils';
import { StreamDetail } from './StreamDetail';

import { useCanOperate } from '../../../shared/useCanOperate';

vi.mock('../../../shared/useEnvironmentLabel', () => ({ useEnvironmentLabel: () => 'Europe West' }));
vi.mock('../../../shared/useCanOperate', () => ({ useCanOperate: vi.fn(() => true) }));

vi.mock('../hooks/useJetStream', () => ({
  useStream: vi.fn(),
  useDeleteStream: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  usePurgeStream: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useCreateStream: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useUpdateStream: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useCreateConsumer: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useDeleteConsumer: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useStreamMessages: vi.fn(() => ({ data: undefined, isLoading: false })),
}));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(() => ({
    selectedEnvironmentId: 'env-1',
    selectEnvironment: vi.fn(),
  })),
}));

import { useStream } from '../hooks/useJetStream';
const mockUseStream = vi.mocked(useStream);

describe('StreamDetail', () => {
  const defaultProps = {
    streamName: 'orders',
    onConsumerSelect: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows loading state', () => {
    mockUseStream.mockReturnValue({
      data: undefined,
      isLoading: true,
    } as ReturnType<typeof useStream>);

    renderWithProviders(<StreamDetail {...defaultProps} />);
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
  });

  it('ends a failed request and offers recovery', () => {
    mockUseStream.mockReturnValue({ isLoading: false, error: new Error() } as ReturnType<typeof useStream>);
    renderWithProviders(<StreamDetail {...defaultProps} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load stream');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to list' })).toHaveAttribute('href', '/jetstream/streams');
  });

  it.each([401, 403, 404])('hides cached data and cancels approval if access changes (%s)', async (status) => {
    const user = userEvent.setup();
    const data = {
      observation: { freshness: 'live' },
      info: { name: 'orders', messages: 5, bytes: 42, consumerCount: 0 },
      config: { subjects: ['orders.>'], maxMessages: -1, maxBytes: -1, denyPurge: false },
      consumers: [],
    };
    mockUseStream.mockReturnValue({ data } as unknown as ReturnType<typeof useStream>);
    const { rerender } = renderWithProviders(<StreamDetail {...defaultProps} />);
    await user.click(screen.getByRole('button', { name: 'Purge' }));
    await user.type(within(screen.getByRole('dialog')).getByRole('textbox'), 'orders');
    const error = { isAxiosError: true, response: { status } };
    mockUseStream.mockReturnValue({ data, error } as unknown as ReturnType<typeof useStream>);
    rerender(<StreamDetail {...defaultProps} />);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('orders.>')).toBeNull();
    expect(screen.queryByText('Message Browser')).toBeNull();
    expect(screen.queryByRole('button', { name: /Purge|Delete|Edit|Add Consumer/ })).toBeNull();
  });

  it.each([false, true])('links to consumers and opens a row before its delete action (mobile=%s)', async (mobile) => {
    const user = userEvent.setup();
    const original = window.matchMedia;
    const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: mobile && query.startsWith('(max-width:'),
    }));
    mockUseStream.mockReturnValue({
      data: {
        observation: { freshness: 'live' },
        info: { name: 'orders', messages: 5, bytes: 42, consumerCount: 1 },
        config: { subjects: ['orders.>'], maxMessages: -1, maxBytes: -1 },
        consumers: [{ name: 'billing', isHealthy: true, numPending: 42, numAckPending: 3 }],
      },
    } as unknown as ReturnType<typeof useStream>);

    renderWithProviders(<StreamDetail {...defaultProps} />);
    match.mockRestore();
    const heading = screen.getByRole('heading', { name: 'Consumers (1)', level: 2 });
    expect(screen.getByRole('link', { name: /Consumers/ })).toHaveAttribute('href', '#' + heading.id);
    expect(heading).toHaveAttribute('tabindex', '-1');
    const subject = screen.getByText('orders.>');
    if (mobile) {
      expect(subject).not.toBeVisible();
      await user.click(screen.getByText('Configuration'));
    }
    expect(subject).toBeVisible();

    screen.getByRole('button', { name: 'Add Consumer' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Open billing' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(defaultProps.onConsumerSelect).toHaveBeenCalledExactlyOnceWith('billing');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Delete consumer billing from orders' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(defaultProps.onConsumerSelect).toHaveBeenCalledTimes(1);
  });

  it.each([
    { width: 528, rootSize: '16px', compact: true },
    { width: 326, rootSize: '32px', compact: true },
    { width: 988, rootSize: '16px', compact: false },
    { width: 988, rootSize: '32px', compact: true },
  ])('adapts actions to a $width px pane at $rootSize without collapsing configuration', ({ width, rootSize, compact }) => {
    const pane = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width);
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = rootSize;
    mockUseStream.mockReturnValue({
      data: {
        observation: { freshness: 'live' },
        info: { name: 'orders', messages: 5, bytes: 42, consumerCount: 0 },
        config: { subjects: ['orders.>'], maxMessages: -1, maxBytes: -1 },
        consumers: [],
      },
    } as unknown as ReturnType<typeof useStream>);

    try {
      renderWithProviders(<StreamDetail {...defaultProps} />);
      expect(screen.getByText('orders.>')).toBeVisible();
      expect(screen.getByRole('columnheader', { name: compact ? 'Consumer' : 'Health' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'View Relationships' })).toBeVisible();
      expect(screen.getByRole('button', { name: compact ? 'Stream actions' : 'Edit' })).toBeVisible();
      expect(screen.queryAllByRole('button', { name: /^(Purge|Delete)$/ })).toHaveLength(compact ? 0 : 2);
    } finally {
      root.style.fontSize = previous;
      pane.mockRestore();
    }
  });

  it('surfaces unhealthy consumers before mobile actions and restores focus after approval is canceled', async () => {
    const user = userEvent.setup();
    const original = window.matchMedia;
    const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: query.startsWith('(max-width:'),
    }));
    mockUseStream.mockReturnValue({
      data: {
        observation: { freshness: 'live' },
        info: { name: 'orders', messages: 5, bytes: 42, consumerCount: 1 },
        config: { name: 'orders', subjects: ['orders.>'], maxMessages: -1, maxBytes: -1, replicas: 1, denyPurge: true },
        consumers: [{ name: 'billing', isHealthy: false, numPending: 42, numAckPending: 3 }],
      },
    } as unknown as ReturnType<typeof useStream>);

    renderWithProviders(<StreamDetail {...defaultProps} />);
    match.mockRestore();
    expect(screen.getByRole('link', { name: /1 unhealthy/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Stream actions' });
    await user.click(trigger);
    expect(screen.getByRole('menuitem', { name: 'Purge' })).toBeDisabled();
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Delete Stream' }));
    expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled();
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(trigger).toHaveFocus());

    await user.click(trigger);
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const edit = within(await screen.findByRole('dialog', { name: 'Update Stream' }));
    await user.click(edit.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('discards typed approval when a refresh forbids purge', async () => {
    const user = userEvent.setup();
    vi.mocked(useCanOperate).mockReturnValue(true);
    function setPolicy(denyPurge: boolean) {
      mockUseStream.mockReturnValue({
        data: {
          observation: { freshness: 'unknown' },
          info: { name: 'orders', messages: 5, bytes: 42, consumerCount: 0 },
          config: { subjects: ['orders.>'], maxMessages: -1, maxBytes: -1, denyPurge },
          consumers: [],
        },
      } as unknown as ReturnType<typeof useStream>);
    }
    setPolicy(false);
    const { rerender } = renderWithProviders(<StreamDetail {...defaultProps} />);
    await user.click(screen.getByRole('button', { name: 'Purge' }));
    const prompt = within(screen.getByRole('dialog'));
    await user.type(prompt.getByRole('textbox'), 'orders');
    expect(prompt.getByRole('button', { name: 'Purge' })).toBeEnabled();

    setPolicy(true);
    rerender(<StreamDetail {...defaultProps} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    setPolicy(false);
    rerender(<StreamDetail {...defaultProps} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const deletion = within(screen.getByRole('dialog'));
    expect(deletion.getByRole('textbox')).toHaveValue('');
    expect(deletion.getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it.each([true, false])('renders stale details and respects operator access (%s) and purge policy', (canOperate) => {
    vi.mocked(useCanOperate).mockReturnValue(canOperate);
    mockUseStream.mockReturnValue({
      data: {
        observation: { freshness: 'stale', timestamp: '2026-03-01T10:00:00Z' },
        info: {
          name: 'orders',
          description: 'Order events',
          subjects: ['orders.>'],
          retentionPolicy: 'Limits',
          storageType: 'File',
          messages: 100,
          bytes: 2048,
          consumerCount: 2,
          created: new Date().toISOString(),
          state: { messages: 100, bytes: 2048, firstSeq: 1, lastSeq: 100, firstTimestamp: null, lastTimestamp: null },
        },
        config: {
          name: 'orders',
          description: 'Order events',
          subjects: ['orders.>'],
          retentionPolicy: 'Limits',
          maxMessages: -1,
          maxBytes: -1,
          maxAge: 0,
          storageType: 'File',
          replicas: 1,
          discardPolicy: 'Old',
          maxMsgSize: -1,
          denyDelete: false,
          denyPurge: true,
          allowRollup: false,
        },
        consumers: [
          { name: 'billing', isHealthy: true, numPending: 42, numAckPending: 3, deliverPolicy: 'All', ackPolicy: 'Explicit' },
          { name: 'delivery', isHealthy: false, numPending: 8, numAckPending: 1200, deliverPolicy: 'All', ackPolicy: 'Explicit' },
        ],
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useStream>);

    renderWithProviders(<StreamDetail {...defaultProps} />);
    expect(screen.getByText('orders')).toBeInTheDocument();
    expect(screen.getByText('Stale')).toBeVisible();
    expect(screen.getByRole('link', { name: /Consumers 2 1 unhealthy/ })).toBeVisible();
    expect(screen.getByText(/Server time/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeVisible();
    const purge = screen.queryByRole('button', { name: 'Purge' });
    const deletion = screen.queryByRole('button', { name: 'Delete consumer billing from orders' });
    if (canOperate) expect(deletion).toBeVisible();
    else expect(deletion).toBeNull();
    if (canOperate) expect(purge).toBeDisabled();
    else expect(purge).not.toBeInTheDocument();
  });
});
