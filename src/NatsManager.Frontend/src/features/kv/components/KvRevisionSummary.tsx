import { Text } from '@mantine/core';
import { formatDateTime } from '../../../shared/formatting';
import type { KvKeyHistoryEntry } from '../types';

export function KvRevisionSummary({ entry }: Readonly<{ entry: KvKeyHistoryEntry }>) {
  return (
    <>
      <Text size="sm">Revision {entry.revision} · {entry.operation} · {entry.size.toLocaleString()} bytes</Text>
      <Text size="sm" c="dimmed">Updated {formatDateTime(entry.createdAt)}</Text>
    </>
  );
}
