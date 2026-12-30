import { useRef, useState } from 'react';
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
import { formatBytes } from '../../shared/formatting';
import { useEnvironmentLabel } from '../../shared/useEnvironmentLabel';
import { useCanOperate } from '../../shared/useCanOperate';
import { LoadError } from '../../shared/LoadError';
import { LoadingState } from '../../shared/LoadingState';
import { useCoreNatsStatus } from './hooks/useCoreNats';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { OpenRelationshipMapButton } from '../relationships/components/OpenRelationshipMapButton';
import { SubjectBrowser } from './components/SubjectBrowser';
import { PublishMessageForm } from './components/PublishMessageForm';
import { LiveMessageViewer } from './components/LiveMessageViewer';

export default function CoreNatsPage() {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const canOperate = useCanOperate(selectedEnvironmentId);
  const environment = useEnvironmentLabel(selectedEnvironmentId);
  const { data: serverInfo, isLoading, error, refetch, dataUpdatedAt } = useCoreNatsStatus(selectedEnvironmentId);
  const prepareSubject = useRef<(subject: string) => void>(null);
  const [publishOpen, setPublishOpen] = useState(false);

  if (!selectedEnvironmentId) {
    return (
      <div>
        <Title order={1} size="h2">Core NATS</Title>
        <Text c="dimmed" mt="sm">
          Select an environment to view NATS server info.
        </Text>
      </div>
    );
  }

  if (isLoading) return <LoadingState view="core" />;

  const refreshError = error && (
    <LoadError resource="server information" error={error} retry={refetch} dataUpdatedAt={dataUpdatedAt} />
  );
  if (error && !serverInfo) return refreshError;

  if (!serverInfo) {
    return (
      <div>
        <Title order={1} size="h2">Core NATS</Title>
        <Text c="red" mt="sm">
          Unable to retrieve server information.
        </Text>
      </div>
    );
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1} size="h2">Core NATS</Title>
        <Group miw={0} maw="100%">
          <OpenRelationshipMapButton
            environmentId={selectedEnvironmentId}
            resourceId={serverInfo.serverId}
            resourceType="Server"
          />
          {canOperate && (
            <Button
              maw="100%" h="auto" py="xs" px={{ base: 'xs', sm: 'md' }}
              styles={{ label: { whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: 1.2 } }}
              disabled={!!error}
              onClick={() => setPublishOpen(true)}
            >
              Publish Message
            </Button>
          )}
        </Group>
      </Group>

      {!publishOpen && refreshError}
      <Card withBorder mih={118} style={{ overflowWrap: 'anywhere' }}>
        <SimpleGrid className="core-metrics" cols={{ base: 2, lg: 5 }}>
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
            <Text size="sm" c="dimmed" mt="xs">{formatBytes(serverInfo.inBytes)}</Text>
          </div>

          <div>
            <Text size="sm" c="dimmed">Messages Out</Text>
            <Text size="xl" fw={700}>{serverInfo.outMsgs.toLocaleString()}</Text>
            <Text size="sm" c="dimmed" mt="xs">{formatBytes(serverInfo.outBytes)}</Text>
          </div>
        </SimpleGrid>
      </Card>

      <Card padding="lg" withBorder>
        <Title order={2} size="h4" mb="sm">Active Subjects</Title>
        <SubjectBrowser environmentId={selectedEnvironmentId} onUse={subject => prepareSubject.current?.(subject)} />
      </Card>

      <Card padding="lg" withBorder>
        <Title order={2} size="h4" mb="sm">Live Message Viewer</Title>
        <LiveMessageViewer ref={prepareSubject} key={selectedEnvironmentId} environmentId={selectedEnvironmentId} />
      </Card>

      <Modal
        keepMounted={canOperate}
        opened={canOperate && publishOpen}
        onClose={() => setPublishOpen(false)}
        size="lg"
        title={<>
          Publish Message
          <Text component="span" display="block" size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
            Live message · {environment}
          </Text>
        </>}
      >
        {refreshError}
        {canOperate && <PublishMessageForm disabled={!!error} key={selectedEnvironmentId} maxPayload={serverInfo.maxPayload} environmentId={selectedEnvironmentId} />}
      </Modal>
    </Stack>
  );
}
