import { Badge, Button, Group, Text } from '@mantine/core';
import type { DataFreshness } from '../api/types';

interface DataFreshnessIndicatorProps extends DataFreshness {
  receivedAt?: number;
  refresh: () => void;
  refreshing: boolean;
}

const labels = {
  live: 'Live at fetch',
  recent: 'Recent at fetch',
  stale: 'Stale',
  unknown: 'Freshness unknown',
};

export function DataFreshnessIndicator({
  freshness, timestamp, receivedAt, refresh, refreshing,
}: Readonly<DataFreshnessIndicatorProps>) {
  const reported = timestamp ? new Date(timestamp).toLocaleString() : null;
  const fallback = receivedAt ? `Received ${new Date(receivedAt).toLocaleString()}` : 'Time unknown';

  return (
    <Group gap="xs">
      <Group gap="xs" role="status">
        {freshness === 'stale'
          ? <Badge color="red" variant="dot">{labels.stale}</Badge>
          : <Text size="sm" fw={500}>{labels[freshness]}</Text>}
        <Text size="sm">
          {reported ? `Server time ${reported}` : fallback}
        </Text>
      </Group>
      <Button variant="subtle" size="xs" onClick={() => refresh()} loading={refreshing}>Refresh</Button>
    </Group>
  );
}
