import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { apiClient } from '../../../api/client';
import { renderWithProviders } from '../../../test-utils';
import ClusterObservabilityPage from './ClusterObservabilityPage';
import type { ClusterObservation, ServerObservation, ServerStatus } from './types';

vi.mock('../../environments/hooks/useEnvironmentChoices', () => ({
  useEnvironmentChoices: () => [{ id: 'west', name: 'Europe West', isProduction: true }],
}));

const overview: ClusterObservation = {
  environmentId: 'west', observedAt: '2026-01-02T03:04:05Z', status: 'Healthy', freshness: 'Live',
  serverCount: 0, degradedServerCount: 0, jetStreamAvailable: false, connectionCount: 0,
  inMsgsPerSecond: 0, outMsgsPerSecond: 0, servers: [], topology: [], warnings: [],
};

function server(serverId: string, serverName: string | null, status: ServerStatus): ServerObservation {
  return {
    environmentId: 'west', serverId, serverName, status, lastObservedAt: overview.observedAt,
    clusterName: null, version: null, uptimeSeconds: null, freshness: 'Live', connections: null,
    maxConnections: null, slowConsumers: null, memoryBytes: null, storageBytes: null,
    inMsgsPerSecond: null, outMsgsPerSecond: null, inBytesPerSecond: null, outBytesPerSecond: null,
    metricStates: [],
  };
}

function openCluster() {
  renderWithProviders(
    <Routes>
      <Route path="/environments/:envId/cluster" element={<ClusterObservabilityPage />} />
    </Routes>,
    { route: '/environments/west/cluster' },
  );
}

afterEach(() => vi.restoreAllMocks());

it('does not request cluster data without an environment', () => {
  const get = vi.spyOn(apiClient, 'get');
  renderWithProviders(<ClusterObservabilityPage />);
  expect(screen.getByText('No environment selected.')).toBeVisible();
  expect(get).not.toHaveBeenCalled();
});

it('can retry a failed request and an unavailable observation without displaying stale servers', async () => {
  const user = userEvent.setup();
  const get = vi.spyOn(apiClient, 'get')
    .mockRejectedValueOnce(new Error('Gateway timeout'))
    .mockResolvedValueOnce({ data: {
      ...overview, status: 'Unavailable', servers: [server('old', null, 'Stale')],
    } })
    .mockResolvedValue({ data: overview });

  openCluster();
  expect(screen.getByRole('status')).toHaveTextContent('Loading cluster overview…');
  expect(await screen.findByText('Gateway timeout')).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText(/currently unavailable for this environment/)).toBeVisible();
  expect(screen.queryByText('Gateway timeout')).not.toBeInTheDocument();
  expect(screen.queryByText('old')).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('No servers available.')).toBeVisible();
  expect(screen.getByText('Europe West (Production)')).toHaveTextContent('Europe West (Production) · west');
  expect(screen.getByText('Disabled')).toBeVisible();
  expect(get).toHaveBeenLastCalledWith('/environments/west/monitoring/cluster/overview');
  await user.click(screen.getByRole('tab', { name: 'Topology' }));
  expect(screen.getByText(/No topology relationships/)).toBeVisible();
});

it('orders servers by health then ID and searches both names and IDs case-insensitively', async () => {
  const user = userEvent.setup();
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: {
    ...overview, status: 'Degraded', serverCount: 4, degradedServerCount: 2,
    warnings: [{ code: 'SLOW', severity: 'Warning', message: 'Slow consumers detected', currentValue: 4, thresholdValue: 3 }],
    servers: [
      server('a', null, 'Unavailable'), server('west-2', 'Beta', 'Healthy'),
      server('b', 'East', 'Stale'), server('west-1', 'Alpha', 'Healthy'),
    ],
  } });

  openCluster();
  expect(await screen.findByText('Slow consumers detected')).toBeVisible();
  const names = () => screen.getAllByRole('button', { name: /View relationships for/ })
    .map(button => button.getAttribute('aria-label'));
  expect(names()).toEqual(['Alpha', 'Beta', 'East', 'a'].map(name => 'View relationships for ' + name));

  const search = screen.getByRole('textbox');
  await user.type(search, ' WEST ');
  expect(names()).toEqual(['View relationships for Alpha', 'View relationships for Beta']);
  await user.clear(search);
  await user.type(search, 'eAsT');
  expect(names()).toEqual(['View relationships for East']);
});

it('lazily loads the topology graph only when the Topology tab is opened', async ({ onTestFinished }) => {
  let releaseGraph!: () => void;
  const gate = new Promise<void>(resolve => { releaseGraph = resolve; });
  const graph = gate.then(() => vi.importActual('./ClusterTopologyGraph'));
  const loadGraph = vi.fn(() => graph);
  vi.doMock('./ClusterTopologyGraph', loadGraph);
  onTestFinished(() => { vi.doUnmock('./ClusterTopologyGraph'); });

  const user = userEvent.setup();
  vi.spyOn(apiClient, 'get').mockResolvedValue({
    data: {
      ...overview,
      serverCount: 2,
      servers: [server('srv-1', 'Node 1', 'Healthy'), server('srv-2', 'Node 2', 'Healthy')],
      topology: [
        {
          sourceNodeId: 'srv-1',
          targetNodeId: 'srv-2',
          type: 'Route',
          status: 'Healthy',
          freshness: 'Live',
          safeLabel: 'route-1-2',
        },
      ],
    },
  });

  openCluster();
  expect(await screen.findByText('Node 1')).toBeVisible();
  expect(loadGraph).not.toHaveBeenCalled();
  expect(document.querySelector('.react-flow')).not.toBeInTheDocument();

  await user.click(screen.getByRole('tab', { name: 'Topology' }));
  expect(screen.getByRole('status', { name: 'Loading topology' })).toBeVisible();
  await waitFor(() => expect(loadGraph).toHaveBeenCalledOnce());
  await act(async () => {
    releaseGraph();
    await graph;
  });
  expect(await screen.findByText('srv-1')).toBeInTheDocument();
  expect(document.querySelector('.react-flow')).toBeInTheDocument();
});
