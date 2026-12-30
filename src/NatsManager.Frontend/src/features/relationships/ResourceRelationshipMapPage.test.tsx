import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { renderWithProviders } from '../../test-utils';
import ResourceRelationshipMapPage from './ResourceRelationshipMapPage';
import { resourceNode } from './test-fixtures';

const stream = resourceNode({ isFocal: true, detailRoute: '/jetstream/streams/ORDERS' });
const map = {
  environmentId: 'env-1', generatedAt: '2026-01-02T03:04:05Z',
  focalResource: stream, nodes: [stream], edges: [],
  omittedCounts: { filteredNodes: 0, filteredEdges: 0, collapsedNodes: 0, collapsedEdges: 0, unsafeRelationships: 0 },
};

function Location() {
  return <output aria-label="Map query">{useLocation().search}</output>;
}

function openMap(query: string) {
  renderWithProviders(
    <Routes>
      <Route path="/environments/:envId/relationships" element={<><ResourceRelationshipMapPage /><Location /></>} />
    </Routes>,
    { route: `/environments/env-1/relationships?${query}` },
  );
}

afterEach(() => vi.restoreAllMocks());

it('guides users to a resource without requesting an incomplete map', () => {
  const get = vi.spyOn(apiClient, 'get');
  openMap('resourceType=Stream');

  expect(screen.getByText('Select View Relationships on a resource detail page.')).toBeVisible();
  expect(get).not.toHaveBeenCalled();
});

it('offers a retry with the same filters and a safe exit when loading fails', async () => {
  const user = userEvent.setup();
  const get = vi.spyOn(apiClient, 'get')
    .mockRejectedValueOnce(new Error('Stream no longer exists'))
    .mockResolvedValueOnce({ data: map });
  openMap('resourceType=Stream&resourceId=ORDERS');

  expect(screen.getByText('Building relationship map…')).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load relationship map.');
  expect(screen.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/dashboard');
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('1 node · 0 edges')).toBeVisible();
  expect(get.mock.calls[1]?.[0]).toBe(get.mock.calls[0]?.[0]);
  expect(screen.getByRole('link', { name: 'Back to resource' })).toHaveAttribute('href', '/jetstream/streams/ORDERS');
  expect(screen.queryByText('Building relationship map…')).not.toBeInTheDocument();
});

it.each([
  ['Stale', 'Live', 'Live', 'Degraded Connection'],
  ['Live', 'Partial', 'Live', 'Degraded Connection'],
  ['Live', 'Live', 'Stale', 'Degraded Connection'],
  ['Partial', 'Unavailable', 'Live', 'Environment Unreachable'],
  ['Live', 'Stale', 'Unavailable', 'Environment Unreachable'],
])('reports the worst freshness across node %s, edge %s and evidence %s', async (node, edge, evidence, banner) => {
  const consumer = resourceNode({ nodeId: 'worker', resourceType: 'Consumer' });
  vi.spyOn(apiClient, 'get').mockResolvedValue({ data: {
    ...map,
    nodes: [{ ...stream, freshness: node }, consumer],
    edges: [{
      edgeId: 'reads', sourceNodeId: consumer.nodeId, targetNodeId: stream.nodeId,
      relationshipType: 'ConsumesFrom', freshness: edge, evidence: [{ freshness: evidence }],
    }],
  } });

  openMap('resourceType=Stream&resourceId=ORDERS');
  expect(await screen.findByText(banner)).toBeVisible();
});

it('flags the previous map and withholds evidence while a new filter is pending', async () => {
  const user = userEvent.setup();
  vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ data: map })
    .mockImplementationOnce(() => new Promise(() => {}));
  openMap('resourceType=Stream&resourceId=ORDERS');
  await user.click(await screen.findByLabelText('Include stale'));
  expect(await screen.findByText(/Updating map… Showing previous results/)).toBeVisible();
  expect(screen.getByText('Refreshing evidence…')).toBeVisible();
});

it('expands collapsed branches without losing the resource or filters from an older link', async () => {
  const user = userEvent.setup();
  const get = vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ data: {
      ...map, omittedCounts: { ...map.omittedCounts, collapsedNodes: 2, collapsedEdges: 1, unsafeRelationships: 1 },
    } })
    .mockResolvedValue({ data: map });

  openMap('type=Stream&id=ORDERS&depth=9&minConfidence=High&includeStale=FALSE&maxNodes=20&maxEdges=bad' +
    '&resourceTypes=Stream,%20Consumer&relationshipTypes=ConsumesFrom&healthStates=Healthy');
  expect(await screen.findByText('Degraded Connection')).toBeVisible();
  expect(screen.getByText(/2 nodes collapsed/)).toHaveTextContent('1 edge collapsed. 1 unsafe relationship excluded.');
  expect(screen.getByText('Depth: 3')).toBeVisible();
  expect(screen.getByLabelText('Include stale')).not.toBeChecked();

  await user.click(screen.getByRole('button', { name: 'Show more' }));
  await waitFor(() => expect(screen.queryByText('Branches collapsed')).not.toBeInTheDocument());
  const query = new URLSearchParams(screen.getByLabelText('Map query').textContent ?? '');
  expect(Object.fromEntries(query)).toEqual({
    resourceType: 'Stream', resourceId: 'ORDERS', depth: '3', minimumConfidence: 'High',
    includeStale: 'false', includeInferred: 'true', maxNodes: '45', maxEdges: '750',
    resourceTypes: 'Stream,Consumer', relationshipTypes: 'ConsumesFrom', healthStates: 'Healthy',
  });
  const request = new URL(get.mock.lastCall?.[0] ?? '', 'https://example.test');
  expect(request.pathname).toBe('/environments/env-1/relationships/map');
  expect(Object.fromEntries(request.searchParams)).toEqual(Object.fromEntries(query));
  expect(screen.queryByText('Degraded Connection')).not.toBeInTheDocument();
});

it('clears empty-result filters and reports an unreachable environment on the restored map', async () => {
  const user = userEvent.setup();
  vi.spyOn(apiClient, 'get')
    .mockResolvedValueOnce({ data: {
      ...map, nodes: [], omittedCounts: { ...map.omittedCounts, filteredNodes: 3, filteredEdges: 2 },
    } })
    .mockResolvedValue({ data: { ...map, nodes: [{ ...stream, freshness: 'Unavailable' }] } });

  openMap('resourceType=Stream&resourceId=ORDERS&healthStates=Warning&includeInferred=false&depth=2');
  expect(await screen.findByText(/3 nodes filtered/)).toHaveTextContent('2 edges filtered.');
  await user.click(screen.getByRole('button', { name: 'Clear filters' }));

  expect(await screen.findByText('Environment Unreachable')).toBeVisible();
  expect(screen.getByText('1 node · 0 edges')).toBeVisible();
  expect(screen.queryByText('No relationships match the current filters.')).not.toBeInTheDocument();
  expect(screen.getByText('Depth: 1')).toBeVisible();
  expect(screen.getByLabelText('Include inferred')).toBeChecked();
  expect(screen.getByLabelText('Map query')).not.toHaveTextContent('healthStates');
});
