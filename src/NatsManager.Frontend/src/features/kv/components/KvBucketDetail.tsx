import { LoadError } from '../../../shared/LoadError';
import { LoadingRows } from '../../../shared/LoadingRows';
import { ResourceTable } from '../../../shared/ResourceTable';
import { ActionRow } from '../../../shared/ActionRow';
import { KvRevisionSummary } from './KvRevisionSummary';
import { useDebouncedValue, useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import { Stack, Title, Group, Text, Table, TextInput, Badge, Card, Grid, Button } from '@mantine/core';
import { IconSearch, IconPlus } from '@tabler/icons-react';
import { useKvBucket, useKvKeys } from '../hooks/useKv';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { LoadingState } from '../../../shared/LoadingState';
import { KvKeyEditor } from './KvKeyEditor';
import { OpenRelationshipMapButton } from '../../relationships/components/OpenRelationshipMapButton';
import { formatBytes, formatDateTime } from '../../../shared/formatting';

interface KvBucketDetailProps {
  bucketName: string;
  canOperate: boolean;
  onKeySelect: (key: string) => void;
}

export function KvBucketDetail({ bucketName, canOperate, onKeySelect }: Readonly<KvBucketDetailProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const bucketQuery = useKvBucket(selectedEnvironmentId, bucketName);

  const { data: bucket, error, refetch } = bucketQuery;
  if (!selectedEnvironmentId) return <Text>Select an environment to view this bucket.</Text>;
  if (error && !bucket) return <LoadError resource="KV bucket" error={error} retry={refetch} backTo="/kv/buckets" />;
  if (bucketQuery.isLoading) {
    return <LoadingState view="bucket" message="Loading bucket details..." />;
  }

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1} size="h3">{bucketName}</Title>
        {selectedEnvironmentId && (
          <OpenRelationshipMapButton
            environmentId={selectedEnvironmentId}
            resourceId={bucketName}
            resourceType="KvBucket"
          />
        )}
      </Group>

      {error && <LoadError resource="KV bucket" error={error} retry={refetch} dataUpdatedAt={bucketQuery.dataUpdatedAt} />}
      {bucket && (
        <Grid>
          <Grid.Col span={{ base: 6, xs: 3 }}><Card withBorder p="sm"><Text size="xs" c="dimmed">Keys</Text><Text fw={500}>{bucket.keyCount}</Text></Card></Grid.Col>
          <Grid.Col span={{ base: 6, xs: 3 }}><Card withBorder p="sm"><Text size="xs" c="dimmed">Size</Text><Text fw={500}>{formatBytes(bucket.byteCount)}</Text></Card></Grid.Col>
          <Grid.Col span={{ base: 6, xs: 3 }}><Card withBorder p="sm"><Text size="xs" c="dimmed">History</Text><Text fw={500}>{bucket.history}</Text></Card></Grid.Col>
          <Grid.Col span={{ base: 6, xs: 3 }}><Card withBorder p="sm"><Text size="xs" c="dimmed">TTL</Text><Text fw={500}>{bucket.ttl ? `${bucket.ttl}s` : 'None'}</Text></Card></Grid.Col>
        </Grid>
      )}

      {canOperate ? (
        <KeyList bucketName={bucketName} onKeySelect={onKeySelect} />
      ) : <Text>Viewing and editing keys requires operator access in this environment.</Text>}
    </Stack>
  );
}

function KeyList({ bucketName, onKeySelect }: Readonly<Omit<KvBucketDetailProps, 'canOperate'>>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const compact = useMediaQuery('(max-width: 62em)');
  const [search, setSearch] = useState('');
  const [editorOpened, setEditorOpened] = useState(false);
  const [term] = useDebouncedValue(search, 300);
  const filtering = term !== search;
  const keysQuery = useKvKeys(selectedEnvironmentId, bucketName, term || undefined);
  const keys = filtering ? [] : keysQuery.data?.items ?? [];
  const loading = filtering || keysQuery.isLoading;
  const empty = !loading && !keysQuery.error && !keys.length;

  return (
    <Stack>
      <Group align="end">
        <TextInput
          label="Search keys"
          placeholder="Search keys..."
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          style={{ flex: '1 1 220px', maxWidth: 400 }}
        />
        <Button leftSection={<IconPlus size={16} />} onClick={() => setEditorOpened(true)}>Add Key</Button>
      </Group>

      <KvKeyEditor opened={editorOpened} onClose={() => setEditorOpened(false)} bucketName={bucketName} />

      {empty && (
        <Group>
          <Text role="status">{search ? 'No keys match this search.' : 'No keys in this bucket.'}</Text>
          {search && <Button variant="subtle" onClick={() => setSearch('')}>Show all keys</Button>}
        </Group>
      )}
      {!filtering && keysQuery.error && <LoadError resource="keys" error={keysQuery.error} retry={keysQuery.refetch} dataUpdatedAt={keysQuery.dataUpdatedAt} />}
      {(loading || keys.length > 0) && <ResourceTable minWidth={compact ? 0 : 720}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Key</Table.Th>
            {!compact && <>
              <Table.Th w={112}>Operation</Table.Th>
              <Table.Th>Revision</Table.Th>
              <Table.Th>Size</Table.Th>
              <Table.Th>Updated</Table.Th>
            </>}
            <Table.Th w={40} aria-label="Details" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {loading && <LoadingRows columns={compact ? 2 : 6} message="Loading keys…" />}
          {keys.map((entry) => (
            <ActionRow key={entry.key} label={`Open ${entry.key}`} onActivate={() => onKeySelect(entry.key)}>
              <Table.Td>
                <Text fw={500} className="resource-name">{entry.key}</Text>
                {compact && <KvRevisionSummary entry={entry} />}
              </Table.Td>
              {!compact && <>
                <Table.Td>{entry.operation === 'Put' ? 'Put' : <Badge variant="light" color={entry.operation === 'Del' ? 'red' : 'gray'}>{entry.operation}</Badge>}</Table.Td>
                <Table.Td>{entry.revision}</Table.Td>
                <Table.Td>{formatBytes(entry.size)}</Table.Td>
                <Table.Td><Text size="sm" c="dimmed">{formatDateTime(entry.createdAt)}</Text></Table.Td>
              </>}
            </ActionRow>
          ))}
        </Table.Tbody>
      </ResourceTable>}
    </Stack>
  );
}
