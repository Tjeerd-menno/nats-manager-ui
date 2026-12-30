import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { apiClient } from '../../api/client';
import ResourceRelationshipMapPage from './ResourceRelationshipMapPage';
import { renderWithProviders } from '../../test-utils';
import { RelationshipEvidencePanel } from './RelationshipEvidencePanel';
import type { RelationshipEdge } from './types';
import { resourceNode } from './test-fixtures';

describe('RelationshipEvidencePanel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(SVGElement.prototype, 'getBBox');
  });

  it('prompts users to select a relationship item when nothing is selected', () => {
    renderWithProviders(<RelationshipEvidencePanel selectedNode={null} selectedEdge={null} />);

    expect(screen.getByText('Click or press Enter to inspect a node or edge.')).toBeInTheDocument();
  });

  it('renders node details, metadata, and opens node details', async () => {
    const user = userEvent.setup();
    const onOpenDetails = vi.fn();
    const node = resourceNode({
      displayName: 'Orders stream',
      metadata: {
        subjects: 'orders.*',
        storage: 'File',
      },
      isFocal: true,
    });

    renderWithProviders(
      <RelationshipEvidencePanel selectedNode={node} onOpenDetails={onOpenDetails} />,
    );

    expect(screen.getByRole('heading', { name: 'Orders stream' })).toBeInTheDocument();
    expect(screen.getByText('Stream · ORDERS')).toBeInTheDocument();
    expect(screen.getByText('Healthy')).toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText('Focal')).toBeInTheDocument();
    expect(screen.getByText('Metadata')).toBeInTheDocument();
    expect(screen.getByText('subjects:')).toBeInTheDocument();
    expect(screen.getByText('orders.*')).toBeInTheDocument();
    expect(screen.getByText('storage:')).toBeInTheDocument();
    expect(screen.getByText('File')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open details' }));

    expect(onOpenDetails).toHaveBeenCalledWith(node);
  });

  it('keeps focus and scroll at a filter as evidence changes', () => {
    const panel = (id: string) => <>
      <input aria-label="Filter" />
      <RelationshipEvidencePanel selectedNode={resourceNode({ nodeId: id })} onOpenDetails={vi.fn()} />
    </>;
    const { rerender } = renderWithProviders(panel('one'));
    const filter = screen.getByRole('textbox');
    filter.focus();
    const actions = screen.getByRole('button', { name: 'Open details' }).parentElement!;
    actions.scrollIntoView = vi.fn();

    rerender(panel('two'));
    expect(filter).toHaveFocus();
    expect(actions.scrollIntoView).not.toHaveBeenCalled();
  });

  it('focuses node actions on keyboard selection and shows evidence after selecting an edge', async () => {
    // React Flow measures nodes before drawing edges. jsdom has no layout.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60);
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true, value: () => new DOMRect(0, 0, 100, 20),
    });
    vi.stubGlobal('DOMMatrixReadOnly', class { m22 = 1; });
    vi.stubGlobal('ResizeObserver', class {
      readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) { this.callback = callback; }
      observe(target: Element) { this.callback([{ target } as ResizeObserverEntry], this); }
      unobserve() {}
      disconnect() {}
    });

    const stream = resourceNode({ isFocal: true });
    const consumer = resourceNode({
      nodeId: 'consumer-orders-worker', resourceType: 'Consumer', resourceId: 'worker', displayName: 'Worker',
    });
    vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        environmentId: 'env-1', generatedAt: '2026-01-02T03:04:05Z',
        focalResource: stream, nodes: [stream, consumer], edges: [relationshipEdge()],
        omittedCounts: { filteredNodes: 0, filteredEdges: 0, collapsedNodes: 0, collapsedEdges: 0, unsafeRelationships: 0 },
      },
    });

    renderWithProviders(
      <Routes>
        <Route path="/environments/:envId/relationships" element={<ResourceRelationshipMapPage />} />
      </Routes>,
      { route: '/environments/env-1/relationships?resourceType=Stream&resourceId=ORDERS' },
    );
    const worker = await screen.findByLabelText('Consumer Worker');
    expect(worker).toHaveTextContent('Consumer');
    worker.focus();
    fireEvent.keyDown(worker, { key: 'Enter', code: 'Enter' });
    expect(await screen.findByRole('button', { name: 'Recenter map' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Worker' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open details' })).toHaveFocus();
    fireEvent.click(await screen.findByLabelText('Worker Consumes from ORDERS'));

    expect(screen.getByText('Consumer ORDERS_WORKER reads from ORDERS.')).toBeVisible();

    fireEvent.click(screen.getByText('Worker'));
    expect(screen.queryByText('Evidence (2)')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Worker' })).toBeVisible();
  });

  it('renders edge details and evidence summaries', () => {
    const edge = relationshipEdge();

    renderWithProviders(<RelationshipEvidencePanel selectedNode={null} selectedEdge={edge} />);

    expect(screen.getByRole('heading', { name: 'Consumes from' })).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('Outbound · Observed')).toBeInTheDocument();
    expect(screen.getByText('Partial')).toBeInTheDocument();
    expect(screen.getByText('Evidence (2)')).toBeInTheDocument();
    expect(screen.getByText('JetStream')).toBeInTheDocument();
    expect(screen.getByText('consumer-config')).toBeInTheDocument();
    expect(screen.getByText('Consumer ORDERS_WORKER reads from ORDERS.')).toBeInTheDocument();
    expect(screen.getByText('Monitoring')).toBeInTheDocument();
    expect(screen.getByText('runtime-observation')).toBeInTheDocument();
    expect(screen.getByText('Consumer has pending messages.')).toBeInTheDocument();
  });
});

function relationshipEdge(): RelationshipEdge {
  return {
    edgeId: 'edge-1',
    environmentId: 'env-1',
    sourceNodeId: 'consumer-orders-worker',
    targetNodeId: 'stream-orders',
    relationshipType: 'ConsumesFrom',
    direction: 'Outbound',
    observationKind: 'Observed',
    confidence: 'High',
    freshness: 'Partial',
    status: 'Warning',
    evidence: [
      {
        sourceModule: 'JetStream',
        evidenceType: 'consumer-config',
        observedAt: '2026-01-02T03:04:05Z',
        freshness: 'Live',
        summary: 'Consumer ORDERS_WORKER reads from ORDERS.',
        safeFields: { consumer: 'ORDERS_WORKER' },
      },
      {
        sourceModule: 'Monitoring',
        evidenceType: 'runtime-observation',
        observedAt: '',
        freshness: 'Partial',
        summary: 'Consumer has pending messages.',
        safeFields: { pending: '42' },
      },
    ],
  };
}
