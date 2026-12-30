import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { extractDataFreshness } from '../api/client';
import { renderWithProviders } from '../test-utils';
import { DataFreshnessIndicator } from './DataFreshnessIndicator';

it.each([{}, { 'x-data-freshness': 'other', 'x-data-timestamp': 'invalid' }])(
  'distinguishes browser receipt from missing or invalid observations', headers => {
    const data = extractDataFreshness(headers);
    expect(data).toEqual({ freshness: 'unknown', timestamp: undefined });
    const received = new Date('2026-01-02T03:04:05Z');
    renderWithProviders(<DataFreshnessIndicator {...data} receivedAt={received.getTime()} refresh={vi.fn()} refreshing={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('Freshness unknown');
    expect(screen.getByText(`Received ${received.toLocaleString()}`)).toBeVisible();
  },
);

it('qualifies live status, uses the timestamp reported by the server and refreshes on demand', async () => {
  const refresh = vi.fn();
  const timestamp = '2026-01-02T03:04:05.0012345+00:00';
  const data = extractDataFreshness({ 'x-data-freshness': 'live', 'x-data-timestamp': timestamp });
  renderWithProviders(<DataFreshnessIndicator {...data} receivedAt={42} refresh={refresh} refreshing={false} />);
  expect(screen.getByText('Live at fetch')).toBeVisible();
  expect(screen.getByText(`Server time ${new Date(timestamp).toLocaleString()}`)).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(refresh).toHaveBeenCalledOnce();
});
