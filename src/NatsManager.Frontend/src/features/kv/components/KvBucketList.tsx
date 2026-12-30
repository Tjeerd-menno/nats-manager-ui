import { ResourceTable } from '../../../shared/ResourceTable';
import { LoadingRows } from '../../../shared/LoadingRows';
import { ResourceLinkRow } from '../../../shared/ResourceLinkRow';
import { useMediaQuery } from '@mantine/hooks';
import { useState } from 'react';
import { Table, TextInput, Group, Text, Stack, Button, ActionIcon } from '@mantine/core';
import { LoadError } from '../../../shared/LoadError';
import { ConfirmActionDialog } from '../../../shared/ConfirmActionDialog';
import type { KvBucketInfo } from '../types';
import { IconSearch, IconPlus, IconTrash } from '@tabler/icons-react';
import { useKvBuckets, useDeleteKvBucket } from '../hooks/useKv';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { EmptyState } from '../../../shared/EmptyState';
import { KvBucketForm } from './KvBucketForm';
import { formatBytes } from '../../../shared/formatting';

interface KvBucketListProps {
  canOperate: boolean;
}

export function KvBucketList({ canOperate }: Readonly<KvBucketListProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const compact = useMediaQuery('(max-width: 62em)');
  const [search, setSearch] = useState('');
  const [formOpened, setFormOpened] = useState(false);

  const [target, setTarget] = useState<KvBucketInfo | null>(null);
  const { data, isLoading, error, refetch, dataUpdatedAt } = useKvBuckets(selectedEnvironmentId);
  const deleteBucket = useDeleteKvBucket(selectedEnvironmentId);

  if (!selectedEnvironmentId) {
    return <EmptyState message="Select an environment to view KV buckets" />;
  }

  const filtered = (data?.items ?? []).filter(
    (bucket) => !search || bucket.bucketName.toLowerCase().includes(search.toLowerCase()),
  );

  const failure = error && <LoadError resource="KV buckets" error={error} retry={refetch} dataUpdatedAt={dataUpdatedAt} />;
  if (failure && !data?.items.length) return failure;
  const empty = !isLoading && !filtered.length;
  return (
    <Stack>
      {failure}
      {!canOperate && <Text>Read-only access. Creating and deleting buckets requires operator access in this environment.</Text>}
      {canOperate && (
        <ConfirmActionDialog
          opened={!!target}
          title="Delete Bucket"
          environmentId={selectedEnvironmentId}
          resourceName={target?.bucketName ?? ''}
          message={target ? `Permanently delete KV bucket “${target.bucketName}”, including all keys and their revision history? Current key count: ${target.keyCount.toLocaleString()}.` : ''}
          onClose={() => setTarget(null)}
          onConfirm={() => target ? deleteBucket.mutateAsync(target.bucketName) : undefined}
        />
      )}
      <Group align="end">
        <TextInput
          label="Search buckets"
          placeholder="Search buckets..."
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          style={{ flex: '1 1 220px', maxWidth: 400 }}
        />
        {canOperate && <Button leftSection={<IconPlus size={16} />} onClick={() => setFormOpened(true)}>
          Create Bucket
        </Button>}
      </Group>

      {canOperate && <KvBucketForm opened={formOpened} onClose={() => setFormOpened(false)} />}

      {empty && !search && <EmptyState message="No KV buckets found in this environment" />}
      {empty && search && (
        <Group>
          <Text role="status">No buckets match this search.</Text>
          <Button variant="subtle" onClick={() => setSearch('')}>Show all buckets</Button>
        </Group>
      )}
      {!empty && <ResourceTable minWidth={compact ? 0 : 680}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            {!compact && <>
              <Table.Th>Keys</Table.Th>
              <Table.Th>Size</Table.Th>
              <Table.Th>History</Table.Th>
              <Table.Th>TTL</Table.Th>
            </>}
            {canOperate && <Table.Th w={compact ? 76 : 92}>Actions</Table.Th>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={(compact ? 1 : 5) + Number(canOperate)} message="Loading buckets..." />}
          {filtered.map((bucket) => (
            <ResourceLinkRow
              key={bucket.bucketName}
              name={bucket.bucketName}
              to={`/kv/buckets/${encodeURIComponent(bucket.bucketName)}`}
              summary={compact && <>
                <Text size="sm">Keys {bucket.keyCount.toLocaleString()} · {formatBytes(bucket.byteCount)}</Text>
                <Text size="sm">History {bucket.history} · TTL {bucket.ttl ? `${bucket.ttl}s` : 'None'}</Text>
              </>}
            >
              {!compact && <>
                <Table.Td>{bucket.keyCount}</Table.Td>
                <Table.Td>{formatBytes(bucket.byteCount)}</Table.Td>
                <Table.Td>{bucket.history}</Table.Td>
                <Table.Td>
                  {bucket.ttl ? `${bucket.ttl}s` : <Text c="dimmed" size="sm">None</Text>}
                </Table.Td>
              </>}
              {canOperate && <Table.Td>
                <ActionIcon
                  aria-label={`Delete ${bucket.bucketName}`}
                  variant="subtle"
                  color="red"
                  onClick={(e) => { e.stopPropagation(); setTarget(bucket); }}
                >
                  <IconTrash size={16} />
                </ActionIcon>
              </Table.Td>}
            </ResourceLinkRow>
          ))}
        </Table.Tbody>
      </ResourceTable>}
    </Stack>
  );
}
