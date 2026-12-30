import { useMediaQuery } from '@mantine/hooks';
import { Link } from 'react-router-dom';
import { Anchor, Button, Title, Text, SimpleGrid, Badge, Group, Stack, Alert } from '@mantine/core';
import {
  IconPlugConnected,
  IconAlertTriangle,
} from '@tabler/icons-react';
import { useDashboard } from './hooks/useDashboard';
import { formatDateTime } from '../../shared/formatting';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { LoadingState } from '../../shared/LoadingState';
import { EmptyState } from '../../shared/EmptyState';

// DashboardAlert carries prose. Only localize the message counts emitted by GetDashboardQuery.
function formatConsumerAlert(message: string) {
  return message.replace(/(^|\. )(\d{1,19})(?= messages (?:await acknowledgment|await first delivery|were delivered more than once)\b)/g,
    (_, prefix: string, count: string) => prefix + BigInt(count).toLocaleString());
}

function ConsumerLink({ resourceName, environmentId }: { readonly resourceName: string; readonly environmentId: string }) {
  // Consumer alerts use the stream/consumer identifier supplied by GetDashboardQuery.
  const [stream, consumer] = resourceName.split('/');
  const path = stream && consumer
    ? `/jetstream/streams/${encodeURIComponent(stream)}/consumers/${encodeURIComponent(consumer)}?environmentId=${encodeURIComponent(environmentId)}`
    : '/jetstream/streams';
  return (
    <Anchor
      component={Link}
      to={path}
      state={{ environmentId }}
      size="sm"
      fw={600}
      underline="always"
      mih={44}
      style={{ display: 'inline-flex', alignItems: 'center', overflowWrap: 'anywhere' }}
    >
      {stream && consumer ? `Inspect ${consumer} in ${stream}` : 'Find consumer in JetStream'}
    </Anchor>
  );
}

export default function DashboardPage() {
  const mobile = useMediaQuery('(max-width: 47.99em)', undefined, { getInitialValueInEffect: false });
  const { selectedEnvironmentId } = useEnvironmentContext();
  const { data, isLoading, error, refetch, dataUpdatedAt, isStale, isFetching } = useDashboard(selectedEnvironmentId);

  if (!selectedEnvironmentId) {
    return (
      <Stack>
        <Title order={1} size="h2">Dashboard</Title>
        <EmptyState
          message="Select an environment to view the dashboard."
          icon={IconPlugConnected}
          action={<Button component={Link} to="/environments" variant="default">View environments</Button>}
        />
      </Stack>
    );
  }

  if (isLoading) {
    return <LoadingState view="dashboard" message="Loading dashboard…" />;
  }

  if (!data) {
    return (
      <Stack>
        <Title order={1} size="h2">Dashboard</Title>
        <Alert color="red" icon={<IconAlertTriangle size={16} />} title="Error">
          <Text size="sm">Failed to load dashboard data.</Text>
          <Button mt="xs" size="xs" variant="default" onClick={() => void refetch()}>Retry</Button>
        </Alert>
      </Stack>
    );
  }

  const groups = new Map<string, { alert: typeof data.alerts[number]; messages: Set<string> }>();
  for (const alert of data.alerts) {
    const key = JSON.stringify([alert.resourceType, alert.resourceName, alert.severity]);
    const group = groups.get(key);
    if (group) group.messages.add(alert.message);
    else groups.set(key, { alert, messages: new Set([alert.message]) });
  }

  const alerts = data.alerts.length > 0 && (
    <Stack gap="xs">
      <Title order={2} size="h4">Alerts</Title>
      {Array.from(groups, ([key, { alert, messages }]) => (
        <Alert
          key={key}
          color={alert.severity.toLowerCase() === 'error' ? 'red' : 'yellow'}
          title={`${alert.severity.charAt(0).toUpperCase()}${alert.severity.slice(1)} · ${alert.resourceType} ${alert.resourceName}`}
          icon={<IconAlertTriangle size={16} />}
        >
          {Array.from(messages, message => (
            <Text key={message} size="sm">{alert.resourceType === 'Consumer' ? formatConsumerAlert(message) : message}</Text>
          ))}
          {alert.resourceType === 'Consumer' && (
            <ConsumerLink resourceName={alert.resourceName} environmentId={selectedEnvironmentId} />
          )}
        </Alert>
      ))}
    </Stack>
  );

  const { jetStream } = data;
  const { connectionStatus, lastSuccessfulContact } = data.environment;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1} size="h2">Dashboard</Title>
        <Text size="sm" c="dimmed" className="local-timestamp">
          Dashboard refreshed {formatDateTime(dataUpdatedAt)}
        </Text>
      </Group>
      {(error || (isStale && !isFetching)) && (
        <Alert color="yellow" title="Dashboard data may be out of date">
          <Button size="xs" variant="default" onClick={() => void refetch()}>Refresh</Button>
        </Alert>
      )}

      {mobile && alerts}
      <section aria-label="Environment overview">
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md" verticalSpacing="sm">
          <div>
            <Text size="sm" c="dimmed" fw={500}>Connection Status</Text>
            {connectionStatus === 'Available' ? <Text fw={500}>{connectionStatus}</Text> : <Badge color="red">{connectionStatus}</Badge>}
            <Text size="sm" c="dimmed" mt="xs" className="local-timestamp">Last server contact {formatDateTime(lastSuccessfulContact, 'unknown')}</Text>
          </div>

          <div>
            <Text size="sm" c="dimmed" fw={500}>Streams</Text>
            <Text size="xl" fw={700}>{jetStream.streamCount}</Text>
            <Group gap="xs" mt="xs">
              <Text size="sm" c="dimmed">{jetStream.consumerCount} {jetStream.consumerCount === 1 ? 'consumer' : 'consumers'}</Text>
              {jetStream.unhealthyConsumers > 0 && (
                <Badge color="red" size="sm" variant="light">{jetStream.unhealthyConsumers} unhealthy</Badge>
              )}
            </Group>
          </div>

          <div>
            <Text size="sm" c="dimmed" fw={500}>KV Buckets</Text>
            <Text size="xl" fw={700}>{data.keyValue.bucketCount}</Text>
            <Text size="sm" c="dimmed" mt="xs">{data.keyValue.totalKeys} {data.keyValue.totalKeys === 1 ? 'key' : 'keys'}</Text>
          </div>

          <div>
            <Text size="sm" c="dimmed" fw={500}>Total Messages</Text>
            <Text size="xl" fw={700}>{jetStream.totalMessages.toLocaleString()}</Text>
            <Text size="sm" c="dimmed" mt="xs">{(jetStream.totalBytes / 1024 / 1024).toFixed(1)} MB</Text>
          </div>
        </SimpleGrid>
      </section>

      {!mobile && alerts}
    </Stack>
  );
}
