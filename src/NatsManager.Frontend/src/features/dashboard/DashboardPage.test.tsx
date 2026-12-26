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

  it('renders dashboard with data', () => {
    mockUseEnvironmentContext.mockReturnValue({
      selectedEnvironmentId: 'env-1',
      selectEnvironment: vi.fn(),
    });
    mockUseDashboard.mockReturnValue({
      data: {
        environment: { status: 'Available', name: 'Production', version: '2.10.0' },
        jetStream: { streamCount: 5, consumerCount: 12, unhealthyConsumers: 0, totalMessages: 10000, totalBytes: 1048576 },
        keyValue: { bucketCount: 3, totalKeys: 50 },
        alerts: [],
      },
      isLoading: false,
      error: null,
    } as unknown as ReturnType<typeof useDashboard>);

    renderWithProviders(<DashboardPage />);
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('12 consumers')).toBeInTheDocument();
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
