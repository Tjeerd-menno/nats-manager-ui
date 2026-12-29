import { useCallback, useMemo, useState } from 'react';
import { useSearchParams, useParams } from 'react-router-dom';
import { Stack, Title, Grid, Alert, Text, Group } from '@mantine/core';
import { IconShare2, IconAlertTriangle } from '@tabler/icons-react';
import { useResourceRelationshipMap } from './hooks/useResourceRelationshipMap';
import { RelationshipFlow } from './RelationshipFlow';
import { RelationshipEvidencePanel } from './RelationshipEvidencePanel';
import { RelationshipFilters } from './RelationshipFilters';
import { CollapsedBranchCount } from './components/CollapsedBranchCount';
import { EmptyFilterState } from './components/EmptyFilterState';
import { LoadingState } from '../../shared/LoadingState';
import { EmptyState } from '../../shared/EmptyState';
import { StaleDataBanner } from '../../shared/StaleDataBanner';
import type {
  MapFilter,
  RelationshipConfidence,
  RelationshipEdge,
  RelationshipType,
  ResourceHealthStatus,
  ResourceType,
  RelationshipMap,
} from './types';

const defaultFilters: MapFilter = {
  depth: 1,
  resourceTypes: null,
  relationshipTypes: null,
  healthStates: null,
  minimumConfidence: 'Low',
  includeInferred: true,
  includeStale: true,
  maxNodes: 100,
  maxEdges: 500,
};

function splitParam<T extends string>(value: string | null): T[] | null {
  if (!value) return null;
  const values = value.split(',').map((item) => item.trim()).filter(Boolean);
  return values.length > 0 ? (values as T[]) : null;
}

function numberParam(value: string | null, fallback: number): number {
  const parsed = value ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolParam(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  return value.toLowerCase() !== 'false';
}

function getMapConnectionStatus(map: RelationshipMap): 'Available' | 'Degraded' | 'Unavailable' {
  let hasDegraded = map.omittedCounts.unsafeRelationships > 0;

  for (let i = 0; i < map.nodes.length; i += 1) {
    const freshness = map.nodes[i]!.freshness;
    if (freshness === 'Unavailable') return 'Unavailable';
    if (freshness === 'Partial' || freshness === 'Stale') hasDegraded = true;
  }

  for (let i = 0; i < map.edges.length; i += 1) {
    const edge = map.edges[i]!;
    if (edge.freshness === 'Unavailable') return 'Unavailable';
    if (edge.freshness === 'Partial' || edge.freshness === 'Stale') hasDegraded = true;

    const evidenceList = edge.evidence;
    for (let j = 0; j < evidenceList.length; j += 1) {
      const freshness = evidenceList[j]!.freshness;
      if (freshness === 'Unavailable') return 'Unavailable';
      if (freshness === 'Partial' || freshness === 'Stale') hasDegraded = true;
    }
  }

  return hasDegraded ? 'Degraded' : 'Available';
}

export default function ResourceRelationshipMapPage() {
  const { envId } = useParams<{ envId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const typeParam = searchParams.get('resourceType') ?? searchParams.get('type');
  const idParam = searchParams.get('resourceId') ?? searchParams.get('id');

  const resourceType = typeParam as ResourceType | null;
  const resourceId = idParam;
  const filters = useMemo<MapFilter>(() => ({
    depth: Math.min(3, Math.max(1, numberParam(searchParams.get('depth'), defaultFilters.depth))),
    resourceTypes: splitParam<ResourceType>(searchParams.get('resourceTypes')),
    relationshipTypes: splitParam<RelationshipType>(searchParams.get('relationshipTypes')),
    healthStates: splitParam<ResourceHealthStatus>(searchParams.get('healthStates')),
    minimumConfidence: (searchParams.get('minimumConfidence') ??
      searchParams.get('minConfidence') ??
      defaultFilters.minimumConfidence) as RelationshipConfidence,
    includeInferred: boolParam(searchParams.get('includeInferred'), defaultFilters.includeInferred),
    includeStale: boolParam(searchParams.get('includeStale'), defaultFilters.includeStale),
    maxNodes: Math.min(500, Math.max(1, numberParam(searchParams.get('maxNodes'), defaultFilters.maxNodes))),
    maxEdges: Math.min(2000, Math.max(1, numberParam(searchParams.get('maxEdges'), defaultFilters.maxEdges))),
  }), [searchParams]);

  const updateFilters = useCallback((nextFilters: MapFilter) => {
    const next = new URLSearchParams(searchParams);
    if (resourceType) next.set('resourceType', resourceType);
    if (resourceId) next.set('resourceId', resourceId);
    next.delete('type');
    next.delete('id');
    next.delete('minConfidence');
    next.set('depth', String(nextFilters.depth));
    next.set('minimumConfidence', nextFilters.minimumConfidence);
    next.set('includeInferred', String(nextFilters.includeInferred));
    next.set('includeStale', String(nextFilters.includeStale));
    next.set('maxNodes', String(nextFilters.maxNodes));
    next.set('maxEdges', String(nextFilters.maxEdges));

    const setList = (key: string, values: readonly string[] | null) => {
      if (values?.length) next.set(key, values.join(','));
      else next.delete(key);
    };

    setList('resourceTypes', nextFilters.resourceTypes);
    setList('relationshipTypes', nextFilters.relationshipTypes);
    setList('healthStates', nextFilters.healthStates);
    setSearchParams(next, { replace: true });
  }, [resourceId, resourceType, searchParams, setSearchParams]);

  const clearFilters = useCallback(() => {
    updateFilters(defaultFilters);
  }, [updateFilters]);

  const { data, isLoading, isError, error, selectedNode, setSelectedNode, recenter, openDetails } =
    useResourceRelationshipMap({
      environmentId: envId ?? null,
      resourceType,
      resourceId,
      filters,
    });

  const connectionStatus = useMemo(
    () => (data ? getMapConnectionStatus(data) : 'Available'),
    [data],
  );

  const edgesById = useMemo(() => {
    const index = new Map<string, RelationshipEdge>();
    if (!data) return index;
    for (let i = 0; i < data.edges.length; i += 1) {
      const edge = data.edges[i]!;
      index.set(edge.edgeId, edge);
    }
    return index;
  }, [data]);

  const handleNodeSelect = useCallback((node: typeof selectedNode) => {
    setSelectedEdgeId(null);
    setSelectedNode(node);
  }, [setSelectedNode]);

  const handleEdgeSelect = useCallback((edgeId: string) => {
    setSelectedNode(null);
    setSelectedEdgeId(edgeId);
  }, [setSelectedNode]);

  if (!envId || !resourceType || !resourceId) {
    return (
      <Stack>
        <Title order={2}>
          <Group gap="xs">
            <IconShare2 size={22} />
            Relationship Map
          </Group>
        </Title>
        <EmptyState
          message="Select View Relationships on a resource detail page."
          icon={IconShare2}
        />
      </Stack>
    );
  }

  if (isLoading) {
    return <LoadingState view="relationships" message="Building relationship map…" />;
  }

  if (isError) {
    const message = error instanceof Error ? error.message : 'Failed to load relationship map.';
    return (
      <Stack>
        <Title order={2}>Relationship Map</Title>
        <Alert color="red" icon={<IconAlertTriangle size={16} />} title="Error">
          {message}
        </Alert>
      </Stack>
    );
  }

  if (!data) {
    return (
      <Stack>
        <Title order={2}>Relationship Map</Title>
        <EmptyState message="Resource not found." icon={IconShare2} />
      </Stack>
    );
  }

  const omitted = data.omittedCounts;
  const hasOmissions =
    omitted.filteredNodes + omitted.filteredEdges + omitted.collapsedNodes + omitted.collapsedEdges > 0;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>
          <Group gap="xs">
            <IconShare2 size={22} />
            Relationship Map
          </Group>
        </Title>
        <Group gap="xs">
          <Text size="sm">{data.focalResource.resourceType}</Text>
          <Text fw={600}>{data.focalResource.displayName}</Text>
          <Text size="xs" c="dimmed">
            {data.nodes.length} node(s) · {data.edges.length} edge(s)
          </Text>
        </Group>
      </Group>

      <StaleDataBanner
        connectionStatus={connectionStatus}
        lastUpdated={data.generatedAt}
      />

      {hasOmissions && (
        <Alert color="yellow" icon={<IconAlertTriangle size={14} />} title="Some relationships omitted">
          {omitted.filteredNodes > 0 && `${omitted.filteredNodes} node(s) filtered. `}
          {omitted.filteredEdges > 0 && `${omitted.filteredEdges} edge(s) filtered. `}
          {omitted.collapsedNodes > 0 && `${omitted.collapsedNodes} node(s) collapsed. `}
          {omitted.unsafeRelationships > 0 &&
            `${omitted.unsafeRelationships} unsafe relationship(s) excluded.`}
        </Alert>
      )}

      {data.nodes.length === 0 && <EmptyFilterState onClearFilters={clearFilters} />}

      <Grid>
        <Grid.Col span={{ base: 12, md: 8 }}>
          {data.nodes.length > 0 && (
            <RelationshipFlow
              map={data}
              selectedNode={selectedNode}
              onNodeSelect={handleNodeSelect}
              onEdgeSelect={handleEdgeSelect}
              onRecenter={recenter}
            />
          )}
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Stack>
            <RelationshipFilters
              filters={filters}
              onChange={updateFilters}
              onClear={clearFilters}
            />
            <CollapsedBranchCount
              omittedCounts={data.omittedCounts}
              maxNodes={filters.maxNodes}
              maxEdges={filters.maxEdges}
              onIncreaseLimits={(limits) => updateFilters({ ...filters, ...limits })}
            />
            <RelationshipEvidencePanel
              selectedNode={selectedNode}
              selectedEdge={selectedEdgeId ? edgesById.get(selectedEdgeId) : undefined}
              onOpenDetails={openDetails}
            />
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
