import { useState } from 'react';
import {
  Title,
  Text,
  Card,
  Stack,
  Group,
  Button,
  Modal,
  SimpleGrid,
  Code,
} from '@mantine/core';
import { LoadingState } from '../../shared/LoadingState';
import { useCoreNatsStatus } from './hooks/useCoreNats';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { OpenRelationshipMapButton } from '../relationships/components/OpenRelationshipMapButton';
import { SubjectBrowser } from './components/SubjectBrowser';
import { PublishMessageForm } from './components/PublishMessageForm';
import { LiveMessageViewer } from './components/LiveMessageViewer';

export default function CoreNatsPage() {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const { data: serverInfo, isLoading } = useCoreNatsStatus(selectedEnvironmentId);
  const [publishOpen, setPublishOpen] = useState(false);

  if (!selectedEnvironmentId) {
    return (
      <div>
        <Title order={2}>Core NATS</Title>
        <Text c="dimmed" mt="sm">
          Select an environment to view NATS server info.
        </Text>
      </div>
    );
  }

  if (isLoading) return <LoadingState view="core" />;

  if (!serverInfo) {
    return (
      <div>
        <Title order={2}>Core NATS</Title>
        <Text c="red" mt="sm">
          Unable to retrieve server information.
        </Text>
      </div>
    );
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Core NATS</Title>
        <Group>
          <OpenRelationshipMapButton
            environmentId={selectedEnvironmentId}
            resourceId={serverInfo.serverId}
            resourceType="Server"
          />
          <Button onClick={() => setPublishOpen(true)}>Publish Message</Button>
        </Group>
      </Group>

      <Card withBorder mih={118} style={{ overflowWrap: 'anywhere' }}>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 5 }}>
          <div>
            <Text size="sm" c="dimmed">Server</Text>
            <Text fw={700}>{serverInfo.serverName || serverInfo.serverId}</Text>
            <Group gap="xs" mt="xs">
              <Text size="sm">v{serverInfo.version}</Text>
              <Code>{serverInfo.host}:{serverInfo.port}</Code>
            </Group>
          </div>

          <div>
            <Text size="sm" c="dimmed">Connections</Text>
            <Text size="xl" fw={700}>{serverInfo.connections}</Text>
          </div>

          <div>
            <Text size="sm" c="dimmed">JetStream</Text>
            <Text fw={500}>
              {serverInfo.jetStreamEnabled ? 'Enabled' : 'Disabled'}
            </Text>
          </div>

          <div>
            <Text size="sm" c="dimmed">Messages In</Text>
            <Text size="xl" fw={700}>{serverInfo.inMsgs.toLocaleString()}</Text>
            <Text size="sm" c="dimmed" mt="xs">{(serverInfo.inBytes / 1024 / 1024).toFixed(1)} MB</Text>
          </div>

          <div>
            <Text size="sm" c="dimmed">Messages Out</Text>
            <Text size="xl" fw={700}>{serverInfo.outMsgs.toLocaleString()}</Text>
            <Text size="sm" c="dimmed" mt="xs">{(serverInfo.outBytes / 1024 / 1024).toFixed(1)} MB</Text>
          </div>
        </SimpleGrid>
      </Card>

      <Card shadow="sm" padding="lg" radius="md" withBorder>
        <Title order={4} mb="sm">Active Subjects</Title>
        <div style={{ minHeight: 302 }}>
          <SubjectBrowser environmentId={selectedEnvironmentId} />
        </div>
      </Card>

      <Card shadow="sm" padding="lg" radius="md" withBorder>
        <Title order={4} mb="sm">Live Message Viewer</Title>
        <LiveMessageViewer key={selectedEnvironmentId} environmentId={selectedEnvironmentId} />
      </Card>

      <Modal opened={publishOpen} onClose={() => setPublishOpen(false)} title="Publish Message" size="lg">
        <PublishMessageForm maxPayload={serverInfo.maxPayload} environmentId={selectedEnvironmentId} />
      </Modal>
    </Stack>
  );
}
