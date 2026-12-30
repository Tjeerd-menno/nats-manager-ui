import { LoadingRows } from '../../../shared/LoadingRows';
import { Stack, Title, Group, Text, Card, Badge, Table, Button, Code } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconPencil, IconTrash } from '@tabler/icons-react';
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

  const { data: entry, isLoading } = useKvKey(selectedEnvironmentId, bucketName, keyName);
  const { data: historyData, isLoading: historyLoading } = useKvKeyHistory(selectedEnvironmentId, bucketName, keyName);
  const deleteKey = useDeleteKvKey(selectedEnvironmentId, bucketName);
  const decodedValue = useMemo(
    () => (entry ? tryDecodeBase64(entry.value) : null),
    [entry],
  );

  if (isLoading) {
    return <LoadingState view="key" message="Loading key details..." />;
  }

  if (!entry) {
    return <Text>Key not found</Text>;
  }

  const handleDelete = () => {
    modals.openConfirmModal({
      title: 'Delete Key',
      children: <Text size="sm">Delete key &quot;{keyName}&quot;? This action cannot be undone.</Text>,
      labels: { confirm: 'Delete', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: () => deleteKey.mutate(keyName),
    });
  };

  const textLabel = decodedValue?.latin1 ? 'Value (Base64)' : 'Value';

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={3}>{keyName}</Title>
        <Group>
          {selectedEnvironmentId && (
            <OpenRelationshipMapButton
              environmentId={selectedEnvironmentId}
              resourceId={`${bucketName}/${keyName}`}
              resourceType="KvKey"
            />
          )}
          <Button
            leftSection={<IconPencil size={16} />}
            variant="light"
            disabled={decodedValue === null}
            onClick={() => setEditing(decodedValue && { ...decodedValue, revision: entry.revision })}
          >
            {decodedValue?.latin1 ? 'Edit as Latin-1' : 'Edit'}
          </Button>
          <Button leftSection={<IconTrash size={16} />} color="red" variant="light" onClick={handleDelete}>Delete</Button>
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

      <Stack gap="xs">
        <Text fw={500}>History</Text>
        <Table striped>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Revision</Table.Th>
              <Table.Th>Operation</Table.Th>
              <Table.Th>Size</Table.Th>
              <Table.Th>Timestamp</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {historyLoading && <LoadingRows columns={4} />}
            {(historyData?.items ?? []).map((history) => (
              <Table.Tr key={history.revision}>
                <Table.Td>{history.revision}</Table.Td>
                <Table.Td>{history.operation === 'Put' ? 'Put' : <Badge variant="light" color={history.operation === 'Del' ? 'red' : 'gray'}>{history.operation}</Badge>}</Table.Td>
                <Table.Td>{history.size} bytes</Table.Td>
                <Table.Td>{formatDateTime(history.createdAt)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Stack>
    </Stack>
  );
}
