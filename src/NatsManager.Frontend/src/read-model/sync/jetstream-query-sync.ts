import { indexResource } from '../collections/resource-index.collection';
import type { ConsumerInfo, StreamDetail, StreamInfo, StreamListItem } from '../../features/jetstream/types';
import { makeEnvironmentScopedId } from '../utils/collection-utils';

export function syncStreams(environmentId: string, streams: StreamListItem[], observedAtUtc = new Date().toISOString()) {
  for (const stream of streams) {
    syncStream(environmentId, stream, observedAtUtc);
  }
}

export function syncStreamDetail(environmentId: string, detail: StreamDetail, observedAtUtc = new Date().toISOString()) {
  syncStream(environmentId, detail.info, observedAtUtc);
  syncConsumers(environmentId, detail.info.name, detail.consumers, observedAtUtc);
}

export function syncStream(environmentId: string, stream: StreamListItem | StreamInfo, observedAtUtc = new Date().toISOString()) {
  const id = makeEnvironmentScopedId(environmentId, 'Stream', stream.name);
  indexResource({
    id,
    environmentId,
    resourceType: 'Stream',
    resourceId: stream.name,
    name: stream.name,
    displayName: stream.name,
    description: stream.description || null,
    status: 'Ok',
    freshness: 'Live',
    detailRoute: `/environments/${environmentId}/jetstream/streams/${encodeURIComponent(stream.name)}`,
    searchableText: [stream.name, stream.description, ...stream.subjects, 'stream'].filter(Boolean).join(' ').toLowerCase(),
    lastObservedAtUtc: observedAtUtc,
    indexedAtUtc: observedAtUtc,
  });
}

export function syncConsumers(environmentId: string, streamName: string, consumers: ConsumerInfo[], observedAtUtc = new Date().toISOString()) {
  for (const consumer of consumers) {
    syncConsumer(environmentId, streamName, consumer, observedAtUtc);
  }
}

export function syncConsumer(environmentId: string, streamName: string, consumer: ConsumerInfo, observedAtUtc = new Date().toISOString()) {
  const id = makeEnvironmentScopedId(environmentId, 'Consumer', streamName, consumer.name);
  indexResource({
    id,
    environmentId,
    resourceType: 'Consumer',
    resourceId: `${streamName}/${consumer.name}`,
    name: consumer.name,
    displayName: consumer.name,
    description: consumer.description,
    status: consumer.isHealthy ? 'Ok' : 'Degraded',
    freshness: 'Live',
    detailRoute: `/environments/${environmentId}/jetstream/streams/${encodeURIComponent(streamName)}/consumers/${encodeURIComponent(consumer.name)}`,
    searchableText: [consumer.name, consumer.description, streamName, 'consumer'].filter(Boolean).join(' ').toLowerCase(),
    lastObservedAtUtc: observedAtUtc,
    indexedAtUtc: observedAtUtc,
  });
}
