import { Stack, Group, Text, Badge, SimpleGrid } from '@mantine/core';
import { ClusterFreshnessBadge } from './ClusterFreshnessBadge';
import type { ClusterObservation, ClusterStatus } from '../types';

interface ClusterOverviewCardProps {
  observation: ClusterObservation;
}

const clusterStatusConfig: Record<ClusterStatus, { color: string; label: string }> = {
  Healthy: { color: 'green', label: 'Healthy' },
  Degraded: { color: 'yellow', label: 'Degraded' },
  Unavailable: { color: 'red', label: 'Unavailable' },
  Unknown: { color: 'gray', label: 'Unknown' },
};

function formatRate(value: number | null): string {
  if (value === null) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M/s`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K/s`;
  return `${value.toFixed(1)}/s`;
}

export function ClusterOverviewCard({ observation }: Readonly<ClusterOverviewCardProps>) {
  const statusConfig = clusterStatusConfig[observation.status] ?? clusterStatusConfig.Unknown;

  return (
    <section aria-label="Cluster Overview">
      <Stack gap="sm">
        <Group justify="space-between" gap="xs">
          <Group gap="xs">
            {observation.status === 'Healthy' ? <span>{statusConfig.label}</span> : <Badge color={statusConfig.color} variant="light">{statusConfig.label}</Badge>}
            <ClusterFreshnessBadge freshness={observation.freshness} />
          </Group>
          <Text size="sm" c="dimmed">
            Last observed: {new Date(observation.observedAt).toLocaleString()}
          </Text>
        </Group>

        <SimpleGrid cols={{ base: 2, sm: 3, md: 6 }}>
          <Stack gap={2}>
            <Text size="xs" c="dimmed">Servers</Text>
            <Text size="xl" fw={700}>{observation.serverCount}</Text>
          </Stack>

          <Stack gap={2}>
            <Text size="xs" c="dimmed">Degraded</Text>
            <Text
              size="xl"
              fw={700}
              c={observation.degradedServerCount > 0 ? 'red' : 'green'}
            >
              {observation.degradedServerCount}
            </Text>
          </Stack>

          <Stack gap={2}>
            <Text size="xs" c="dimmed">JetStream</Text>
            {observation.jetStreamAvailable === null ? (
              <Badge color="gray" variant="light" size="sm">Unknown</Badge>
            ) : (
              <Text>{observation.jetStreamAvailable ? 'Enabled' : 'Disabled'}</Text>
            )}
          </Stack>

          <Stack gap={2}>
            <Text size="xs" c="dimmed">Connections</Text>
            <Text size="xl" fw={700}>{observation.connectionCount?.toLocaleString('en-US') ?? '—'}</Text>
          </Stack>

          <Stack gap={2}>
            <Text size="xs" c="dimmed">In Msgs</Text>
            <Text size="xl" fw={700}>{formatRate(observation.inMsgsPerSecond)}</Text>
          </Stack>

          <Stack gap={2}>
            <Text size="xs" c="dimmed">Out Msgs</Text>
            <Text size="xl" fw={700}>{formatRate(observation.outMsgsPerSecond)}</Text>
          </Stack>
        </SimpleGrid>
      </Stack>
    </section>
  );
}
