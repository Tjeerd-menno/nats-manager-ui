import { Link } from 'react-router-dom';
import { Anchor, Card, SimpleGrid, Text, Stack, Title, Alert, Group } from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import type { MonitoringSnapshot } from '../types';
import { formatBytes, formatDateTime, formatTime } from '../../../shared/formatting';

interface Props {
  environmentId: string;
  snapshots: MonitoringSnapshot[];
}

function formatLarge(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

function formatDelta(n: number): string {
  if (n === 0) return 'No change';
  return `${n > 0 ? '+' : ''}${formatLarge(n)}`;
}

function DeltaText({ value }: { readonly value: number }) {
  const changeColor = value > 0 ? 'var(--mantine-color-green-light-color)' : 'var(--mantine-color-red-light-color)';
  return <Text size="xs" c={value === 0 ? 'dimmed' : changeColor}>{formatDelta(value)}</Text>;
}

export function JetStreamMetricsCard({ environmentId, snapshots }: Readonly<Props>) {
  const latest = snapshots.find(s => s.status !== 'Unavailable' && s.jetStream !== null);
  if (!latest?.jetStream) {
    return (
      <Alert icon={<IconInfoCircle size={16} />} color="blue">
        No JetStream metrics in these readings.{' '}
        <Anchor component={Link} to={`/environments/${encodeURIComponent(environmentId)}/monitoring/cluster`} underline="always" size="sm">
          Check JetStream status in Cluster Observability
        </Anchor>
      </Alert>
    );
  }

  const js = latest.jetStream;
  const previous = snapshots.find(s => s.status !== 'Unavailable' && s.jetStream !== null && s.timestamp !== latest.timestamp)?.jetStream;

  const chartData = [...snapshots].reverse().map(snapshot => {
    const metrics = snapshot.status === 'Unavailable' ? null : snapshot.jetStream;
    return {
      time: formatTime(snapshot.timestamp),
      totalMessages: metrics?.totalMessages ?? null,
      totalBytes: metrics?.totalBytes ?? null,
    };
  });

  return (
    <Stack>
      <Title order={2} size="h4">JetStream</Title>
      {latest !== snapshots[0] && (
        <Text size="sm" c="dimmed">Last available JetStream reading at {formatDateTime(latest.timestamp)}.</Text>
      )}
      <SimpleGrid cols={{ base: 2, sm: 4 }}>
        <Card padding="md" radius="md" withBorder><Text size="sm" c="dimmed">Streams</Text><Group justify="space-between" align="end"><Text size="xl" fw={700}>{js.streamCount}</Text>{previous && <DeltaText value={js.streamCount - previous.streamCount} />}</Group></Card>
        <Card padding="md" radius="md" withBorder><Text size="sm" c="dimmed">Consumers</Text><Group justify="space-between" align="end"><Text size="xl" fw={700}>{js.consumerCount}</Text>{previous && <DeltaText value={js.consumerCount - previous.consumerCount} />}</Group></Card>
        <Card padding="md" radius="md" withBorder><Text size="sm" c="dimmed">Messages</Text><Group justify="space-between" align="end"><Text size="xl" fw={700}>{formatLarge(js.totalMessages)}</Text>{previous && <DeltaText value={js.totalMessages - previous.totalMessages} />}</Group></Card>
        <Card padding="md" radius="md" withBorder><Text size="sm" c="dimmed">Bytes</Text><Group justify="space-between" align="end"><Text size="xl" fw={700}>{formatBytes(js.totalBytes)}</Text>{previous && <DeltaText value={js.totalBytes - previous.totalBytes} />}</Group></Card>
      </SimpleGrid>

      {previous && (
        <>
          <Title order={3} size="h5">JetStream Trends</Title>
          {[
            { key: 'totalMessages', label: 'Total Messages', format: formatLarge, color: 'var(--mantine-color-indigo-light-color)' },
            { key: 'totalBytes', label: 'Total Bytes', format: formatBytes, color: 'var(--mantine-color-blue-light-color)' },
          ].map(({ key, label, format, color }) => (
            <Stack key={key} gap="xs">
              <Text size="sm" fw={500}>{label}</Text>
              <ResponsiveContainer width="100%" height={160}>
                <AreaChart data={chartData} title={label}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="time" tick={{ fontSize: 12 }} stroke="var(--mantine-color-dimmed)" />
                  <YAxis stroke="var(--mantine-color-dimmed)" width={84} tickFormatter={format} allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--mantine-color-body)' }} formatter={value => typeof value === 'number' ? format(value) : String(value)} />
                  <Area type="monotone" dataKey={key} stroke={color} strokeWidth={2} fill={color} fillOpacity={0.12} name={label} connectNulls={false} />
                </AreaChart>
              </ResponsiveContainer>
            </Stack>
          ))}
        </>
      )}
    </Stack>
  );
}
