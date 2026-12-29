import { indexResource } from '../collections/resource-index.collection';
import type { EnvironmentDetail, EnvironmentListItem } from '../../features/environments/types';
import { calculateFreshness, makeEnvironmentScopedId } from '../utils/collection-utils';

type EnvironmentSource = EnvironmentListItem | EnvironmentDetail;

export function syncEnvironmentStatus(environment: EnvironmentSource, observedAtUtc = new Date().toISOString()) {
  const freshness = environment.lastSuccessfulContact
    ? calculateFreshness(environment.lastSuccessfulContact)
    : 'Unknown';

  const id = makeEnvironmentScopedId(environment.id, 'Environment', environment.id);
  indexResource({
    id,
    environmentId: environment.id,
    resourceType: 'Environment',
    resourceId: environment.id,
    name: environment.name,
    displayName: environment.name,
    description: environment.description || null,
    status: toEnvironmentHealthStatus(environment.connectionStatus),
    freshness,
    detailRoute: `/environments/${environment.id}`,
    searchableText: [environment.name, environment.description, environment.connectionStatus].filter(Boolean).join(' ').toLowerCase(),
    lastObservedAtUtc: environment.lastSuccessfulContact,
    indexedAtUtc: observedAtUtc,
  });
}

export function syncEnvironmentStatuses(environments: EnvironmentSource[], observedAtUtc = new Date().toISOString()) {
  for (const environment of environments) {
    syncEnvironmentStatus(environment, observedAtUtc);
  }
}

function toEnvironmentHealthStatus(connectionStatus: EnvironmentSource['connectionStatus']) {
  if (connectionStatus === 'Available') return 'Ok';
  if (connectionStatus === 'Degraded') return 'Degraded';
  if (connectionStatus === 'Unavailable') return 'Unavailable';
  return 'Unknown';
}
