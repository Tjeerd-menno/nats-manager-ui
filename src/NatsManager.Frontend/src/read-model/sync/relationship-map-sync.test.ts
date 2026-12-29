import { resourceNode } from '../../features/relationships/test-fixtures';
import { getIndexedResources } from '../collections/resource-index.collection';
import { syncRelationshipMap } from './relationship-map-sync';

it('indexes relationship nodes by environment and refreshes their search status', () => {
  const generatedAt = '2026-01-01T00:00:00.000Z';
  const node = resourceNode();
  syncRelationshipMap({ nodes: [node], generatedAt });

  const id = 'env-1:Stream:ORDERS';
  expect(getIndexedResources().find(item => item.id === id)).toMatchObject({
    displayName: 'ORDERS', searchableText: 'orders stream orders', status: 'Ok',
    freshness: 'Live', detailRoute: node.detailRoute, lastObservedAtUtc: generatedAt,
  });

  syncRelationshipMap({ nodes: [{ ...node, status: 'Warning', freshness: 'Stale' }], generatedAt });
  expect(getIndexedResources().find(item => item.id === id)).toMatchObject({ status: 'Degraded', freshness: 'Stale' });
});
