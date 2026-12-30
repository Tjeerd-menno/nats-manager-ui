import { useLocation } from 'react-router-dom';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../../test-utils';
import { ClusterServerList } from './ClusterServerList';
import { useClusterServers } from '../hooks/useClusterServers';
import type { ServerObservation } from '../types';

vi.mock('../hooks/useClusterServers', () => ({
  useClusterServers: vi.fn(),
}));

const mockUseClusterServers = vi.mocked(useClusterServers);

describe('ClusterServerList', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-01-02T03:05:00Z').getTime());
    mockUseClusterServers.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders server metrics and relationship map actions', () => {
    mockUseClusterServers.mockReturnValue({
      servers: [
        serverObservation({
          serverId: 'srv-a',
          serverName: 'nats-a',
          version: '2.12.1',
          status: 'Healthy',
          connections: 8,
          slowConsumers: 1,
          memoryBytes: 1_073_741_824,
          inMsgsPerSecond: 12.345,
          outMsgsPerSecond: 6.7,
          lastObservedAt: '2026-01-02T03:04:15Z',
        }),
      ],
      isLoading: false,
      isError: false,
      error: null,
    });

    renderWithProviders(<ClusterServerList envId="env-1" />);

    expect(screen.getByText('Healthy')).toBeInTheDocument();
    expect(screen.getByText('nats-a')).toBeInTheDocument();
    expect(screen.getByText('srv-a')).toBeInTheDocument();
    expect(screen.getByText('2.12.1')).toBeInTheDocument();
    expect(screen.getByText('8')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('1.0 GB')).toBeInTheDocument();
    expect(screen.getByText('12.3/s')).toBeInTheDocument();
    expect(screen.getByText('6.7/s')).toBeInTheDocument();
    expect(screen.getByText('45s ago')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View relationships for/ })).toBeInTheDocument();
  });

  it.each([
    { width: 988, fontSize: '16px', columns: 2 },
    { width: 1148, fontSize: '16px', columns: 10 },
    { width: 1216, fontSize: '32px', columns: 2 },
  ])('fits metrics in a $width px pane at $fontSize root size', ({ width, fontSize, columns }) => {
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = fontSize;
    vi.stubGlobal('ResizeObserver', class {
      readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) { this.callback = callback; }
      observe(target: Element) {
        this.callback([{ target, contentRect: { width } } as ResizeObserverEntry], this);
      }
      unobserve() {}
      disconnect() {}
    });
    mockUseClusterServers.mockReturnValue({
      servers: [serverObservation({ serverName: 'West', connections: 8, slowConsumers: 2 })],
      isLoading: false, isError: false, error: null,
    });
    try {
      renderWithProviders(<ClusterServerList envId="env-1" />);
    } finally {
      root.style.fontSize = previous;
      vi.unstubAllGlobals();
    }
    const cells = screen.getAllByRole('cell');
    expect(cells).toHaveLength(columns);
    if (columns === 2) {
      expect(cells[0]).toHaveTextContent(/West.*srv-a.*Healthy.*Connections 8.*Slow consumers 2/);
    }
    expect(screen.getByRole('button', { name: 'View relationships for West' })).toBeVisible();
  });

  it('opens the chosen server in its own environment and escapes its identifier', async () => {
    const user = userEvent.setup();
    mockUseClusterServers.mockReturnValue({
      servers: [serverObservation({ serverId: 'nats+a&b', status: 'Warning', memoryBytes: 2_097_152 })],
      isLoading: false, isError: false, error: null,
    });
    function Location() {
      const { pathname, search } = useLocation();
      return <output>{pathname}{search}</output>;
    }
    renderWithProviders(<><ClusterServerList envId="env-1" /><Location /></>);

    expect(screen.getByText('2.0 MB')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'View relationships for nats+a&b' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      '/environments/env-1/relationships?resourceType=Server&resourceId=nats%2Ba%26b',
    );
  });

  it('passes search text to the server query and shows filtered empty state', async () => {
    const user = userEvent.setup();
    mockUseClusterServers.mockReturnValue({
      servers: [],
      isLoading: false,
      isError: false,
      error: null,
    });

    renderWithProviders(<ClusterServerList envId="env-1" />);

    expect(screen.getByText('No servers available.')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('Search by server ID or name…'), 'missing');

    expect(mockUseClusterServers).toHaveBeenLastCalledWith('env-1', { search: 'missing' });
    expect(screen.getByText('No servers match your search.')).toBeInTheDocument();
  });
});

function serverObservation(overrides: Partial<ServerObservation> = {}): ServerObservation {
  return {
    environmentId: 'env-1',
    serverId: 'srv-a',
    serverName: null,
    clusterName: 'nats',
    version: null,
    uptimeSeconds: null,
    status: 'Healthy',
    freshness: 'Live',
    connections: null,
    maxConnections: null,
    slowConsumers: null,
    memoryBytes: null,
    storageBytes: null,
    inMsgsPerSecond: null,
    outMsgsPerSecond: null,
    inBytesPerSecond: null,
    outBytesPerSecond: null,
    lastObservedAt: '2026-01-02T03:04:05Z',
    metricStates: [],
    ...overrides,
  };
}
