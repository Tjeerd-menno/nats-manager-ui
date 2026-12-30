import { useId } from 'react';
import { Group, Stack, Text, Title } from '@mantine/core';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { EmptyState } from '../../../shared/EmptyState';
import { IconChartLine } from '@tabler/icons-react';
import type { MonitoringSnapshot } from '../types';
import { formatTime } from '../../../shared/formatting';

interface Props {
  snapshots: MonitoringSnapshot[];
}

function formatByteRate(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}MB/s`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}KB/s`;
  return `${value.toFixed(0)}B/s`;
}

export function ServerMetricsChart({ snapshots }: Readonly<Props>) {
  const hintId = useId();
  const latest = snapshots.find(snapshot => snapshot.status !== 'Unavailable');
  if (!latest) {
    return <EmptyState message="No monitoring data yet." icon={IconChartLine} />;
  }

  const { server } = latest;
  const single = snapshots.length === 1;
  const chartHeight = single ? 136 : 200;
  const chartData = [...snapshots].reverse().map(snapshot => snapshot.status === 'Unavailable' ? {
    time: formatTime(snapshot.timestamp),
    connections: null, inMsgsPerSec: null, outMsgsPerSec: null, inBytesPerSec: null, outBytesPerSec: null,
  } : ({
    time: formatTime(snapshot.timestamp),
    connections: snapshot.server.connections,
    inMsgsPerSec: Number(snapshot.server.inMsgsPerSec.toFixed(2)),
    outMsgsPerSec: Number(snapshot.server.outMsgsPerSec.toFixed(2)),
    inBytesPerSec: snapshot.server.inBytesPerSec,
    outBytesPerSec: snapshot.server.outBytesPerSec,
  }));

  return (
    <Stack>
      <Text size="sm" c="dimmed" style={{ textWrap: 'balance' }}>
        {latest !== snapshots[0] && <>Last available reading at {formatTime(latest.timestamp)}. </>}
        <span id={hintId}>Tap a chart or use the left and right arrow keys to inspect readings.</span>
      </Text>
      <Group gap="xs" align="baseline">
        <Title order={2} size="h4">Connections</Title>
        <Text fw={500}>{server.connections.toLocaleString()}</Text>
      </Group>
      <ResponsiveContainer width="100%" height={chartHeight}>
        <LineChart data={chartData} aria-describedby={hintId} title="Connections">
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="time" tick={{ fontSize: 12 }} stroke="var(--mantine-color-dimmed)" />
          <YAxis stroke="var(--mantine-color-dimmed)" allowDecimals={false} />
          <Tooltip contentStyle={{ backgroundColor: 'var(--mantine-color-body)' }} />
          <Line connectNulls={false} type="monotone" dataKey="connections" stroke="var(--mantine-color-blue-light-color)" strokeWidth={2} name="Connections" dot={single} />
        </LineChart>
      </ResponsiveContainer>

      <Group gap="xs" align="baseline">
        <Title order={2} size="h4">Message Rates</Title>
        <Text fw={500}>In {server.inMsgsPerSec.toLocaleString(undefined, { maximumFractionDigits: 2 })} msgs/s</Text>
        <Text fw={500}>Out {server.outMsgsPerSec.toLocaleString(undefined, { maximumFractionDigits: 2 })} msgs/s</Text>
      </Group>
      <ResponsiveContainer width="100%" height={chartHeight}>
        <LineChart data={chartData} aria-describedby={hintId} title="Message Rates">
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="time" tick={{ fontSize: 12 }} stroke="var(--mantine-color-dimmed)" />
          <YAxis stroke="var(--mantine-color-dimmed)" />
          <Tooltip contentStyle={{ backgroundColor: 'var(--mantine-color-body)' }} />
          <Legend />
          <Line connectNulls={false} type="monotone" dataKey="inMsgsPerSec" stroke="var(--mantine-color-green-light-color)" strokeWidth={2} name="In msgs/s" dot={single} />
          <Line connectNulls={false} type="monotone" dataKey="outMsgsPerSec" stroke="var(--mantine-color-orange-light-color)" strokeWidth={2} strokeDasharray="6 3" name="Out msgs/s" dot={single} />
        </LineChart>
      </ResponsiveContainer>

      <Group gap="xs" align="baseline">
        <Title order={2} size="h4">Byte Rates</Title>
        <Text fw={500}>In {formatByteRate(server.inBytesPerSec)}</Text>
        <Text fw={500}>Out {formatByteRate(server.outBytesPerSec)}</Text>
      </Group>
      <ResponsiveContainer width="100%" height={chartHeight}>
        <LineChart data={chartData} aria-describedby={hintId} title="Byte Rates">
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="time" tick={{ fontSize: 12 }} stroke="var(--mantine-color-dimmed)" />
          <YAxis stroke="var(--mantine-color-dimmed)" tickFormatter={formatByteRate} />
          <Tooltip contentStyle={{ backgroundColor: 'var(--mantine-color-body)' }} formatter={(value) => typeof value === 'number' ? formatByteRate(value) : String(value)} />
          <Legend />
          <Line connectNulls={false} type="monotone" dataKey="inBytesPerSec" stroke="var(--mantine-color-indigo-light-color)" strokeWidth={2} name="In bytes/s" dot={single} />
          <Line connectNulls={false} type="monotone" dataKey="outBytesPerSec" stroke="var(--mantine-color-red-light-color)" strokeWidth={2} strokeDasharray="6 3" name="Out bytes/s" dot={single} />
        </LineChart>
      </ResponsiveContainer>
    </Stack>
  );
}
