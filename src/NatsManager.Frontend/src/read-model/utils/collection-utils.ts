import { FRESHNESS_THRESHOLDS, type Freshness } from '../types/common';

interface WritableCollection {
  readonly toArray: object[];
  has: unknown;
  insert: unknown;
  update: unknown;
  delete: unknown;
}

export function makeEnvironmentScopedId(environmentId: string, ...parts: Array<string | number | null | undefined>) {
  return [environmentId, ...parts.map(part => String(part ?? ''))].join(':');
}

export function calculateFreshness(
  observedAtUtc: string | null | undefined,
  now = Date.now(),
  thresholds = FRESHNESS_THRESHOLDS,
): Freshness {
  if (!observedAtUtc) return 'Unknown';

  const observedAt = Date.parse(observedAtUtc);
  if (Number.isNaN(observedAt)) return 'Unknown';

  const ageMs = Math.max(0, now - observedAt);
  if (ageMs <= thresholds.liveMs) return 'Live';
  if (ageMs <= thresholds.recentMs) return 'Recent';
  return 'Stale';
}

export function upsertRecord<T extends object>(
  collection: WritableCollection,
  key: string | number,
  record: T,
) {
  const has = collection.has as (key: string | number) => boolean;
  const insert = collection.insert as (record: T) => unknown;
  const update = collection.update as (key: string | number, callback: (draft: T) => void) => unknown;

  if (has.call(collection, key)) {
    update.call(collection, key, (draft: T) => {
      Object.assign(draft, record);
    });
    return;
  }

  insert.call(collection, record);
}

export function upsertRecords<T extends object>(
  collection: WritableCollection,
  entries: ReadonlyArray<{ key: string | number; record: T }>,
) {
  if (entries.length === 0) return;

  const has = collection.has as (key: string | number) => boolean;
  const insert = collection.insert as (records: T | T[]) => unknown;
  const update = collection.update as (key: string | number, callback: (draft: T) => void) => unknown;

  const toInsert: T[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    if (has.call(collection, entry.key)) {
      update.call(collection, entry.key, (draft: T) => {
        Object.assign(draft, entry.record);
      });
    } else {
      toInsert.push(entry.record);
    }
  }

  if (toInsert.length > 0) {
    insert.call(collection, toInsert);
  }
}

export function clearEnvironmentRecords<T extends { environmentId: string }, TKey extends string | number>(
  collection: WritableCollection,
  environmentId: string,
  getKey: (record: T) => TKey,
) {
  const deleteRecords = collection.delete as (keys: TKey[]) => unknown;
  const keys = (collection.toArray as T[])
    .filter(record => record.environmentId === environmentId)
    .map(getKey);

  if (keys.length > 0) {
    deleteRecords.call(collection, keys);
  }
}

export function trimCollectionByEnvironment<T extends { environmentId: string }>(
  collection: WritableCollection,
  environmentId: string,
  limit: number,
  getTimestamp: (record: T) => string,
  getKey: (record: T) => string | number,
  getTimestampMs?: (record: T) => number,
) {
  const all = collection.toArray as T[];
  const records: T[] = [];
  for (let i = 0; i < all.length; i += 1) {
    const record = all[i]!;
    if (record.environmentId === environmentId) {
      records.push(record);
    }
  }

  const excess = records.length - limit;
  if (excess <= 0) return;

  const deleteRecords = collection.delete as (keys: Array<string | number>) => unknown;
  const readTimestampMs = getTimestampMs ?? ((record: T) => Date.parse(getTimestamp(record)));

  // Common steady-state live tick: evict the single oldest entry in O(N) without sorting.
  if (excess === 1) {
    let oldestIndex = 0;
    let oldestMs = readTimestampMs(records[0]!);
    for (let i = 1; i < records.length; i += 1) {
      const ts = readTimestampMs(records[i]!);
      if (ts < oldestMs) {
        oldestMs = ts;
        oldestIndex = i;
      }
    }
    deleteRecords.call(collection, [getKey(records[oldestIndex]!)]);
    return;
  }

  const ranked = records.map(record => ({
    key: getKey(record),
    ts: readTimestampMs(record),
  }));
  ranked.sort((left, right) => right.ts - left.ts);

  const staleKeys = ranked.slice(limit).map(item => item.key);
  if (staleKeys.length > 0) {
    deleteRecords.call(collection, staleKeys);
  }
}
