import { useEffect, useState } from 'react';
import { Title, Stack, Alert, Badge, Group, Text, Button } from '@mantine/core';
import { IconAlertTriangle, IconActivity } from '@tabler/icons-react';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { EmptyState } from '../../shared/EmptyState';
import { LoadingState } from '../../shared/LoadingState';
import { MonitoringStatusBadge } from './components/MonitoringStatusBadge';
import { ServerMetricsChart } from './components/ServerMetricsChart';
import { JetStreamMetricsCard } from './components/JetStreamMetricsCard';
import { useMonitoringHub } from './hooks/useMonitoringHub';

function formatHealthStatus(status: 'Ok' | 'Degraded' | 'Unavailable'): { color: string; label: string } {
  switch (status) {
    case 'Ok': return { color: 'green', label: 'Healthy' };
    case 'Degraded': return { color: 'yellow', label: 'Degraded' };
    case 'Unavailable': return { color: 'red', label: 'Unavailable' };
  }
}

function formatSampleAge(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h`;
}

function SampleAge({ timestamp }: { readonly timestamp: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(timestamp)) / 1000));
  return <time dateTime={timestamp}>{formatSampleAge(seconds)} ago</time>;
}

export default function MonitoringPage() {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const { snapshots, latestSnapshot, connectionStatus, isNotConfigured, error, reconnect } = useMonitoringHub(selectedEnvironmentId);

  if (!selectedEnvironmentId) {
    return (
      <Stack>
        <Title order={1} size="h2">Monitoring</Title>
        <EmptyState message="Select an environment to view monitoring." icon={IconActivity} />
      </Stack>
    );
  }

  if (connectionStatus === 'connecting' && snapshots.length === 0) {
    return <LoadingState view="monitoring" message="Connecting to monitoring…" />;
  }

  if (isNotConfigured) {
    return (
      <Stack>
        <Title order={1} size="h2">Monitoring</Title>
        <EmptyState
          message="Monitoring is not configured for this environment. Edit the environment to add a Monitoring URL."
          icon={IconActivity}
        />
      </Stack>
    );
  }

  const historical = connectionStatus !== 'connected';
  const healthBadge = latestSnapshot?.healthStatus
    ? formatHealthStatus(latestSnapshot.healthStatus)
    : null;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1} size="h2">Monitoring</Title>
        <Group>
          {healthBadge && (historical
            ? <Text>Last known {healthBadge.label.toLowerCase()}</Text>
            : <Badge color={healthBadge.color} variant="light">Health: {healthBadge.label}</Badge>
          )}
          <MonitoringStatusBadge status={connectionStatus} />
          {latestSnapshot && (
            <Text size="sm" c="dimmed">
              Last updated: {new Date(latestSnapshot.timestamp).toLocaleString()}
              {historical && <> (<SampleAge timestamp={latestSnapshot.timestamp} />)</>}
            </Text>
          )}
        </Group>
      </Group>

      {connectionStatus === 'disconnected' && (
        <Alert color="red" icon={<IconAlertTriangle size={16} />} title="Live monitoring disconnected">
          <Group justify="space-between">
            <Text size="sm">
              {latestSnapshot
                ? 'The charts show past readings. Reconnect to resume live updates.'
                : 'Reconnect to start receiving live metrics.'}
            </Text>
            <Button size="xs" onClick={reconnect}>Reconnect</Button>
          </Group>
          {error && (
            <details>
              <summary>Connection details</summary>
              <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{error}</Text>
            </details>
          )}
        </Alert>
      )}

      {latestSnapshot?.status === 'Unavailable' && (
        <Alert color="red" icon={<IconAlertTriangle size={16} />} title="Monitoring Endpoint Unavailable">
          The NATS monitoring endpoint is currently unreachable. Charts keep the last usable metrics.
        </Alert>
      )}

      {connectionStatus === 'reconnecting' && (
        <Alert color="yellow">Reconnecting to live monitoring…</Alert>
      )}

      <ServerMetricsChart snapshots={snapshots} />
      <JetStreamMetricsCard environmentId={selectedEnvironmentId} snapshots={snapshots} />
    </Stack>
  );
}
