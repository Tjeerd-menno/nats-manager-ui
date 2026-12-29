import type { ResourceIndexItemRecord } from '../types/resource-index-read-model';

const displayNameCollator = new Intl.Collator(undefined);
const resources = new Map<string, ResourceIndexItemRecord>();
const listeners = new Set<() => void>();
let snapshot: ResourceIndexItemRecord[] | undefined;

export function indexResource(record: ResourceIndexItemRecord) {
  resources.set(record.id, record);
  // A list response can update hundreds of entries before the next render.
  if (snapshot) {
    snapshot = undefined;
    queueMicrotask(() => listeners.forEach(notify => notify()));
  }
}

export function getIndexedResources() {
  if (!snapshot) {
    // Materialize once per mutation batch pre-sorted by displayName so search queries avoid O(N log N) collation per keystroke.
    snapshot = Array.from(resources.values()).sort((left, right) =>
      displayNameCollator.compare(left.displayName, right.displayName),
    );
  }
  return snapshot;
}

export function subscribeToResources(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}
