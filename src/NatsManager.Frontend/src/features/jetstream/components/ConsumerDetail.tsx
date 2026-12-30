import { useState } from 'react';
import { DataFreshnessIndicator } from '../../../shared/DataFreshnessIndicator';
import { LoadError } from '../../../shared/LoadError';
import { Card, Group, Stack, Text, Title, SimpleGrid } from '@mantine/core';
import { isUnavailable } from '../isUnavailable';
import { useConsumer } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { ConsumerHealthBadge } from './ConsumerHealthBadge';
import { LoadingState } from '../../../shared/LoadingState';
import { OpenRelationshipMapButton } from '../../relationships/components/OpenRelationshipMapButton';

// The API reports status and counts. Keep these thresholds in sync with JetStreamModelMapper.MapConsumerInfo.
const ackPendingThreshold = 1_000;
const redeliveryThreshold = 100;

function change(before: number, after: number) {
  if (before === after) return `${after.toLocaleString()} (unchanged)`;
  return `${before.toLocaleString()} → ${after.toLocaleString()} (${(after - before).toLocaleString(undefined, { signDisplay: 'always' })})`;
}

interface ConsumerDetailProps {
  streamName: string;
  consumerName: string;
  backToStream: string;
}

export function ConsumerDetail({ streamName, consumerName, backToStream }: Readonly<ConsumerDetailProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const { data: consumer, isLoading, error, failureReason, refetch, dataUpdatedAt, isFetching } = useConsumer(selectedEnvironmentId, streamName, consumerName);

  const [previous, setPrevious] = useState<typeof consumer>();

  if (!selectedEnvironmentId) return <Text>Select an environment to view this consumer.</Text>;
  if (isUnavailable(error ?? failureReason) || (!isLoading && !consumer)) {
    return <LoadError resource="this consumer" error={error ?? failureReason} retry={refetch} backTo={backToStream} backLabel={`Back to ${streamName}`} />;
  }
  if (!consumer) {
    return <LoadingState view="consumer" message="Loading consumer details..." />;
  }

  const ackAlert = !consumer.isHealthy && consumer.numAckPending >= ackPendingThreshold;
  const redeliveryAlert = !consumer.isHealthy && consumer.numRedelivered >= redeliveryThreshold;

  return (
    <Stack>
      {error && <LoadError resource="this consumer" error={error} retry={refetch} dataUpdatedAt={dataUpdatedAt} />}
      <Group>
        <Title order={1} size="h2">{consumer.name}</Title>
        <Group gap="xs">
          <ConsumerHealthBadge isHealthy={consumer.isHealthy} />
          {(ackAlert || redeliveryAlert) && (
            <Stack gap={0}>
              {ackAlert && (
                <Text size="sm" fw={600}>
                  {consumer.numAckPending.toLocaleString()} pending acknowledgments (threshold {ackPendingThreshold.toLocaleString()})
                </Text>
              )}
              {redeliveryAlert && (
                <Text size="sm" fw={600}>
                  {consumer.numRedelivered.toLocaleString()} redeliveries (threshold {redeliveryThreshold.toLocaleString()})
                </Text>
              )}
            </Stack>
          )}
        </Group>
      </Group>

      {ackAlert && <Text size="sm">Refresh to compare Ack Pending with Ack Floor. If the backlog grows while Ack Floor stays fixed, check that the consumer sends acknowledgments.</Text>}
      {redeliveryAlert && <Text size="sm">Refresh to compare Redelivered. If it rises, check for processing errors or late acknowledgments.</Text>}
      <DataFreshnessIndicator
        freshness={error ? 'stale' : consumer.observation.freshness}
        timestamp={consumer.observation.timestamp}
        receivedAt={dataUpdatedAt}
        refresh={async () => {
          const result = await refetch();
          if (result.isSuccess) setPrevious(consumer);
        }}
        refreshing={isFetching}
      />
      <output aria-atomic="true" hidden={!previous || !!error}>
        {previous && !error && (
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Text component="span" size="sm" fw={600}>Changes since refresh</Text>
            <Text component="span" size="sm">Ack Pending {change(previous.numAckPending, consumer.numAckPending)}</Text>
            <Text component="span" size="sm">Ack Floor {change(previous.state.ackFloor, consumer.state.ackFloor)}</Text>
            <Text component="span" size="sm">Redelivered {change(previous.numRedelivered, consumer.numRedelivered)}</Text>
            <Text component="span" size="sm">Pending {change(previous.numPending, consumer.numPending)}</Text>
            <Text component="span" size="sm">Last delivery sequence {change(previous.state.delivered, consumer.state.delivered)}</Text>
          </span>
        )}
      </output>
      {consumer.description && <Text c="dimmed">{consumer.description}</Text>}

      <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}>
        <Card withBorder role="group" aria-label="Acknowledgments">
          <Text size="sm" c="dimmed">Ack Pending</Text>
          <Text fw={700} size="xl">{consumer.numAckPending.toLocaleString()}</Text>
          {ackAlert && <Text size="sm" fw={600}>Threshold reached</Text>}
          <Text size="sm">Delivered and awaiting acknowledgment</Text>
          <Group gap="xs" mt="xs">
            <Text size="sm" c="dimmed">Ack Floor</Text>
            <Text fw={700}>{consumer.state.ackFloor.toLocaleString()}</Text>
          </Group>
        </Card>
        <Card withBorder>
          <Text size="sm" c="dimmed">Redelivered</Text>
          <Text fw={700} size="xl">{consumer.numRedelivered.toLocaleString()}</Text>
          {redeliveryAlert && <Text size="sm" fw={600}>Threshold reached</Text>}
          <Text size="sm">Delivered more than once</Text>
        </Card>
        <Card withBorder>
          <Text size="sm" c="dimmed">Pending</Text>
          <Text fw={700} size="xl">{consumer.numPending.toLocaleString()}</Text>
          <Text size="sm">Awaiting first delivery to this consumer</Text>
          {consumer.numPending > 0 && <Text size="sm">Refresh to see whether Pending falls as Last delivery sequence advances.</Text>}
        </Card>
        <Card withBorder>
          <Text size="sm" c="dimmed">Last delivery sequence</Text>
          <Text fw={700} size="xl">{consumer.state.delivered.toLocaleString()}</Text>
        </Card>
      </SimpleGrid>

      <Card withBorder>
        <Group justify="space-between" mb="sm">
          <Title order={2} size="h4">Configuration</Title>
          <OpenRelationshipMapButton
            environmentId={selectedEnvironmentId}
            resourceId={`${streamName}/${consumerName}`}
            resourceType="Consumer"
          />
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <Group><Text size="sm" c="dimmed">Stream:</Text><Text size="sm">{consumer.streamName}</Text></Group>
          <Group><Text size="sm" c="dimmed">Deliver Policy:</Text><span>{consumer.deliverPolicy}</span></Group>
          <Group><Text size="sm" c="dimmed">Ack Policy:</Text><span>{consumer.ackPolicy}</span></Group>
          {consumer.filterSubject && <Group><Text size="sm" c="dimmed">Filter:</Text><Text size="sm">{consumer.filterSubject}</Text></Group>}
          <Group><Text size="sm" c="dimmed">Created:</Text><Text size="sm">{new Date(consumer.created).toLocaleString()}</Text></Group>
        </SimpleGrid>
      </Card>
    </Stack>
  );
}
