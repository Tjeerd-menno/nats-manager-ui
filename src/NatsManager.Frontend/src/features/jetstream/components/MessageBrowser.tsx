import { LoadError } from '../../../shared/LoadError';
import { ResourceTable } from '../../../shared/ResourceTable';
import { LoadingRows } from '../../../shared/LoadingRows';
import { ActionRow } from '../../../shared/ActionRow';
import { Fragment, useState } from 'react';
import { Card, Group, Stack, Text, Title, Table, NumberInput, Button, Code } from '@mantine/core';
import { useElementSize, useMediaQuery } from '@mantine/hooks';
import { isUnavailable } from '../isUnavailable';
import { useStreamMessages } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { EmptyState } from '../../../shared/EmptyState';
import { formatBytes, formatDateTime } from '../../../shared/formatting';

interface MessageBrowserProps {
  streamName: string;
}

export function MessageBrowser({ streamName }: Readonly<MessageBrowserProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const { ref, width } = useElementSize();
  const compact = width < 700;
  const columns = compact ? 2 : 5;
  const touchInput = useMediaQuery('(pointer: coarse)')
    ? { hideControls: true, styles: { input: { minHeight: 44 } } }
    : {};
  const [startSequence, setStartSequence] = useState<number | undefined>(undefined);
  const [count, setCount] = useState(25);
  const [query, setQuery] = useState({ startSequence, count });
  const [expandedSeq, setExpandedSeq] = useState<number | null>(null);

  const { data, isLoading, isFetching, refetch, error, failureReason, dataUpdatedAt } = useStreamMessages(
    selectedEnvironmentId,
    streamName,
    query.startSequence,
    query.count,
  );
  const messages = isUnavailable(error ?? failureReason) ? undefined : data;
  const fetchMessages = () => {
    if (startSequence === query.startSequence && count === query.count) {
      void refetch();
    } else {
      setExpandedSeq(null);
      setQuery({ startSequence, count });
    }
  };

  const toggleExpand = (seq: number) => {
    setExpandedSeq(expandedSeq === seq ? null : seq);
  };

  return (
    <Card withBorder>
      <Stack ref={ref}>
        <Title order={2} size="h4">Message Browser</Title>
        <Group component="form" align="end" gap="xs" onSubmit={(event) => {
          event.preventDefault();
          fetchMessages();
        }}>
          <NumberInput
            {...touchInput}
            label="Start Sequence"
            inputMode="numeric"
            placeholder="From beginning"
            value={startSequence ?? ''}
            onChange={(val) => setStartSequence(val === '' ? undefined : Number(val))}
            allowDecimal={false}
            min={0}
            w={{ base: '100%', xs: 180 }}
          />
          <NumberInput
            {...touchInput}
            label="Count"
            inputMode="numeric"
            value={count}
            onChange={(val) => setCount(Number(val) || 25)}
            allowDecimal={false}
            min={1}
            max={100}
            w={{ base: '50%', xs: 120 }}
          />
          <Button type="submit" loading={isFetching}>
            Fetch
          </Button>
        </Group>

        {error && <LoadError resource="messages" error={error} retry={refetch} dataUpdatedAt={messages ? dataUpdatedAt : undefined} />}
        {!error && !isLoading && (!messages || messages.length === 0) && (
          <EmptyState message="No messages found" />
        )}

        {(isLoading || !!messages?.length) && (
          <ResourceTable minWidth={0}>
            <Table.Thead>
              <Table.Tr>
                {compact ? <Table.Th>Message</Table.Th> : <>
                  <Table.Th w={104}>Sequence</Table.Th>
                  <Table.Th>Subject</Table.Th>
                  <Table.Th>Timestamp</Table.Th>
                  <Table.Th>Size</Table.Th>
                </>}
                <Table.Th w={40} aria-label="Details" />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {isLoading && <LoadingRows columns={columns} message="Fetching messages..." />}
              {messages?.map((msg) => {
                const isExpanded = expandedSeq === msg.sequence;
                return (
                  <Fragment key={msg.sequence}>
                    <ActionRow label={`Toggle message ${msg.sequence}`} expanded={isExpanded} onActivate={() => toggleExpand(msg.sequence)}>
                      {compact ? (
                        <Table.Td>
                          <Text className="resource-name" fw={500}>{msg.subject}</Text>
                          <Text size="sm">Sequence {msg.sequence} · {formatBytes(msg.size)}</Text>
                          <Text size="sm" c="dimmed">{formatDateTime(msg.timestamp)}</Text>
                        </Table.Td>
                      ) : <>
                        <Table.Td><Text fw={500}>{msg.sequence}</Text></Table.Td>
                        <Table.Td>{msg.subject}</Table.Td>
                        <Table.Td>{formatDateTime(msg.timestamp)}</Table.Td>
                        <Table.Td>{formatBytes(msg.size)}</Table.Td>
                      </>}
                    </ActionRow>
                    {isExpanded && (
                      <Table.Tr key={`${msg.sequence}-detail`}>
                        <Table.Td colSpan={columns}>
                          <Stack gap="xs" p="sm">
                            {Object.keys(msg.headers).length > 0 && (
                              <div>
                                <Text size="sm" fw={500} mb={4}>Headers</Text>
                                {Object.entries(msg.headers).map(([key, value]) => (
                                  <Group key={key} gap="xs">
                                    <Text size="xs" c="dimmed">{key}:</Text>
                                    <Text size="xs">{value}</Text>
                                  </Group>
                                ))}
                              </div>
                            )}
                            <div>
                              <Text size="sm" fw={500} mb={4}>Payload</Text>
                              <Code block style={{ maxHeight: 300, overflow: 'auto' }}>
                                {msg.data ?? '(empty)'}
                              </Code>
                            </div>
                          </Stack>
                        </Table.Td>
                      </Table.Tr>
                    )}
                  </Fragment>
                );
              })}
            </Table.Tbody>
          </ResourceTable>
        )}
      </Stack>
    </Card>
  );
}
