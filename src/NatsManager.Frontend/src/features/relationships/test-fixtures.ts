import type { ResourceNode } from './types';

export function resourceNode(overrides: Partial<ResourceNode> = {}): ResourceNode {
  return {
    nodeId: 'stream-orders',
    environmentId: 'env-1',
    resourceType: 'Stream',
    resourceId: 'ORDERS',
    displayName: 'ORDERS',
    status: 'Healthy',
    freshness: 'Live',
    isFocal: false,
    detailRoute: '/streams/orders',
    metadata: {},
    ...overrides,
  };
}
