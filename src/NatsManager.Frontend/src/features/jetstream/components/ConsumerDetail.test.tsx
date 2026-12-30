import userEvent from '@testing-library/user-event';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '../../../test-utils';
import { Route, Routes } from 'react-router-dom';
import JetStreamPage from '../JetStreamPage';
import { ConsumerDetail } from './ConsumerDetail';

vi.mock('../hooks/useJetStream', () => ({
  useConsumer: vi.fn(),
}));

vi.mock('../../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(() => ({
    selectedEnvironmentId: 'env-1',
    selectEnvironment: vi.fn(),
  })),
}));

import { useConsumer } from '../hooks/useJetStream';
const mockUseConsumer = vi.mocked(useConsumer);

describe('ConsumerDetail', () => {
  const props = { streamName: 'orders', consumerName: 'processor', backToStream: '/jetstream/streams/orders' };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('leads with a scoped exit and access guidance when a consumer is forbidden', async () => {
    const refetch = vi.fn();
    mockUseConsumer.mockReturnValue({
      error: { isAxiosError: true, response: { status: 403 } }, refetch,
    } as unknown as ReturnType<typeof useConsumer>);
    const search = '?search=ORD&environmentId=env-1';
    renderWithProviders(
      <Routes>
        <Route path="/jetstream/streams/:streamName/consumers/:consumerName" element={<JetStreamPage />} />
      </Routes>,
      { route: '/jetstream/streams/ORDERS/consumers/billing' + search },
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/selected environment.*administrator/);
    const back = screen.getByRole('link', { name: 'Back to ORDERS' });
    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(back).toHaveAttribute('href', '/jetstream/streams/ORDERS' + search);
    expect(back.getAttribute('href')).toBe(screen.getByRole('link', { name: 'ORDERS' }).getAttribute('href'));
    expect(back.compareDocumentPosition(retry)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await userEvent.setup().click(retry);
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('shows loading when data not ready', () => {
    mockUseConsumer.mockReturnValue({
      data: undefined,
      isLoading: true,
    } as ReturnType<typeof useConsumer>);

    renderWithProviders(<ConsumerDetail {...props} />);
    expect(screen.getByText('Loading consumer details...')).toBeInTheDocument();
  });

  it('keeps the previous reading beside the new one on refresh', async () => {
    const data = {
      observation: { freshness: 'live' }, name: 'processor', streamName: 'orders', isHealthy: true,
      numPending: 5, numAckPending: 12, numRedelivered: 0, state: { delivered: 40, ackFloor: 28 },
    };
    const next = { ...data, numAckPending: 7, state: { delivered: 40, ackFloor: 33 } };
    const refetch = vi.fn(async () => {
      mockUseConsumer.mockReturnValue({ data: next } as unknown as ReturnType<typeof useConsumer>);
      return { isSuccess: true };
    });
    mockUseConsumer.mockReturnValue({ data, refetch } as unknown as ReturnType<typeof useConsumer>);
    renderWithProviders(<ConsumerDetail {...props} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Refresh' }));
    const reading = await screen.findByText('Ack Pending 12 → 7 (-5)');
    expect(reading).toBeVisible();
    const changes = reading.closest('output');
    expect(changes).toHaveRole('status');
    expect(changes).toHaveAttribute('aria-atomic', 'true');
    expect(screen.getByText('Ack Floor 28 → 33 (+5)')).toBeVisible();
    expect(screen.getByText('Pending 5 (unchanged)')).toBeVisible();
  });

  it.each([
    { healthy: true, acks: 999, redeliveries: 99, ackAlert: false, redeliveryAlert: false },
    { healthy: false, acks: 1000, redeliveries: 99, ackAlert: true, redeliveryAlert: false },
    { healthy: false, acks: 999, redeliveries: 100, ackAlert: false, redeliveryAlert: true },
    { healthy: false, acks: 1018, redeliveries: 103, ackAlert: true, redeliveryAlert: true },
    { healthy: false, acks: 1, redeliveries: 0, ackAlert: false, redeliveryAlert: false },
    { healthy: true, acks: 1000, redeliveries: 100, ackAlert: false, redeliveryAlert: false },
  ])('shows reported health $healthy with $acks pending acknowledgments and $redeliveries redeliveries', ({
    healthy, acks, redeliveries, ackAlert, redeliveryAlert,
  }) => {
    mockUseConsumer.mockReturnValue({
      data: {
        observation: { freshness: 'live', timestamp: '2026-03-01T10:00:00Z' },
        name: 'processor',
        description: 'Order processor',
        streamName: 'orders',
        deliverPolicy: 'All',
        ackPolicy: 'Explicit',
        replayPolicy: 'Instant',
        numPending: 2000,
        numAckPending: acks,
        numRedelivered: redeliveries,
        isHealthy: healthy,
        lastDelivered: null,
        created: new Date().toISOString(),
        state: {
          delivered: 1320,
          ackFloor: 95,
          numAckPending: acks,
          numRedelivered: redeliveries,
          numPending: 2000,
          numWaiting: 0,
          lastDelivered: new Date().toISOString(),
        },
      },
      isLoading: false,
    } as unknown as ReturnType<typeof useConsumer>);

    renderWithProviders(<ConsumerDetail {...props} />);
    expect(screen.getByText('processor')).toBeInTheDocument();
    expect(screen.getByText(healthy ? 'Healthy' : 'Unhealthy')).toBeInTheDocument();
    const ackSummary = `${acks.toLocaleString()} pending acknowledgments (threshold ${(1000).toLocaleString()})`;
    const redeliverySummary = `${redeliveries.toLocaleString()} redeliveries (threshold 100)`;
    expect(screen.queryByText(ackSummary) !== null).toBe(ackAlert);
    expect(screen.queryByText(redeliverySummary) !== null).toBe(redeliveryAlert);
    expect(screen.getByText('Ack Pending').parentElement?.textContent?.includes('Threshold reached')).toBe(ackAlert);
    expect(screen.getByText('Redelivered').parentElement?.textContent?.includes('Threshold reached')).toBe(redeliveryAlert);
    expect(screen.getByText('Pending').parentElement).not.toHaveTextContent('Threshold reached');
    expect(screen.getByText(/whether Pending falls/)).toBeVisible();
    expect(!!screen.queryByText(/compare Ack Pending with Ack Floor/)).toBe(ackAlert);
    expect(!!screen.queryByText(/compare Redelivered/)).toBe(redeliveryAlert);
    expect(screen.getByText(/awaiting first delivery/i)).toBeVisible();
    expect(screen.getByText(/awaiting acknowledgment/i)).toBeVisible();
    expect(screen.getByText(/delivered more than once/i)).toBeVisible();
    expect(screen.getByText('Last delivery sequence')).toBeVisible();
    expect(screen.getByText((1320).toLocaleString())).toBeVisible();
    expect(screen.getByText('Live at fetch')).toBeVisible();
    const readings = screen.getByRole('group', { name: 'Acknowledgments' });
    expect(within(readings).getByText('Ack Pending')).toBeVisible();
    expect(within(readings).getByText(acks.toLocaleString())).toBeVisible();
    expect(within(readings).getByText('Ack Floor')).toBeVisible();
    expect(within(readings).getByText('95')).toBeVisible();
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    const relationships = screen.getByRole('button', { name: 'View Relationships' });
    expect(refresh).toBeVisible();
    expect(refresh.compareDocumentPosition(readings)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(readings.compareDocumentPosition(relationships)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
