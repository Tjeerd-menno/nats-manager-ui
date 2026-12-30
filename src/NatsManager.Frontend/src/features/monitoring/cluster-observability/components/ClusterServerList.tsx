import { ResourceTable } from '../../../../shared/ResourceTable';
import { LoadingRows } from '../../../../shared/LoadingRows';
import { ActionRow } from '../../../../shared/ActionRow';
import { useCompactTable } from '../../../../shared/useCompactTable';
import { useState } from 'react';
import { Table, Badge, Text, TextInput, Stack, Box } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import type { ServerStatus } from '../types';
import { useClusterServers } from '../hooks/useClusterServers';
import { useAppNavigate } from '../../../../shared/useAppNavigate';

function statusColor(s: ServerStatus): string {
  switch (s) {
    case 'Healthy': return 'green';
    case 'Warning': return 'yellow';
    case 'Stale': return 'orange';
    case 'Unavailable': return 'red';
    default: return 'gray';
  }
}

function formatMemory(bytes: number | null): string {
  if (bytes === null) return '—';
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function formatRate(rate: number | null): string {
  if (rate === null) return '—';
  return `${rate.toFixed(1)}/s`;
}

function formatDate(iso: string): string {
  try {
    const date = new Date(iso);
    const diffMs = Date.now() - date.getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return `${diffSec}s ago`;
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    return date.toLocaleString();
  } catch {
    return iso;
  }
}

interface ClusterServerListProps {
  envId: string;
}

export function ClusterServerList({ envId }: Readonly<ClusterServerListProps>) {
  const [tableRef, compact] = useCompactTable(68);
  const navigate = useAppNavigate();
  const [search, setSearch] = useState('');
  const { servers, isLoading } = useClusterServers(envId, { search });

  const rows = servers.map(s => (
    <ActionRow
      key={s.serverId}
      label={`View relationships for ${s.serverName ?? s.serverId}`}
      onActivate={() => {
        const params = new URLSearchParams({ resourceType: 'Server', resourceId: s.serverId });
        navigate(`/environments/${envId}/relationships?${params}`);
      }}
    >
      <Table.Td>
        <Text className="resource-name" size="sm" fw={500}>{s.serverName ?? s.serverId}</Text>
        {s.serverName && s.serverName !== s.serverId && (
          <Text size="xs" c="dimmed">{s.serverId}</Text>
        )}
        {compact && <>
          <Text size="sm">{s.status} · Version {s.version ?? '—'}</Text>
          <Text size="sm">Connections {s.connections ?? '—'} · Slow consumers {s.slowConsumers ?? '—'}</Text>
          <Text size="sm">Memory {formatMemory(s.memoryBytes)}</Text>
          <Text size="sm">Messages in {formatRate(s.inMsgsPerSecond)} · Out {formatRate(s.outMsgsPerSecond)}</Text>
          <Text size="sm" c="dimmed">Last observed {formatDate(s.lastObservedAt)}</Text>
        </>}
      </Table.Td>
      {!compact && <>
        <Table.Td>
          {s.status === 'Healthy' ? <span>{s.status}</span> : <Badge color={statusColor(s.status)} variant="light">{s.status}</Badge>}
        </Table.Td>
        <Table.Td>{s.version ?? '—'}</Table.Td>
        <Table.Td>{s.connections ?? '—'}</Table.Td>
        <Table.Td>{s.slowConsumers ?? '—'}</Table.Td>
        <Table.Td>{formatMemory(s.memoryBytes)}</Table.Td>
        <Table.Td>{formatRate(s.inMsgsPerSecond)}</Table.Td>
        <Table.Td>{formatRate(s.outMsgsPerSecond)}</Table.Td>
        <Table.Td>{formatDate(s.lastObservedAt)}</Table.Td>
      </>}
    </ActionRow>
  ));

  return (
    <Stack gap="sm">
      <TextInput
        label="Search servers"
        placeholder="Search by server ID or name…"
        leftSection={<IconSearch size={14} />}
        value={search}
        onChange={e => setSearch(e.currentTarget.value)}
        w="100%" maw={320}
      />
      <Box ref={tableRef} pos="relative">
        {!isLoading && servers.length === 0 ? (
          <Text c="dimmed" ta="center" py="xl">
            {search ? 'No servers match your search.' : 'No servers available.'}
          </Text>
        ) : (
          <ResourceTable minWidth={0} borders>
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={compact ? undefined : 185}>Name / ID</Table.Th>
                {!compact && <>
                  <Table.Th w="9rem">Status</Table.Th>
                  <Table.Th>Version</Table.Th>
                  <Table.Th w="7.5rem">Connections</Table.Th>
                  <Table.Th w="7.5rem">Slow Consumers</Table.Th>
                  <Table.Th>Memory</Table.Th>
                  <Table.Th>In Msgs/s</Table.Th>
                  <Table.Th>Out Msgs/s</Table.Th>
                  <Table.Th>Last Observed</Table.Th>
                </>}
                <Table.Th aria-label="Relationships" w={58} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {isLoading && <LoadingRows columns={compact ? 2 : 10} secondaryColumn={0} />}
              {rows}
            </Table.Tbody>
          </ResourceTable>
        )}
      </Box>
    </Stack>
  );
}
