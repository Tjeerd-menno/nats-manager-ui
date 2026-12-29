import { getIndexedResources } from '../collections/resource-index.collection';
import { syncConsumer, syncStream } from './jetstream-query-sync';

describe('JetStream read-model sync', () => {
  it('reconciles stream and consumer metadata from backend-confirmed data', () => {
    syncStream('env-1', {
      name: 'ORDERS',
      description: 'Order events',
      subjects: ['orders.*'],
      retentionPolicy: 'Limits',
      storageType: 'File',
      messages: 10,
      bytes: 1024,
      consumerCount: 1,
      created: '2026-01-01T00:00:00.000Z',
    });
    syncConsumer('env-1', 'ORDERS', {
      streamName: 'ORDERS',
      name: 'worker',
      description: null,
      deliverPolicy: 'All',
      ackPolicy: 'Explicit',
      filterSubject: null,
      numPending: 5,
      numAckPending: 0,
      numRedelivered: 0,
      isHealthy: true,
      created: '2026-01-01T00:00:00.000Z',
      state: {
        delivered: 10,
        ackFloor: 5,
        numPending: 5,
        numAckPending: 0,
        numRedelivered: 0,
      },
    });

    expect(getIndexedResources().find(item => item.id === 'env-1:Stream:ORDERS')?.searchableText).toContain('orders.*');
    expect(getIndexedResources().find(item => item.id === 'env-1:Consumer:ORDERS:worker')?.resourceType).toBe('Consumer');
  });
});
