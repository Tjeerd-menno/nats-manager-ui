import { Title, Text, SimpleGrid, Card, Badge, Group, Stack, Alert } from '@mantine/core';
import {
  IconPlugConnected,
  IconAlertTriangle,
} from '@tabler/icons-react';
import { useDashboard } from './hooks/useDashboard';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { LoadingState } from '../../shared/LoadingState';
import { EmptyState } from '../../shared/EmptyState';

export default function DashboardPage() {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const { data, isLoading, error } = useDashboard(selectedEnvironmentId);

  if (!selectedEnvironmentId) {
    return (
      <Stack>
        <Title order={2}>Dashboard</Title>
        <EmptyState
          message="Select an environment to view the dashboard."
          icon={IconPlugConnected}
        />
      </Stack>
    );
  }

  if (isLoading) {
    return <LoadingState view="dashboard" message="Loading dashboard…" />;
  }

  if (error || !data) {
    return (
      <Stack>
        <Title order={2}>Dashboard</Title>
        <Alert color="red" icon={<IconAlertTriangle size={16} />} title="Error">
          Failed to load dashboard data.
        </Alert>
      </Stack>
    );
  }

  const { jetStream } = data;
  const { connectionStatus } = data.environment;

  return (
    <Stack>
      <Title order={2}>Dashboard</Title>

      <Card withBorder mih={118}>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }}>
          <div>
            <Text size="sm" c="dimmed" fw={500}>Connection Status</Text>
            {connectionStatus === 'Available' ? <Text fw={500}>{connectionStatus}</Text> : <Badge color="red">{connectionStatus}</Badge>}
          </div>

          <div>
            <Text size="sm" c="dimmed" fw={500}>Streams</Text>
            <Text size="xl" fw={700}>{jetStream.streamCount}</Text>
            <Group gap="xs" mt="xs">
              <Text size="sm" c="dimmed">{jetStream.consumerCount} consumers</Text>
              {jetStream.unhealthyConsumers > 0 && (
                <Badge color="red" size="sm" variant="light">{jetStream.unhealthyConsumers} unhealthy</Badge>
              )}
            </Group>
          </div>

          <div>
            <Text size="sm" c="dimmed" fw={500}>KV Buckets</Text>
            <Text size="xl" fw={700}>{data.keyValue.bucketCount}</Text>
            <Text size="sm" c="dimmed" mt="xs">{data.keyValue.totalKeys} total keys</Text>
          </div>

          <div>
            <Text size="sm" c="dimmed" fw={500}>Total Messages</Text>
            <Text size="xl" fw={700}>{jetStream.totalMessages.toLocaleString()}</Text>
            <Text size="sm" c="dimmed" mt="xs">{(jetStream.totalBytes / 1024 / 1024).toFixed(1)} MB</Text>
          </div>
        </SimpleGrid>
      </Card>

      {data.alerts.length > 0 && (
        <Stack gap="xs">
          <Title order={4}>Alerts</Title>
          {data.alerts.map((alert) => (
            <Alert
              key={JSON.stringify([alert.resourceType, alert.resourceName, alert.severity, alert.message])}
              color={alert.severity === 'Error' ? 'red' : 'yellow'}
              title={`${alert.resourceType}: ${alert.resourceName}`}
              icon={<IconAlertTriangle size={16} />}
            >
              {alert.message}
            </Alert>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
