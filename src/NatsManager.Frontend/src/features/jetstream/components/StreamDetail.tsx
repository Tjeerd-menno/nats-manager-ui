import { useMediaQuery } from '@mantine/hooks';
import { LoadError } from '../../../shared/LoadError';
import { useCanOperate } from '../../../shared/useCanOperate';
import { DataFreshnessIndicator } from '../../../shared/DataFreshnessIndicator';
import { ResourceTable } from '../../../shared/ResourceTable';
import { useCompactTable } from '../../../shared/useCompactTable';
import { useRowActivation } from '../../../shared/useRowActivation';
import type { ConsumerInfo } from '../types';
import { useRef, useState } from 'react';
import { Anchor, Card, Group, Stack, Text, Title, SimpleGrid, Table, Button, Box } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { isUnavailable } from '../isUnavailable';
import { useStream } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { ConsumerHealthBadge } from './ConsumerHealthBadge';
import { StreamActions } from './StreamActions';
import { StreamForm } from './StreamForm';
import { ConsumerForm } from './ConsumerForm';
import { ConsumerActions } from './ConsumerActions';
import { MessageBrowser } from './MessageBrowser';
import { LoadingState } from '../../../shared/LoadingState';
import { OpenRelationshipMapButton } from '../../relationships/components/OpenRelationshipMapButton';
import { formatBytes } from '../../../shared/formatting';

interface StreamDetailProps {
  streamName: string;
  onConsumerSelect: (consumerName: string) => void;
  onDeleted?: () => void;
}

export function StreamDetail({ streamName, onConsumerSelect, onDeleted }: Readonly<StreamDetailProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const [contentRef, compact] = useCompactTable(58);
  const mobile = useMediaQuery('(max-width: 47.99em)', undefined, { getInitialValueInEffect: false });
  const hasAccess = useCanOperate(selectedEnvironmentId);
  const { data, isLoading, error, failureReason, refetch, isFetching, dataUpdatedAt } = useStream(selectedEnvironmentId, streamName);
  const [toolbarRef, narrowToolbar] = useCompactTable(data?.config.denyPurge ? 56 : 42);
  const editTrigger = useRef<HTMLButtonElement>(null);
  const [editFormOpened, setEditFormOpened] = useState(false);
  const [consumerFormOpened, setConsumerFormOpened] = useState(false);

  if (!selectedEnvironmentId) return <Text>Select an environment to view this stream.</Text>;
  if (isUnavailable(error ?? failureReason) || (!isLoading && !data)) {
    return <LoadError resource="stream" error={error ?? failureReason} retry={refetch} backTo="/jetstream/streams" />;
  }
  if (!data) {
    return <LoadingState view="stream" message="Loading stream details..." />;
  }

  const { info, config, consumers, observation } = data;
  const canOperate = hasAccess && !error && !failureReason;
  const unhealthyCount = consumers.filter(consumer => !consumer.isHealthy).length;

  return (
    <Stack ref={contentRef} className="stream-detail">
      <Group ref={toolbarRef} justify="space-between">
        <Group>
          <Title order={1} size="h2">{info.name}</Title>
          <span>{config.retentionPolicy}</span>
          <span>{config.storageType}</span>
        </Group>
        <Group>
          <OpenRelationshipMapButton
            environmentId={selectedEnvironmentId}
            resourceId={streamName}
            resourceType="Stream"
          />
          {canOperate && (
            <StreamActions key={String(config.denyPurge)} streamName={streamName}
              messages={info.messages} consumerCount={info.consumerCount}
              mobile={mobile || narrowToolbar} trigger={editTrigger} onEdit={() => setEditFormOpened(true)}
              denyPurge={config.denyPurge} onDeleted={onDeleted} />
          )}
        </Group>
      </Group>
      {error && <LoadError resource="stream" error={error} retry={refetch} dataUpdatedAt={dataUpdatedAt} />}
      <DataFreshnessIndicator
        freshness={error ? 'stale' : observation.freshness}
        timestamp={observation.timestamp}
        receivedAt={dataUpdatedAt}
        refresh={refetch}
        refreshing={isFetching}
      />

      {!hasAccess && <Text size="sm">Read-only access. Editing, purging and viewing messages require operator access in this environment.</Text>}
      {canOperate && editFormOpened && (
        <StreamForm opened existingConfig={config} onClose={() => {
          setEditFormOpened(false);
          editTrigger.current?.focus();
        }} />
      )}

      {info.description && <Text c="dimmed">{info.description}</Text>}

      <SimpleGrid cols={{ base: 2, md: 4 }} spacing={{ base: 'xs', sm: 'md' }}>
        <Card withBorder>
          <Text size="sm" c="dimmed">Messages</Text>
          <Text fw={700} size="xl">{info.messages.toLocaleString()}</Text>
        </Card>
        <Card withBorder>
          <Text size="sm" c="dimmed">Size</Text>
          <Text fw={700} size="xl">{formatBytes(info.bytes)}</Text>
        </Card>
        <Card withBorder component="a" href="#consumers">
          <Text size="sm" c="var(--mantine-color-indigo-light-color)" td="underline">Consumers</Text>
          <Text fw={700} size="xl">{info.consumerCount}</Text>
          {unhealthyCount > 0 && (
            <Text size="sm" fw={600} c="var(--mantine-color-red-light-color)">{unhealthyCount} unhealthy</Text>
          )}
        </Card>
        <Card withBorder>
          <Text size="sm" c="dimmed">Replicas</Text>
          <Text fw={700} size="xl">{config.replicas}</Text>
        </Card>
      </SimpleGrid>

      <Card withBorder component={mobile ? 'details' : 'div'} p={mobile ? 'xs' : 'md'}>
        {mobile ? (
          <Box component="summary" py="xs" mih={44} style={{ cursor: 'pointer' }}>
            <Title order={2} size="h4" display="inline">Configuration</Title>
          </Box>
        ) : <Title order={2} size="h4">Configuration</Title>}
        <SimpleGrid cols={{ base: 1, sm: 2 }} mt="sm">
          <Group><Text size="sm" c="dimmed">Subjects:</Text><Text size="sm">{config.subjects.join(', ')}</Text></Group>
          <Group><Text size="sm" c="dimmed">Max Messages:</Text><Text size="sm">{config.maxMessages === -1 ? 'Unlimited' : config.maxMessages.toLocaleString()}</Text></Group>
          <Group><Text size="sm" c="dimmed">Max Bytes:</Text><Text size="sm">{config.maxBytes === -1 ? 'Unlimited' : formatBytes(config.maxBytes)}</Text></Group>
          <Group><Text size="sm" c="dimmed">Discard Policy:</Text><Text size="sm">{config.discardPolicy}</Text></Group>
          <Group><Text size="sm" c="dimmed">Deny Delete:</Text><Text size="sm">{config.denyDelete ? 'Yes' : 'No'}</Text></Group>
          <Group><Text size="sm" c="dimmed">Deny Purge:</Text><Text size="sm">{config.denyPurge ? 'Yes' : 'No'}</Text></Group>
        </SimpleGrid>
      </Card>

      <Group>
        <Title order={2} size="h3" id="consumers" tabIndex={-1}>Consumers ({consumers.length})</Title>
        {canOperate && <Button leftSection={<IconPlus size={14} />} size="xs" onClick={() => setConsumerFormOpened(true)}>
          Add Consumer
        </Button>}
      </Group>
      {canOperate && <ConsumerForm opened={consumerFormOpened} onClose={() => setConsumerFormOpened(false)} streamName={streamName} />}
      <ResourceTable minWidth={0}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{compact ? 'Consumer' : 'Name'}</Table.Th>
            {!compact && <>
              <Table.Th w={112}>Health</Table.Th>
              <Table.Th>Pending</Table.Th>
              <Table.Th>Ack Pending</Table.Th>
              <Table.Th>Deliver Policy</Table.Th>
              <Table.Th>Ack Policy</Table.Th>
            </>}
            {canOperate && <Table.Th w={92}>Actions</Table.Th>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {consumers.map((consumer) => (
            <ConsumerRow key={consumer.name} consumer={consumer} streamName={streamName}
              compact={compact} canOperate={canOperate} onConsumerSelect={onConsumerSelect} />
          ))}
        </Table.Tbody>
      </ResourceTable>

      {canOperate && <MessageBrowser streamName={streamName} />}
    </Stack>
  );
}

interface ConsumerRowProps extends Pick<StreamDetailProps, 'streamName' | 'onConsumerSelect'> {
  consumer: ConsumerInfo;
  compact: boolean;
  canOperate: boolean;
}

function ConsumerRow({ consumer, streamName, compact, canOperate, onConsumerSelect }: Readonly<ConsumerRowProps>) {
  const open = () => onConsumerSelect(consumer.name);
  const activation = useRowActivation(open);
  return (
    <Table.Tr style={{ cursor: 'pointer' }} {...activation}>
      <Table.Td>
        <Anchor component="button" type="button" aria-label={`Open ${consumer.name}`} onClick={open}
          size="sm" fw={500} underline="always" mih={compact ? 44 : undefined} ta="left">
          {consumer.name}
        </Anchor>
        {compact && <Stack gap={2} mt={4} align="start">
          <ConsumerHealthBadge isHealthy={consumer.isHealthy} />
          <Text size="sm">{consumer.numPending.toLocaleString()} pending</Text>
          <Text size="sm">{consumer.numAckPending.toLocaleString()} awaiting acknowledgment</Text>
          <Text size="sm" c="dimmed">Delivery {consumer.deliverPolicy} · Ack {consumer.ackPolicy}</Text>
        </Stack>}
      </Table.Td>
      {!compact && <>
        <Table.Td><ConsumerHealthBadge isHealthy={consumer.isHealthy} /></Table.Td>
        <Table.Td>{consumer.numPending.toLocaleString()}</Table.Td>
        <Table.Td>{consumer.numAckPending.toLocaleString()}</Table.Td>
        <Table.Td>{consumer.deliverPolicy}</Table.Td>
        <Table.Td>{consumer.ackPolicy}</Table.Td>
      </>}
      {canOperate && <Table.Td>
        <ConsumerActions streamName={streamName} consumerName={consumer.name} />
      </Table.Td>}
    </Table.Tr>
  );
}
