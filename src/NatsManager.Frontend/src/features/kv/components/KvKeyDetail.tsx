import { ResourceTable } from '../../../shared/ResourceTable';
import { LoadingRows } from '../../../shared/LoadingRows';
import { Stack, Title, Group, Text, Card, Badge, Table, Button, Code } from '@mantine/core';
import { ConfirmActionDialog } from '../../../shared/ConfirmActionDialog';
import { LoadError } from '../../../shared/LoadError';
import { isAxiosError } from 'axios';
import { IconPencil, IconTrash } from '@tabler/icons-react';
import { useMediaQuery } from '@mantine/hooks';
import { KvRevisionSummary } from './KvRevisionSummary';
import { useMemo, useState } from 'react';
import { useKvKey, useKvKeyHistory, useDeleteKvKey } from '../hooks/useKv';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { LoadingState } from '../../../shared/LoadingState';
import { KvKeyEditor } from './KvKeyEditor';
import { OpenRelationshipMapButton } from '../../relationships/components/OpenRelationshipMapButton';
import { formatDateTime } from '../../../shared/formatting';

interface KvKeyDetailProps {
  bucketName: string;
  keyName: string;
}

const strictUtf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function tryDecodeBase64(value: string | null) {
  let raw: string;
  try {
    raw = atob(value ?? '');
  } catch {
    return null;
  }

  const length = raw.length;
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    const code = raw.codePointAt(i)!;
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) return null;
    bytes[i] = code;
  }
  try {
    return { text: strictUtf8Decoder.decode(bytes), latin1: false };
  } catch {
    // Older editors stored printable Latin-1 directly with btoa. Keep the Base64 preview until opt-in.
    return /[\x7f-\x9f]/.test(raw) ? null : { text: raw, latin1: true };
  }
}

export function KvKeyDetail({ bucketName, keyName }: Readonly<KvKeyDetailProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const [editing, setEditing] = useState<{ text: string; latin1: boolean; revision: number } | null>(null);

  const [deleting, setDeleting] = useState(false);
  const { data: entry, isLoading, error, refetch, dataUpdatedAt, isFetching } = useKvKey(selectedEnvironmentId, bucketName, keyName);
  const historyQuery = useKvKeyHistory(selectedEnvironmentId, bucketName, keyName);
  const deleteKey = useDeleteKvKey(selectedEnvironmentId, bucketName);
  const decodedValue = useMemo(
    () => (entry ? tryDecodeBase64(entry.value) : null),
    [entry],
  );

  if (!selectedEnvironmentId) return <Text>Select an environment to view this key.</Text>;
  if (isLoading) {
    return <LoadingState view="key" message="Loading key details..." />;
  }

  if (!entry) {
    if (isAxiosError(error) && error.response?.status === 404) return <Text role="alert">Key not found</Text>;
    return <LoadError resource="key" error={error} retry={refetch} backTo={`/kv/buckets/${bucketName}`} />;
  }

  const textLabel = decodedValue?.latin1 ? 'Value (Base64)' : 'Value';

  return (
    <Stack>
      {error && <LoadError resource="key" error={error} retry={refetch} dataUpdatedAt={dataUpdatedAt} />}
      <ConfirmActionDialog
        opened={deleting}
        title="Delete Key"
        environmentId={selectedEnvironmentId}
        resourceName={keyName}
        message={`Delete key “${keyName}” from bucket “${bucketName}”? Readers will lose access to its current value (revision ${entry.revision}).`}
        onClose={() => setDeleting(false)}
        onConfirm={() => deleteKey.mutateAsync(keyName)}
      />
      <Group justify="space-between">
        <Title order={1} size="h3">{keyName}</Title>
        <Group>
          <OpenRelationshipMapButton
            environmentId={selectedEnvironmentId}
            resourceId={`${bucketName}/${keyName}`}
            resourceType="KvKey"
          />
          <Button
            leftSection={<IconPencil size={16} />}
            variant="light"
            disabled={decodedValue === null}
            onClick={() => setEditing(decodedValue && { ...decodedValue, revision: entry.revision })}
          >
            {decodedValue?.latin1 ? 'Edit as Latin-1' : 'Edit'}
          </Button>
          <Button leftSection={<IconTrash size={16} />} color="red" variant="light" onClick={() => setDeleting(true)}>Delete</Button>
        </Group>
      </Group>

      <KvKeyEditor
        opened={editing !== null}
        onClose={() => setEditing(null)}
        bucketName={bucketName}
        editKey={keyName}
        editValue={editing?.text}
        editRevision={editing?.revision}
        latin1={editing?.latin1}
        onCompare={() => void refetch()}
        comparing={isFetching}
        comparisonFailed={!!error}
        latest={decodedValue && entry.operation === 'Put' ? { ...decodedValue, revision: entry.revision } : undefined}
      />

      <Card withBorder p="md">
        <Stack gap="xs">
          <Group><Text size="sm" c="dimmed" w={120}>Revision:</Text><span>{entry.revision}</span></Group>
          <Group><Text size="sm" c="dimmed" w={120}>Operation:</Text>{entry.operation === 'Put' ? 'Put' : <Badge variant="light" color={entry.operation === 'Del' ? 'red' : 'gray'}>{entry.operation}</Badge>}</Group>
          <Group><Text size="sm" c="dimmed" w={120}>Size:</Text><Text size="sm">{entry.size} bytes</Text></Group>
          <Group><Text size="sm" c="dimmed" w={120}>Updated:</Text><Text size="sm">{formatDateTime(entry.createdAt)}</Text></Group>
        </Stack>
      </Card>

      <Stack gap="xs">
        <Text fw={500}>{decodedValue === null ? 'Binary value (Base64, read-only)' : textLabel}</Text>
        <Code block style={{ maxHeight: 300, overflow: 'auto' }}>{!decodedValue || decodedValue.latin1 ? entry.value : decodedValue.text || '(empty)'}</Code>
      </Stack>

      <KvKeyHistory historyQuery={historyQuery} />
    </Stack>
  );
}

function KvKeyHistory({ historyQuery }: Readonly<{ historyQuery: ReturnType<typeof useKvKeyHistory> }>) {
  const revisions = historyQuery.data?.items ?? [];
  const compact = useMediaQuery('(max-width: 62em)');

  return (
    <Stack gap="xs">
      <Group gap="xs">
        <Title order={2} size="h4">History</Title>
        {historyQuery.isError && revisions.length > 0 && <Badge color="yellow">Stale</Badge>}
      </Group>
      {historyQuery.isError && (
        <LoadError resource="key history" error={historyQuery.error} retry={historyQuery.refetch}
          dataUpdatedAt={revisions.length ? historyQuery.dataUpdatedAt : undefined} />
      )}
      {historyQuery.isSuccess && !revisions.length && <Text role="status">No history for this key.</Text>}
      {(historyQuery.isLoading || revisions.length > 0) && <ResourceTable minWidth={compact ? 0 : 520}>
        <Table.Thead>
          <Table.Tr>
            {compact ? <Table.Th>Revision details</Table.Th> : <>
              <Table.Th w={96}>Revision</Table.Th>
              <Table.Th w={112}>Operation</Table.Th>
              <Table.Th w={112}>Size</Table.Th>
              <Table.Th>Timestamp</Table.Th>
            </>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {historyQuery.isLoading && <LoadingRows columns={compact ? 1 : 4} message="Loading key history…" />}
          {revisions.map((history) => (
            <Table.Tr key={history.revision}>
              {compact ? <Table.Td><KvRevisionSummary entry={history} /></Table.Td> : <>
                <Table.Td>{history.revision}</Table.Td>
                <Table.Td>{history.operation === 'Put' ? 'Put' : <Badge variant="light" color={history.operation === 'Del' ? 'red' : 'gray'}>{history.operation}</Badge>}</Table.Td>
                <Table.Td>{history.size} bytes</Table.Td>
                <Table.Td>{formatDateTime(history.createdAt)}</Table.Td>
              </>}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </ResourceTable>}
    </Stack>
  );
}
