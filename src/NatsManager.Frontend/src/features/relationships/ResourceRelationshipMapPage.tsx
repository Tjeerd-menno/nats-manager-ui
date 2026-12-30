import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams, useParams } from 'react-router-dom';
import { Button, Stack, Title, Grid, Alert, Text, Group } from '@mantine/core';
import { IconShare2, IconAlertTriangle } from '@tabler/icons-react';
import { resourceLabels } from './labels';
import { useResourceRelationshipMap } from './hooks/useResourceRelationshipMap';
import { RelationshipFlow } from './RelationshipFlow';
import { RelationshipEvidencePanel } from './RelationshipEvidencePanel';
import { RelationshipFilters } from './RelationshipFilters';
import { CollapsedBranchCount } from './components/CollapsedBranchCount';
import { EmptyFilterState } from './components/EmptyFilterState';
import { LoadError } from '../../shared/LoadError';
import { LoadingState } from '../../shared/LoadingState';
import { EmptyState } from '../../shared/EmptyState';
import { StaleDataBanner } from '../../shared/StaleDataBanner';
import type {
  MapFilter,
  RelationshipConfidence,
  RelationshipEdge,
  RelationshipFreshness,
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

function isDegraded(freshness: RelationshipFreshness): boolean {
  return freshness === 'Partial' || freshness === 'Stale';
}

function getMapConnectionStatus(map: RelationshipMap): 'Available' | 'Degraded' | 'Unavailable' {
  let hasDegraded = map.omittedCounts.unsafeRelationships > 0;

  for (const { freshness } of map.nodes) {
    if (freshness === 'Unavailable') return 'Unavailable';
    hasDegraded ||= isDegraded(freshness);
  }

  for (const edge of map.edges) {
    if (edge.freshness === 'Unavailable') return 'Unavailable';
    hasDegraded ||= isDegraded(edge.freshness);

    for (const { freshness } of edge.evidence) {
      if (freshness === 'Unavailable') return 'Unavailable';
      hasDegraded ||= isDegraded(freshness);
    }
  }

  return hasDegraded ? 'Degraded' : 'Available';
}

function countLabel(count: number, item: 'node' | 'edge' | 'unsafe relationship') {
  return `${count.toLocaleString()} ${item}${count === 1 ? '' : 's'}`;
}

export default function ResourceRelationshipMapPage() {
  const { envId } = useParams<{ envId: string }>();
  const { state } = useLocation();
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
    setSearchParams(next, { replace: true, state });
  }, [resourceId, resourceType, searchParams, setSearchParams, state]);

  const clearFilters = useCallback(() => {
    updateFilters(defaultFilters);
  }, [updateFilters]);

  const { data, isLoading, isError, isFetching, isPlaceholderData, error, refetch, selectedNode, setSelectedNode, recenter, openDetails } =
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
    for (const edge of data.edges) {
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
        <Title order={1} size="h2">
          <Group component="span" gap="xs">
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

  const source = state?.fromResource ?? data?.focalResource.route ??
    data?.nodes.find(node => node.isFocal && node.environmentId === envId)?.detailRoute;
  const origin = typeof source === 'string' && /^\/[^/\\]/.test(source) ? source : null;
  const backLink = (
    <Button component={Link} to={origin ?? '/dashboard'} state={{ environmentId: envId }} variant="subtle" w="fit-content">
      {origin ? 'Back to resource' : 'Back to dashboard'}
    </Button>
  );

  if (isError) {
    return (
      <Stack>
        <Title order={1} size="h2">Relationship Map</Title>
        <LoadError resource="relationship map" error={error} retry={refetch} />
        {backLink}
      </Stack>
    );
  }

  if (!data) {
    return (
      <Stack>
        <Title order={1} size="h2">Relationship Map</Title>
        <EmptyState message="Resource not found." icon={IconShare2} />
        {backLink}
      </Stack>
    );
  }

  const updating = isFetching || isPlaceholderData;
  const omitted = data.omittedCounts;
  const hasOmissions =
    omitted.filteredNodes + omitted.filteredEdges + omitted.collapsedNodes + omitted.collapsedEdges + omitted.unsafeRelationships > 0;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1} size="h2">
          <Group component="span" gap="xs">
            <IconShare2 size={22} />
            Relationship Map
          </Group>
        </Title>
        {backLink}
      </Group>
      <Group gap="xs">
        <Text size="sm">{resourceLabels[data.focalResource.resourceType]}</Text>
        <Text fw={600}>{data.focalResource.displayName}</Text>
        <Text size="xs" c="dimmed">
          {countLabel(data.nodes.length, 'node')} · {countLabel(data.edges.length, 'edge')}
        </Text>
      </Group>

      {updating && <Text role="status">Updating map… Showing previous results.</Text>}
      <StaleDataBanner
        connectionStatus={connectionStatus}
        lastUpdated={data.generatedAt}
      />

      {hasOmissions && (
        <Alert color="yellow" icon={<IconAlertTriangle size={14} />} title="Some relationships omitted">
          {omitted.filteredNodes > 0 && `${countLabel(omitted.filteredNodes, 'node')} filtered. `}
          {omitted.filteredEdges > 0 && `${countLabel(omitted.filteredEdges, 'edge')} filtered. `}
          {omitted.collapsedNodes > 0 && `${countLabel(omitted.collapsedNodes, 'node')} collapsed. `}
          {omitted.collapsedEdges > 0 && `${countLabel(omitted.collapsedEdges, 'edge')} collapsed. `}
          {omitted.unsafeRelationships > 0 && `${countLabel(omitted.unsafeRelationships, 'unsafe relationship')} excluded.`}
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
            {updating ? <Text size="sm">Refreshing evidence…</Text> : (
              <RelationshipEvidencePanel
                selectedNode={selectedNode}
                selectedEdge={selectedEdgeId ? edgesById.get(selectedEdgeId) : undefined}
                onOpenDetails={openDetails}
                onRecenter={recenter}
              />
            )}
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
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
