import { ResourceTable } from '../../../shared/ResourceTable';
import { LoadingRows } from '../../../shared/LoadingRows';
import { ActionRow } from '../../../shared/ActionRow';
import { useState } from 'react';
import { Table, TextInput, Group, Text, Stack, Button, ActionIcon } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconSearch, IconPlus, IconTrash } from '@tabler/icons-react';
import { useKvBuckets, useDeleteKvBucket } from '../hooks/useKv';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { EmptyState } from '../../../shared/EmptyState';
import { KvBucketForm } from './KvBucketForm';
import { formatBytes } from '../../../shared/formatting';

interface KvBucketListProps {
  onSelect: (bucketName: string) => void;
}

export function KvBucketList({ onSelect }: Readonly<KvBucketListProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const [search, setSearch] = useState('');
  const [formOpened, setFormOpened] = useState(false);

  const { data, isLoading } = useKvBuckets(selectedEnvironmentId);
  const deleteBucket = useDeleteKvBucket(selectedEnvironmentId);

  if (!selectedEnvironmentId) {
    return <EmptyState message="Select an environment to view KV buckets" />;
  }

  const filtered = (data?.items ?? []).filter(
    (bucket) => !search || bucket.bucketName.toLowerCase().includes(search.toLowerCase()),
  );

  if (!isLoading && filtered.length === 0 && !search) {
    return (
      <Stack>
        <Group>
          <Button leftSection={<IconPlus size={16} />} onClick={() => setFormOpened(true)}>
            Create Bucket
          </Button>
        </Group>
        <KvBucketForm opened={formOpened} onClose={() => setFormOpened(false)} />
        <EmptyState message="No KV buckets found in this environment" />
      </Stack>
    );
  }

  const handleDelete = (bucketName: string) => {
    modals.openConfirmModal({
      title: 'Delete Bucket',
      children: <Text size="sm">Delete bucket &quot;{bucketName}&quot;? This action cannot be undone.</Text>,
      labels: { confirm: 'Delete', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: () => deleteBucket.mutate(bucketName),
    });
  };

  return (
    <Stack>
      <Group>
        <TextInput
          placeholder="Search buckets..."
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          style={{ flex: 1, maxWidth: 400 }}
        />
        <Button leftSection={<IconPlus size={16} />} onClick={() => setFormOpened(true)}>
          Create Bucket
        </Button>
      </Group>

      <KvBucketForm opened={formOpened} onClose={() => setFormOpened(false)} />

      <ResourceTable minWidth={680}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Keys</Table.Th>
            <Table.Th>Size</Table.Th>
            <Table.Th>History</Table.Th>
            <Table.Th>TTL</Table.Th>
            <Table.Th w={92}>Actions</Table.Th>
            <Table.Th w={40} aria-label="Details" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={7} message="Loading buckets..." />}
          {filtered.map((bucket) => (
            <ActionRow key={bucket.bucketName} label={`Open ${bucket.bucketName}`} onActivate={() => onSelect(bucket.bucketName)}>
              <Table.Td>
                <Text fw={500}>{bucket.bucketName}</Text>
              </Table.Td>
              <Table.Td>{bucket.keyCount}</Table.Td>
              <Table.Td>{formatBytes(bucket.byteCount)}</Table.Td>
              <Table.Td>{bucket.history}</Table.Td>
              <Table.Td>
                {bucket.ttl ? `${bucket.ttl}s` : <Text c="dimmed" size="sm">None</Text>}
              </Table.Td>
              <Table.Td>
                <ActionIcon
                  aria-label={`Delete ${bucket.bucketName}`}
                  variant="subtle"
                  color="red"
                  onClick={(e) => { e.stopPropagation(); handleDelete(bucket.bucketName); }}
                >
                  <IconTrash size={16} />
                </ActionIcon>
              </Table.Td>
            </ActionRow>
          ))}
        </Table.Tbody>
      </ResourceTable>
    </Stack>
  );
}
