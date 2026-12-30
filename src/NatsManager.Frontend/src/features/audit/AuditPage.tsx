import { useEnvironmentChoices } from '../environments/hooks/useEnvironmentChoices';
import { useEnvironmentContext } from '../environments/EnvironmentContext';
import { LoadError } from '../../shared/LoadError';
import { ResourceTable } from '../../shared/ResourceTable';
import { LoadingRows } from '../../shared/LoadingRows';
import { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { NativeSelect, Title, Table, Badge, Stack, Group, Select, Pagination, Text, Center, Code } from '@mantine/core';
import { useAuditEvents } from './hooks/useAudit';
import { formatDateTime } from '../../shared/formatting';

const TABLE_MIN_WIDTH = 840;
const ACTION_TYPES = ['Create', 'Update', 'Delete', 'TestInvoke', 'Publish', 'Subscribe', 'Login', 'Logout', 'PermissionChange'];
const RESOURCE_TYPES = ['Environment', 'Stream', 'Consumer', 'KvBucket', 'KvKey', 'ObjectBucket', 'ObjectItem', 'Service', 'User', 'Role'];

function auditLabel(value: string) {
  return value.replace(/^Kv/, 'KV ').replace(/([a-z])([A-Z])/g, '$1 $2');
}

function auditOption(value: string) {
  return { value, label: auditLabel(value) };
}

export default function AuditPage() {
  const { selectedEnvironmentId: selectedId } = useEnvironmentContext();
  const [params, setParams] = useSearchParams();
  const actionInput = useRef<HTMLInputElement>(null);
  const resourceInput = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);

  useLayoutEffect(() => {
    const node = content.current!;
    const measure = () => setCompact(node.clientWidth < TABLE_MIN_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const columns = compact ? 1 : 7;
  const [actionType, setActionType] = useState<string | null>(null);
  const [resourceType, setResourceType] = useState<string | null>(null);
  const environmentId = params.get('scope') === 'all' ? undefined : selectedId ?? undefined;
  const [pagination, setPagination] = useState({ environmentId, page: 1 });
  const setPage = (page: number) => setPagination({ environmentId, page });

  // Never query a new scope with the previous scope's page number.
  const scopeChanged = pagination.environmentId !== environmentId;
  if (scopeChanged) setPage(1);
  const page = scopeChanged ? 1 : pagination.page;

  const { data, isLoading, error, refetch, dataUpdatedAt } = useAuditEvents({
    environmentId,
    page,
    pageSize: 50,
    actionType: actionType ?? undefined,
    resourceType: resourceType ?? undefined,
  });

  const environments = useEnvironmentChoices([selectedId, ...(data?.items.map(event => event.environmentId) ?? [])]);
  const names = new Map(environments.map(env => [env.id, env.name]));

  return (
    <Stack ref={content}>
      <Title order={1} size="h2">Audit Log</Title>

      <Group gap="sm" align="end">
        <NativeSelect
          label="Scope"
          rightSectionWidth={26}
          styles={{ input: { paddingInlineStart: 8 } }}
          value={environmentId ?? 'all'}
          onChange={event => {
            const next = new URLSearchParams(params);
            if (event.currentTarget.value === 'all') next.set('scope', 'all');
            else next.delete('scope');
            setParams(next, { replace: true });
          }}
          w={{ base: '100%', sm: 280 }}
        >
          {selectedId && <option value={selectedId}>{names.get(selectedId) ?? selectedId}</option>}
          <option value="all">All environments and global events</option>
        </NativeSelect>
        <Select
          ref={actionInput}
          label="Action type" placeholder="All actions" data={ACTION_TYPES.map(auditOption)}
          value={actionType} onChange={value => { setActionType(value); setPage(1); }}
          clearable
          clearButtonProps={{ 'aria-label': 'Clear action filter', 'aria-hidden': false, tabIndex: 0 }}
          onClear={() => actionInput.current?.focus()}
          w={{ base: '100%', sm: 200 }}
        />
        <Select
          ref={resourceInput}
          label="Resource type" placeholder="All resources" data={RESOURCE_TYPES.map(auditOption)}
          value={resourceType} onChange={value => { setResourceType(value); setPage(1); }}
          clearable
          clearButtonProps={{ 'aria-label': 'Clear resource filter', 'aria-hidden': false, tabIndex: 0 }}
          onClear={() => resourceInput.current?.focus()}
          w={{ base: '100%', sm: 200 }}
        />
      </Group>

      <ResourceTable minWidth={compact ? 0 : TABLE_MIN_WIDTH}>
        <Table.Thead>
          <Table.Tr>
            {compact ? <Table.Th>Audit events</Table.Th> : (
              <>
                <Table.Th>Timestamp</Table.Th>
                <Table.Th>Environment</Table.Th>
                <Table.Th>Actor</Table.Th>
                <Table.Th>Action</Table.Th>
                <Table.Th>Resource</Table.Th>
                <Table.Th>Target</Table.Th>
                <Table.Th>Outcome</Table.Th>
              </>
            )}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {isLoading && <LoadingRows columns={columns} />}
          {error && (
            <Table.Tr>
              <Table.Td colSpan={columns}>
                <LoadError resource="audit events" retry={refetch} error={error} dataUpdatedAt={dataUpdatedAt} />
              </Table.Td>
            </Table.Tr>
          )}
          {data?.items.map(event => {
            const environment = event.environmentId ? names.get(event.environmentId) ?? event.environmentId : 'Global';
            const timestamp = formatDateTime(event.timestamp);
            const outcome = event.outcome === 'Success' ? event.outcome : (
              <Badge size="sm" color={event.outcome === 'Failure' ? 'red' : 'yellow'}>{event.outcome}</Badge>
            );
            return (
              <Table.Tr key={event.id}>
                {compact ? (
                  <Table.Td py="sm">
                    <Group justify="space-between" gap="xs">
                      <Text fw={600}>{auditLabel(event.actionType)}</Text>
                      {outcome}
                    </Group>
                    <Text size="sm">{auditLabel(event.resourceType)} <Code>{event.resourceName}</Code></Text>
                    <Text size="sm">{environment} · {event.actorName}</Text>
                    <Text size="sm" c="dimmed" className="local-timestamp">{timestamp}</Text>
                  </Table.Td>
                ) : (
                  <>
                    <Table.Td><Text size="sm" className="local-timestamp">{timestamp}</Text></Table.Td>
                    <Table.Td>{environment}</Table.Td>
                    <Table.Td>{event.actorName}</Table.Td>
                    <Table.Td>{auditLabel(event.actionType)}</Table.Td>
                    <Table.Td>{auditLabel(event.resourceType)}</Table.Td>
                    <Table.Td><Code>{event.resourceName}</Code></Table.Td>
                    <Table.Td>{outcome}</Table.Td>
                  </>
                )}
              </Table.Tr>
            );
          })}
          {!error && data?.items.length === 0 && <Table.Tr><Table.Td colSpan={columns}><Text c="dimmed" ta="center">No audit events found</Text></Table.Td></Table.Tr>}
        </Table.Tbody>
      </ResourceTable>

      {data && data.totalCount > data.pageSize && (
        <Center>
          <Pagination siblings={compact ? 0 : 1} size={compact ? 'sm' : 'md'} total={Math.ceil(data.totalCount / data.pageSize)} value={page} onChange={setPage} />
        </Center>
      )}
    </Stack>
  );
}
