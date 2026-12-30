import { isAxiosError } from 'axios';
import { formatDate, formatTime } from '../../../shared/formatting';
import { LoadError } from '../../../shared/LoadError';
import { ResourceTable } from '../../../shared/ResourceTable';
import { LoadingRows } from '../../../shared/LoadingRows';
import { ActionRow } from '../../../shared/ActionRow';
import { useDebouncedCallback } from '@mantine/hooks';
import { useCompactTable } from '../../../shared/useCompactTable';
import { useState } from 'react';
import { modals } from '@mantine/modals';
import {
  Table,
  TextInput,
  Group,
  Button,
  ActionIcon,
  Badge,
  Text,
  Pagination,
  Stack,
  Menu,
} from '@mantine/core';
import { IconSearch, IconPlus, IconDotsVertical, IconTrash, IconEdit, IconPlugConnected, IconPlayerPlay, IconPlayerPause } from '@tabler/icons-react';
import { useEnvironments, useDeleteEnvironment, useTestConnection, useEnableDisableEnvironment } from '../hooks/useEnvironments';
import { ConnectionStatusBadge } from './ConnectionStatusBadge';
import { EmptyState } from '../../../shared/EmptyState';
import type { EnvironmentListItem } from '../types';

interface EnvironmentListProps {
  onEdit: (env: EnvironmentListItem) => void;
  onCreate: () => void;
  onSelect: (env: EnvironmentListItem) => void;
}

export function EnvironmentList({ onEdit, onCreate, onSelect }: Readonly<EnvironmentListProps>) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const commitSearch = useDebouncedCallback((value: string) => {
    setSearch(value);
    setPage(1);
  }, 300);
  const filtering = draft !== search;
  const pageSize = 25;
  const [tableRef, compact] = useCompactTable(58);

  const { data, isLoading, error, refetch, dataUpdatedAt } = useEnvironments({ page, pageSize, search: search || undefined });
  const deleteMutation = useDeleteEnvironment();
  const testMutation = useTestConnection();
  const enableDisableMutation = useEnableDisableEnvironment();

  const environments = filtering ? [] : data?.data.items ?? [];
  const totalPages = data?.data.totalPages ?? 1;

  if (error && ((!data && !draft) || (isAxiosError(error) && [401, 403, 404].includes(error.response?.status ?? 0)))) {
    return <LoadError resource="environments" error={error} retry={refetch} />;
  }

  if (!error && !isLoading && !filtering && environments.length === 0 && !search) {
    return (
      <EmptyState
        message="No environments registered yet"
        action={<Button leftSection={<IconPlus size={16} />} onClick={onCreate}>Register Environment</Button>}
      />
    );
  }

  return (
    <Stack ref={tableRef} className="environment-list">
      {!filtering && error && <LoadError resource="environments" error={error} retry={refetch} dataUpdatedAt={dataUpdatedAt} />}
      <Group justify="space-between">
        <TextInput
          aria-label="Search environments"
          placeholder="Search environments..."
          leftSection={<IconSearch size={16} />}
          value={draft}
          onChange={(e) => {
            setDraft(e.currentTarget.value);
            commitSearch(e.currentTarget.value);
          }}
          style={{ flex: '1 1 220px', maxWidth: 400 }}
        />
        <Button leftSection={<IconPlus size={16} />} onClick={onCreate}>
          Register Environment
        </Button>
      </Group>

      <ResourceTable minWidth={compact ? 0 : 850}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{compact ? 'Environment' : 'Name'}</Table.Th>
            {!compact && (
              <>
                <Table.Th>Description</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th>Type</Table.Th>
                <Table.Th w={210}>Last Contact</Table.Th>
              </>
            )}
            <Table.Th w={compact ? 56 : 92} aria-label="Actions">{!compact && 'Actions'}</Table.Th>
            <Table.Th w={compact ? 56 : 40} aria-label="Details" />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {(isLoading || filtering) && <LoadingRows columns={compact ? 3 : 7} message="Loading environments..." />}
          {environments.map((env) => (
            <ActionRow key={env.id} label={`Open ${env.name}`} onActivate={() => onSelect(env)}>
              <EnvironmentCells env={env} compact={compact} />
              <Table.Td>
                <Menu position="bottom-end" withArrow>
                  <Menu.Target>
                    <ActionIcon size={compact ? 44 : 'md'} variant="subtle" aria-label={`Actions for ${env.name}`}>
                      <IconDotsVertical size={16} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item mih={44}
                      leftSection={<IconPlugConnected size={14} />}
                      onClick={() => testMutation.mutate(env)}
                    >
                      Test Connection
                    </Menu.Item>
                    <Menu.Item mih={44}
                      leftSection={<IconEdit size={14} />}
                      onClick={() => onEdit(env)}
                    >
                      Edit
                    </Menu.Item>
                    <Menu.Item mih={44}
                      leftSection={env.isEnabled ? <IconPlayerPause size={14} /> : <IconPlayerPlay size={14} />}
                      onClick={() => enableDisableMutation.mutate({ id: env.id, name: env.name, enable: !env.isEnabled })}
                    >
                      {env.isEnabled ? 'Disable' : 'Enable'}
                    </Menu.Item>
                    <Menu.Divider />
                    <Menu.Item mih={44}
                      c="var(--mantine-color-red-light-color)"
                      leftSection={<IconTrash size={14} />}
                      disabled={deleteMutation.isPending}
                      onClick={() => modals.openConfirmModal({
                        title: 'Delete environment',
                        children: <Text size="sm">Remove environment &quot;{env.name}&quot; ({env.id}) from NATS Manager? This also deletes role assignments for this environment.</Text>,
                        labels: { confirm: 'Delete', cancel: 'Cancel' },
                        confirmProps: { color: 'red' },
                        onConfirm: () => deleteMutation.mutate(env),
                      })}
                    >
                      Delete
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              </Table.Td>
            </ActionRow>
          ))}
        </Table.Tbody>
      </ResourceTable>

      {!filtering && !isLoading && !error && !environments.length && (
        <Text role="status">No environments match this search.</Text>
      )}
      {!filtering && totalPages > 1 && (
        <Group justify="center">
          <Pagination value={page} onChange={setPage} total={totalPages} />
        </Group>
      )}
    </Stack>
  );
}

function EnvironmentCells({ env, compact }: { readonly env: EnvironmentListItem; readonly compact: boolean }) {
  const description = <Text size="sm" c="dimmed" lineClamp={compact ? 2 : 1}>{env.description}</Text>;
  const status = <ConnectionStatusBadge status={env.connectionStatus} />;
  const flags = (
    <>
      {env.isProduction && <Badge color="red" variant="light">PROD</Badge>}
      {!env.isEnabled && <Badge color="gray" variant="light">Disabled</Badge>}
    </>
  );
  const contact = (
    <Text size="sm" c="dimmed">
      {compact && 'Last contact: '}
      {env.lastSuccessfulContact ? (
        <time dateTime={env.lastSuccessfulContact}>
          {formatDate(env.lastSuccessfulContact)}{' '}
          <span style={{ whiteSpace: compact ? 'normal' : 'nowrap' }}>{formatTime(env.lastSuccessfulContact)}</span>
        </time>
      ) : 'Never'}
    </Text>
  );

  if (compact) {
    return (
      <Table.Td style={{ textDecoration: 'none' }}>
        <Stack gap={4}>
          <Text component="span" td="underline">{env.name}</Text>
          <Group gap={4}>{status}{flags}</Group>
          {description}
          {contact}
        </Stack>
      </Table.Td>
    );
  }

  return (
    <>
      <Table.Td><Text fw={500}>{env.name}</Text></Table.Td>
      <Table.Td>{description}</Table.Td>
      <Table.Td>{status}</Table.Td>
      <Table.Td><Group gap="xs">{flags}</Group></Table.Td>
      <Table.Td>{contact}</Table.Td>
    </>
  );
}
