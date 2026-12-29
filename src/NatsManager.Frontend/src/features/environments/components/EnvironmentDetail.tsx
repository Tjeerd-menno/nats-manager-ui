import { Card, Group, Stack, Text, Title, Badge, SimpleGrid, Button } from '@mantine/core';
import { IconPlugConnected } from '@tabler/icons-react';
import { isAxiosError } from 'axios';
import { useEnvironment, useTestConnection } from '../hooks/useEnvironments';
import type { EnvironmentDetail as Environment } from '../types';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';
import { LoadingState } from '../../../shared/LoadingState';

interface EnvironmentDetailProps {
  environmentId: string;
}

export function EnvironmentDetail({ environmentId }: Readonly<EnvironmentDetailProps>) {
  const { data: environment, isLoading, error } = useEnvironment(environmentId);
  if (isAxiosError(error) && (error.response?.status === 404 || error.response?.status === 403)) {
    return <Text role="alert">Environment not found or no longer accessible.</Text>;
  }
  if (isLoading || !environment) {
    return <LoadingState view="environment" message="Loading environment details..." />;
  }

  // A health refresh changes updatedAt even when the tested connection is unchanged.
  const target = [environment.id, environment.serverUrl, environment.credentialType, environment.isEnabled];
  return <EnvironmentView key={JSON.stringify(target)} environment={environment} />;
}

function EnvironmentView({ environment }: { readonly environment: Environment }) {
  const testMutation = useTestConnection();
  return (
    <Stack>
      <Group justify="space-between">
        <Group>
          <Title order={2}>{environment.name}</Title>
          <ConnectionStatusBadge status={environment.connectionStatus} />
          {environment.isProduction && <Badge color="red" variant="light">PRODUCTION</Badge>}
          {!environment.isEnabled && <Badge color="gray" variant="light">Disabled</Badge>}
        </Group>
        <Button
          leftSection={<IconPlugConnected size={16} />}
          variant="outline"
          onClick={() => testMutation.mutate(environment.id)}
          loading={testMutation.isPending}
        >
          Test Connection
        </Button>
      </Group>

      {environment.description && (
        <Text c="dimmed">{environment.description}</Text>
      )}

      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <Card withBorder>
          <Stack gap="xs">
            <Text size="sm" c="dimmed">Server URL</Text>
            <Text fw={500}>{environment.serverUrl}</Text>
          </Stack>
        </Card>
        <Card withBorder>
          <Stack gap="xs">
            <Text size="sm" c="dimmed">Credential Type</Text>
            <Text fw={500}>{environment.credentialType}</Text>
          </Stack>
        </Card>
        <Card withBorder>
          <Stack gap="xs">
            <Text size="sm" c="dimmed">Last Successful Contact</Text>
            <Text fw={500}>
              {environment.lastSuccessfulContact
                ? new Date(environment.lastSuccessfulContact).toLocaleString()
                : 'Never'}
            </Text>
          </Stack>
        </Card>
        <Card withBorder>
          <Stack gap="xs">
            <Text size="sm" c="dimmed">Created</Text>
            <Text fw={500}>{new Date(environment.createdAt).toLocaleString()}</Text>
          </Stack>
        </Card>
      </SimpleGrid>

      {testMutation.isSuccess && (
        <Card withBorder>
          <Title order={4} mb="sm">Connection Test Result</Title>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <Group>
              <Text size="sm" c="dimmed">Reachable:</Text>
              {testMutation.data.reachable ? 'Yes' : <Badge color="red">No</Badge>}
            </Group>
            {testMutation.data.latencyMs != null && (
              <Group>
                <Text size="sm" c="dimmed">Latency:</Text>
                <Text fw={500}>{testMutation.data.latencyMs}ms</Text>
              </Group>
            )}
            {testMutation.data.serverVersion && (
              <Group>
                <Text size="sm" c="dimmed">Server Version:</Text>
                <Text fw={500}>{testMutation.data.serverVersion}</Text>
              </Group>
            )}
            <Group>
              <Text size="sm" c="dimmed">JetStream:</Text>
              {testMutation.data.jetStreamAvailable ? 'Available' : <Badge color="gray">Not Available</Badge>}
            </Group>
          </SimpleGrid>
        </Card>
      )}
    </Stack>
  );
}
