import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test-utils';
import { writeMonitoringSnapshot } from '../../read-model/sync/monitoring-hub-sync';
import DashboardPage from './DashboardPage';

vi.mock('./hooks/useDashboard', () => ({
  useDashboard: vi.fn(),
}));

vi.mock('../environments/EnvironmentContext', () => ({
  useEnvironmentContext: vi.fn(),
}));

import { useDashboard } from './hooks/useDashboard';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
const mockUseDashboard = vi.mocked(useDashboard);
const mockUseEnvironmentContext = vi.mocked(useEnvironmentContext);

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows select environment message when no environment selected', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: null,
      selectEnvironment: vi.fn(),
    });
    mockUseDashboard.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useDashboard>);

    renderWithProviders(<DashboardPage />);
    expect(screen.getByText('Select an environment to view the dashboard.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View environments' })).toHaveAttribute('href', '/environments');
  });

  it('shows loading state', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseDashboard.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
    } as unknown as ReturnType<typeof useDashboard>);

    const { container } = renderWithProviders(<DashboardPage />);
    expect(container.querySelector('.mantine-Skeleton-root')).toBeInTheDocument();
    expect(screen.getByText('Loading dashboard…')).toBeInTheDocument();
  });

  it.each([false, true])('preserves alert scope and prioritizes alerts on phones (mobile=%s)', (mobile) => {
    const original = window.matchMedia;
    const match = vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      ...original(query), matches: mobile && query === '(max-width: 47.99em)',
    }));
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseDashboard.mockReturnValue({
      data: {
        environment: { connectionStatus: 'Available', lastSuccessfulContact: '2026-04-04T00:00:00Z' },
        jetStream: { streamCount: 5, consumerCount: 12, unhealthyConsumers: 0, totalMessages: 10000, totalBytes: 1048576 },
        keyValue: { bucketCount: 3, totalKeys: 50 },
        alerts: [
          { resourceType: 'Consumer', resourceName: 'ORDERS/billing', severity: 'warning', message: 'Pending delivery' },
          { resourceType: 'Consumer', resourceName: 'ORDERS/billing', severity: 'warning', message: 'Pending acknowledgment' },
        ],
      },
      isLoading: false,
      dataUpdatedAt: 12345,
      error: null,
    } as unknown as ReturnType<typeof useDashboard>);

    renderWithProviders(<DashboardPage />);
    match.mockRestore();
    expect(screen.getByText('Pending delivery')).toBeVisible();
    expect(screen.getByText('Pending acknowledgment')).toBeVisible();
    const inspect = screen.getByRole('link', { name: 'Inspect billing in ORDERS' });
    expect(inspect).toHaveAttribute('href', '/jetstream/streams/ORDERS/consumers/billing?environmentId=env-1');
    const overview = screen.getByRole('region', { name: 'Environment overview' });
    expect(inspect.compareDocumentPosition(overview)).toBe(mobile ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING);
    expect(screen.getByText(/Last server contact/)).toBeVisible();
    expect(screen.getByText(/Dashboard refreshed/)).toBeVisible();
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('12 consumers')).toBeInTheDocument();
  });

  it('distinguishes warning and error alerts for the same consumer without color', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    const target = { resourceType: 'Consumer', resourceName: 'ORDERS/billing' };
    mockUseDashboard.mockReturnValue({
      data: {
        environment: { connectionStatus: 'Available' },
        jetStream: { streamCount: 1, consumerCount: 1, unhealthyConsumers: 1, totalMessages: 2000, totalBytes: 1024 },
        keyValue: { bucketCount: 0, totalKeys: 0 },
        alerts: [
          { ...target, severity: 'warning', message: '1032 messages await first delivery (Pending).' },
          { ...target, severity: 'warning', message: 'Consumer is unhealthy. 1018 messages await acknowledgment (Ack Pending). 1234 messages were delivered more than once (Redelivered).' },
          { ...target, severity: 'error', message: 'Failed to load revision 1234.' },
        ],
      },
    } as unknown as ReturnType<typeof useDashboard>);

    renderWithProviders(<DashboardPage />);
    expect(screen.getByText('Warning · Consumer ORDERS/billing')).toBeVisible();
    expect(screen.getByText('Error · Consumer ORDERS/billing')).toBeVisible();
    expect(screen.getByText(`${(1032).toLocaleString()} messages await first delivery (Pending).`)).toBeVisible();
    expect(screen.getByText(/Consumer is unhealthy/)).toHaveTextContent(
      `Consumer is unhealthy. ${(1018).toLocaleString()} messages await acknowledgment (Ack Pending). ${(1234).toLocaleString()} messages were delivered more than once (Redelivered).`,
    );
    expect(screen.getByText('Failed to load revision 1234.')).toBeVisible();
  });

  it('shows polled data instead of values left behind by the Monitoring page', () => {
    writeMonitoringSnapshot({
      environmentId: 'env-visited',
      timestamp: '2026-01-01T00:00:00Z',
      server: {
        version: '2.10.0',
        connections: 1,
        totalConnections: 1,
        maxConnections: 100,
        inMsgsTotal: 0,
        outMsgsTotal: 0,
        inBytesTotal: 0,
        outBytesTotal: 0,
        inMsgsPerSec: 0,
        outMsgsPerSec: 0,
        inBytesPerSec: 0,
        outBytesPerSec: 0,
        uptimeSeconds: 0,
        memoryBytes: 0,
      },
      jetStream: { streamCount: 99, consumerCount: 88, totalMessages: 777, totalBytes: 0 },
      status: 'Ok',
      healthStatus: 'Ok',
    });
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-visited',
      selectEnvironment: vi.fn(),
    });
    mockUseDashboard.mockReturnValue({
      data: {
        environment: { connectionStatus: 'Unavailable', lastSuccessfulContact: null },
        jetStream: { streamCount: 5, consumerCount: 12, unhealthyConsumers: 0, totalMessages: 345, totalBytes: 1048576 },
        keyValue: { bucketCount: 3, totalKeys: 50 },
        alerts: [],
      },
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useDashboard>);

    renderWithProviders(<DashboardPage />);
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('12 consumers')).toBeInTheDocument();
    expect(screen.getByText('345')).toBeInTheDocument();
    expect(screen.getByText('1.0 MB')).toBeInTheDocument();
  });

  it('shows error when data fails to load', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseDashboard.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('fetch failed'),
    } as unknown as ReturnType<typeof useDashboard>);

    renderWithProviders(<DashboardPage />);
    expect(screen.getByText('Failed to load dashboard data.')).toBeInTheDocument();
  });
});
