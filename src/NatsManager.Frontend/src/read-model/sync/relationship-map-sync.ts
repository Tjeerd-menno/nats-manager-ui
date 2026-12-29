import { indexResource } from '../collections/resource-index.collection';
import type { RelationshipMap, ResourceHealthStatus } from '../../features/relationships/types';
import type { HealthStatus } from '../types/common';
import { makeEnvironmentScopedId } from '../utils/collection-utils';
import { normalizeResourceIndexType } from './resource-query-sync';

export function syncRelationshipMap(map: Pick<RelationshipMap, 'nodes' | 'generatedAt'>) {
  for (const node of map.nodes) {
    const resourceType = normalizeResourceIndexType(node.resourceType);
    const resourceIndexId = makeEnvironmentScopedId(node.environmentId, resourceType, node.resourceId);

    indexResource({
      id: resourceIndexId,
      environmentId: node.environmentId,
      resourceType,
      resourceId: node.resourceId,
      name: node.displayName,
      displayName: node.displayName,
      description: null,
      status: toHealthStatus(node.status),
      freshness: toRelationshipFreshness(node.freshness),
      detailRoute: node.detailRoute,
      searchableText: [node.displayName, node.resourceType, node.resourceId].join(' ').toLowerCase(),
      lastObservedAtUtc: map.generatedAt,
      indexedAtUtc: map.generatedAt,
    });
  }
}

function toHealthStatus(status: ResourceHealthStatus): HealthStatus {
  if (status === 'Healthy') return 'Ok';
  if (status === 'Warning' || status === 'Degraded' || status === 'Stale') return 'Degraded';
  if (status === 'Unavailable') return 'Unavailable';
  return 'Unknown';
}

function toRelationshipFreshness(freshness: RelationshipMap['nodes'][number]['freshness']) {
  if (freshness === 'Live') return 'Live';
  if (freshness === 'Stale') return 'Stale';
  return 'Unknown';
}
