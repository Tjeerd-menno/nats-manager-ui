import type { ResourceIndexItemRecord } from '../types/resource-index-read-model';

const displayNameCollator = new Intl.Collator(undefined);
const resources = new Map<string, ResourceIndexItemRecord>();
const listeners = new Set<() => void>();
let snapshot: ResourceIndexItemRecord[] | undefined;

export function indexResource(record: ResourceIndexItemRecord) {
  resources.set(record.id, record);
  invalidateSnapshot();
}

export function clearIndexedResources(environmentId: string) {
  for (const [key, record] of resources) {
    if (record.environmentId === environmentId) resources.delete(key);
  }
  invalidateSnapshot();
}

function invalidateSnapshot() {
  // A list response can update hundreds of entries before the next render.
  if (snapshot) {
    snapshot = undefined;
    queueMicrotask(() => listeners.forEach(notify => notify()));
  }
}

export function getIndexedResources() {
  // Sort once per mutation batch so each search can retain display name order.
  snapshot ??= Array.from(resources.values()).sort((left, right) =>
    displayNameCollator.compare(left.displayName, right.displayName),
  );
  return snapshot;
}

export function subscribeToResources(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}
