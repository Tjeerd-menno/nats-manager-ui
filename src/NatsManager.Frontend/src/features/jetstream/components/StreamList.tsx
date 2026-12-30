import { useDebouncedCallback, useMediaQuery } from '@mantine/hooks';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useCanOperate } from '../../../shared/useCanOperate';
import { LoadError } from '../../../shared/LoadError';
import { ResourceTable } from '../../../shared/ResourceTable';
import { LoadingRows } from '../../../shared/LoadingRows';
import { ResourceLinkRow } from '../../../shared/ResourceLinkRow';
import { useState } from 'react';
import { Table, TextInput, Group, Text, Pagination, Stack, Button } from '@mantine/core';
import { IconSearch, IconPlus } from '@tabler/icons-react';
import { useStreams } from '../hooks/useJetStream';
import { useEnvironmentContext } from '../../environments/EnvironmentContext';
import { EmptyState } from '../../../shared/EmptyState';
import { StreamForm } from './StreamForm';
import { formatBytes } from '../../../shared/formatting';

export function StreamList() {
  const { selectedEnvironmentId } = useEnvironmentContext();
  const compact = useMediaQuery('(max-width: 62em)');
  const canOperate = useCanOperate(selectedEnvironmentId);
  const [params, setParams] = useSearchParams();
  const search = params.get('search') ?? '';
  const requestedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const setList = (term: string, nextPage = 1) => {
    const next = new URLSearchParams(params);
    if (term) next.set('search', term);
    else next.delete('search');
    if (nextPage > 1) next.set('page', String(nextPage));
    else next.delete('page');
    setParams(next, { replace: true });
  };
  const { key } = useLocation();
  const [draft, setDraft] = useState<{ key: string; value: string }>();
  if (draft && draft.key !== key) setDraft(undefined);
  const term = draft?.value ?? search;
  const commitSearch = useDebouncedCallback((source: string, value: string) => {
    if (source === draft?.key) setList(value);
  }, 300);
  const filtering = term !== search;
  const [formOpened, setFormOpened] = useState(false);

  const { data, isLoading, error, refetch, dataUpdatedAt } = useStreams(selectedEnvironmentId, { page, pageSize: 25, search: search || undefined });

  if (!selectedEnvironmentId) {
    return <EmptyState message="Select an environment to view streams" />;
  }

  const detailParams = new URLSearchParams(params);
  detailParams.set('environmentId', selectedEnvironmentId);
  const streams = filtering ? [] : data?.items ?? [];
  const totalPages = data?.totalPages ?? 1;

  const failure = !filtering && error && <LoadError resource="streams" error={error} retry={refetch} dataUpdatedAt={dataUpdatedAt} />;
  if (failure && streams.length === 0 && !search) return failure;

  if (page === 1 && !filtering && !isLoading && streams.length === 0 && !search) {
    return (
      <Stack>
        {canOperate && <Group justify="flex-end">
          <Button leftSection={<IconPlus size={16} />} onClick={() => setFormOpened(true)}>
            Create Stream
          </Button>
        </Group>}
        <StreamForm key="create" opened={formOpened} onClose={() => setFormOpened(false)} />
        <EmptyState message="No streams found in this environment" />
      </Stack>
    );
  }

  return (
    <Stack>
      <Group align="end">
        <TextInput
          label="Search streams"
          placeholder="Search streams..."
          leftSection={<IconSearch size={16} />}
          value={term}
          onChange={event => {
            setDraft({ key, value: event.currentTarget.value });
            commitSearch(key, event.currentTarget.value);
          }}
          style={{ flex: '1 1 220px', maxWidth: 400 }}
        />
        {canOperate && <Button leftSection={<IconPlus size={16} />} onClick={() => setFormOpened(true)}>
          Create Stream
        </Button>}
      </Group>
      {failure}
      {!filtering && !error && !isLoading && !streams.length && (
        <Group>
          <Text>No streams match this page or search.</Text>
          <Button variant="subtle" onClick={() => setList('')}>Show all streams</Button>
        </Group>
      )}

      <StreamForm key="create" opened={formOpened} onClose={() => setFormOpened(false)} />

      <ResourceTable minWidth={compact ? 0 : 720}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{compact ? 'Stream' : 'Name'}</Table.Th>
            {!compact && <>
              <Table.Th>Subjects</Table.Th>
              <Table.Th>Retention</Table.Th>
              <Table.Th>Messages</Table.Th>
              <Table.Th>Size</Table.Th>
              <Table.Th>Consumers</Table.Th>
            </>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {(filtering || isLoading) && <LoadingRows columns={compact ? 1 : 6} message="Loading streams..." />}
          {streams.map((stream) => {
            const subjects = stream.subjects.slice(0, 3).join(', ') +
              (stream.subjects.length > 3 ? ` +${stream.subjects.length - 3}` : '');
            return (
              <ResourceLinkRow
                key={stream.name}
                name={stream.name}
                to={`/jetstream/streams/${encodeURIComponent(stream.name)}?${detailParams}`}
                summary={compact && <>
                  <Text size="sm" c="dimmed">{subjects}</Text>
                  <Text size="sm">Retention {stream.retentionPolicy} · {formatBytes(stream.bytes)}</Text>
                  <Text size="sm">Messages {stream.messages.toLocaleString()} · Consumers {stream.consumerCount}</Text>
                </>}
              >
                {!compact && <>
                  <Table.Td>{subjects}</Table.Td>
                  <Table.Td>{stream.retentionPolicy}</Table.Td>
                  <Table.Td>{stream.messages.toLocaleString()}</Table.Td>
                  <Table.Td>{formatBytes(stream.bytes)}</Table.Td>
                  <Table.Td>{stream.consumerCount}</Table.Td>
                </>}
              </ResourceLinkRow>
            );
          })}
        </Table.Tbody>
      </ResourceTable>

      {!filtering && totalPages > 1 && (
        <Group justify="center">
          <Pagination value={page} onChange={(next) => setList(search, next)} total={totalPages} />
        </Group>
      )}
    </Stack>
  );
}
