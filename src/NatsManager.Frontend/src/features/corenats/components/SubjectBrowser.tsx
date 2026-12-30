import { ResourceTable } from '../../../shared/ResourceTable';
import { LoadingRows } from '../../../shared/LoadingRows';
import { useState, useMemo, useRef, useEffect } from 'react';
import { Button, TextInput, Table, Alert, Text, Stack } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconInfoCircle } from '@tabler/icons-react';
import { EmptyState } from '../../../shared/EmptyState';
import { useSubjects } from '../hooks/useCoreNats';

interface SubjectBrowserProps {
  environmentId: string;
  onUse?: (subject: string) => void;
}

export function SubjectBrowser({ environmentId, onUse }: Readonly<SubjectBrowserProps>) {
  const { data, isLoading, isMonitoringAvailable, error } = useSubjects(environmentId);
  const compact = useMediaQuery('(max-width: 47.99em)', undefined, { getInitialValueInEffect: false });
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

  const emptyMessage = debouncedFilter ? 'No subjects match your filter' : 'No active subscriptions found';

  if (error) return <Alert color="red">Unable to load subjects. Refresh the page to try again.</Alert>;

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
        <EmptyState message={emptyMessage} />
      ) : (
        <div style={{ maxHeight: 254, overflowY: 'auto' }}>
          <ResourceTable minWidth={compact ? 0 : 276}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Subject</Table.Th>
                {!compact && <Table.Th w={112}>Subscriptions</Table.Th>}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {isLoading && <LoadingRows columns={compact ? 1 : 2} message="Loading subjects…" />}
              {filtered.map((s) => (
                <Table.Tr key={s.subject} h={43}>
                  <Table.Td>
                    <Text ff="monospace" size="sm">
                      {s.subject}
                    </Text>
                    {compact && <Text size="sm">Subscriptions: {s.subscriptions}</Text>}
                    {onUse && (
                      <Button
                        variant="subtle"
                        size="compact-sm"
                        aria-label={`Use in viewer: ${s.subject}`}
                        onClick={() => onUse(s.subject)}
                      >
                        Use in viewer
                      </Button>
                    )}
                  </Table.Td>
                  {!compact && <Table.Td>{s.subscriptions}</Table.Td>}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </ResourceTable>
        </div>
      )}
    </Stack>
  );
}
