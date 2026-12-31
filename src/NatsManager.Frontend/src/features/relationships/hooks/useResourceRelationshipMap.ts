import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { useAppNavigate } from '../../../shared/useAppNavigate';
import { apiClient } from '../../../api/client';
import { queryKeys } from '../../../api/queryKeys';
import type { RelationshipMap, ResourceType, MapFilter, ResourceNode } from '../types';
import { syncRelationshipMap } from '../../../read-model/sync/relationship-map-sync';

interface UseResourceRelationshipMapOptions {
  environmentId: string | null;
  resourceType: ResourceType | null;
  resourceId: string | null;
  filters?: Partial<MapFilter>;
}

export function useResourceRelationshipMap({
  environmentId,
  resourceType,
  resourceId,
  filters = {},
}: UseResourceRelationshipMapOptions) {
  const navigate = useAppNavigate();
  const location = useLocation();
  const [selectedNode, setSelectedNode] = useState<ResourceNode | null>(null);

  const depth = filters.depth ?? 1;
  const maxNodes = filters.maxNodes ?? 100;
  const maxEdges = filters.maxEdges ?? 500;
  const minimumConfidence = filters.minimumConfidence ?? 'Low';
  const includeInferred = filters.includeInferred ?? true;
  const includeStale = filters.includeStale ?? true;

  const enabled = !!environmentId && !!resourceType && !!resourceId;
  const resourceTypes = filters.resourceTypes ?? null;
  const relationshipTypes = filters.relationshipTypes ?? null;
  const healthStates = filters.healthStates ?? null;

  const query = useQuery<RelationshipMap>({
    queryKey: queryKeys.relationshipMap({
      environmentId,
      resourceType,
      resourceId,
      depth,
      maxNodes,
      maxEdges,
      minimumConfidence,
      includeInferred,
      includeStale,
      resourceTypes: resourceTypes?.join(',') ?? '',
      relationshipTypes: relationshipTypes?.join(',') ?? '',
      healthStates: healthStates?.join(',') ?? '',
    }),
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        resourceType: resourceType!,
        resourceId: resourceId!,
        depth: String(depth),
        maxNodes: String(maxNodes),
        maxEdges: String(maxEdges),
        minimumConfidence,
        includeInferred: String(includeInferred),
        includeStale: String(includeStale),
      });
      if (resourceTypes?.length) {
        params.set('resourceTypes', resourceTypes.join(','));
      }
      if (relationshipTypes?.length) {
        params.set('relationshipTypes', relationshipTypes.join(','));
      }
      if (healthStates?.length) {
        params.set('healthStates', healthStates.join(','));
      }
      const response = await apiClient.get<RelationshipMap>(
        `/environments/${environmentId}/relationships/map?${params.toString()}`, { signal },
      );
      syncRelationshipMap(response.data);
      return response.data;
    },
    enabled,
    placeholderData: (prev) => prev?.environmentId === environmentId &&
      prev.focalResource.resourceType === resourceType && prev.focalResource.resourceId === resourceId ? prev : undefined,
    staleTime: 30_000,
  });

  const recenter = useCallback(
    (node: ResourceNode) => {
      if (node.environmentId !== environmentId) return;
      setSelectedNode(null);
      const params = new URLSearchParams(location.search);
      params.set('resourceType', node.resourceType);
      params.set('resourceId', node.resourceId);
      params.delete('type');
      params.delete('id');
      navigate(`/environments/${environmentId}/relationships?${params.toString()}`, { state: location.state });
    },
    [environmentId, location.search, location.state, navigate, setSelectedNode]
  );

  const openDetails = useCallback(
    (node: ResourceNode) => {
      if (node.detailRoute && node.environmentId === environmentId) {
        navigate(node.detailRoute, { state: { environmentId: node.environmentId } });
      }
    },
    [environmentId, navigate]
  );

  const selection = selectedNode?.environmentId === environmentId ? selectedNode : null;
  return {
    ...query,
    selectedNode: selection && query.data
      ? query.data.nodes.find(node => node.nodeId === selection.nodeId) ?? null
      : selection,
    setSelectedNode,
    recenter,
    openDetails,
  };
}
