import { ResourceTable } from '../../../shared/ResourceTable';
import { LoadingRows } from '../../../shared/LoadingRows';
import { useState, useMemo, useRef, useEffect } from 'react';
import { TextInput, Table, Alert, Text, Stack } from '@mantine/core';
import { IconInfoCircle } from '@tabler/icons-react';
import { EmptyState } from '../../../shared/EmptyState';
import { useSubjects } from '../hooks/useCoreNats';

interface SubjectBrowserProps {
  environmentId: string;
}

export function SubjectBrowser({ environmentId }: SubjectBrowserProps) {
  const { data, isLoading, isMonitoringAvailable } = useSubjects(environmentId);
  const [filter, setFilter] = useState('');
  const [debouncedFilter, setDebouncedFilter] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleFilterChange = (value: string) => {
    setFilter(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebouncedFilter(value), 300);
  };

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const filtered = useMemo(
    () =>
      (data ?? []).filter((s) =>
        debouncedFilter ? s.subject.toLowerCase().includes(debouncedFilter.toLowerCase()) : true
      ),
    [data, debouncedFilter]
  );

  if (!isLoading && !isMonitoringAvailable) {
    return (
      <Alert icon={<IconInfoCircle size={16} />} title="Subject discovery unavailable" color="gray">
        The monitoring endpoint is unreachable.
      </Alert>
    );
  }

  return (
    <Stack gap="sm">
      <TextInput
        placeholder="Filter subjects…"
        value={filter}
        onChange={(e) => handleFilterChange(e.currentTarget.value)}
        aria-label="Filter subjects"
      />

      {!isLoading && filtered.length === 0 ? (
        debouncedFilter ? (
          <EmptyState message="No subjects match your filter" />
        ) : (
          <EmptyState message="No active subscriptions found" />
        )
      ) : (
        <div style={{ maxHeight: 254, overflowY: 'auto' }}>
          <ResourceTable minWidth={350}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Subject</Table.Th>
                <Table.Th>Subscriptions</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {isLoading && <LoadingRows columns={2} message="Loading subjects…" />}
              {filtered.map((s) => (
                <Table.Tr key={s.subject} h={43}>
                  <Table.Td>
                    <Text ff="monospace" size="sm">
                      {s.subject}
                    </Text>
                  </Table.Td>
                  <Table.Td>{s.subscriptions}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </ResourceTable>
        </div>
      )}
    </Stack>
  );
}
