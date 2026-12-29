import { ResourceTable } from '../../../shared/ResourceTable';
import { LoadingRows } from '../../../shared/LoadingRows';
import { ActionRow } from '../../../shared/ActionRow';
import { useState } from 'react';
import { Table, TextInput, Group, Text, Pagination, Stack, Button } from '@mantine/core';
import { IconSearch, IconPlus } from '@tabler/icons-react';
import { useStreams } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { EmptyState } from '../../../shared/EmptyState';
import { StreamForm } from './StreamForm';
import { formatBytes } from '../../../shared/formatting';

interface StreamListProps {
  onSelect: (streamName: string) => void;
}

export function StreamList({ onSelect }: Readonly<StreamListProps>) {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [formOpened, setFormOpened] = useState(false);

  const { data, isLoading } = useStreams(selectedEnvironmentId, { page, pageSize: 25, search: search || undefined });

  if (!selectedEnvironmentId) {
    return <EmptyState message="Select an environment to view streams" />;
  }

  const streams = data?.items ?? [];
  const totalPages = data?.totalPages ?? 1;

  if (!isLoading && streams.length === 0 && !search) {
    return (
      <Stack>
        <Group justify="flex-end">
          <Button leftSection={<IconPlus size={16} />} onClick={() => setFormOpened(true)}>
            Create Stream
          </Button>
        </Group>
        <StreamForm opened={formOpened} onClose={() => setFormOpened(false)} />
        <EmptyState message="No streams found in this environment" />
      </Stack>
    );
  }

  return (
    <Stack>
      <Group>
        <TextInput
          placeholder="Search streams..."
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(e) => { setSearch(e.currentTarget.value); setPage(1); }}
          style={{ flex: 1, maxWidth: 400 }}
        />
        <Button leftSection={<IconPlus size={16} />} onClick={() => setFormOpened(true)}>
          Create Stream
        </Button>
      </Group>

      <StreamForm opened={formOpened} onClose={() => setFormOpened(false)} />

      <ResourceTable minWidth={720}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Subjects</Table.Th>
            <Table.Th>Retention</Table.Th>
            <Table.Th>Messages</Table.Th>
            <Table.Th>Size</Table.Th>
            <Table.Th>Consumers</Table.Th>
            <Table.Th w={40} aria-label="Details" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={7} message="Loading streams..." />}
          {streams.map((stream) => (
            <ActionRow key={stream.name} label={`Open ${stream.name}`} onActivate={() => onSelect(stream.name)}>
              <Table.Td><Text fw={500}>{stream.name}</Text></Table.Td>
              <Table.Td>
                {stream.subjects.slice(0, 3).join(', ')}
                {stream.subjects.length > 3 && ` +${stream.subjects.length - 3}`}
              </Table.Td>
              <Table.Td>{stream.retentionPolicy}</Table.Td>
              <Table.Td>{stream.messages.toLocaleString()}</Table.Td>
              <Table.Td>{formatBytes(stream.bytes)}</Table.Td>
              <Table.Td>{stream.consumerCount}</Table.Td>
            </ActionRow>
          ))}
        </Table.Tbody>
      </ResourceTable>

      {totalPages > 1 && (
        <Group justify="center">
          <Pagination value={page} onChange={setPage} total={totalPages} />
        </Group>
      )}
    </Stack>
  );
}
