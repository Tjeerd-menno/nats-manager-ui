import { IconChevronRight, IconX } from '@tabler/icons-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useRowActivation } from '../../shared/useRowActivation';
import { useAppNavigate } from '../../shared/useAppNavigate';
import {
  TextInput,
  Text,
  Group,
  Stack,
  ActionIcon,
  UnstyledButton,
  Popover,
  ScrollArea,
  Skeleton,
} from '@mantine/core';
import './SearchPage.css';
import { useDebouncedValue } from '@mantine/hooks';
import { useSearch, useBookmarks, useDeleteBookmark } from './hooks/useSearch';
import { isObjectPathSegment } from '../../shared/validation';
import { useEnvironmentChoices } from '../environments/hooks/useEnvironmentChoices';
import type { SearchResult } from './types';

function buildNavigationUrl(result: Pick<SearchResult, 'resourceType' | 'resourceId' | 'environmentId'>) {
  const resourceId = encodeURIComponent(result.resourceId);

  switch (result.resourceType) {
    case 'Environment':
      return `/environments/${result.environmentId ?? result.resourceId}`;
    case 'Stream':
      return `/jetstream/streams/${resourceId}`;
    case 'KvBucket':
      return `/kv/buckets/${resourceId}`;
    case 'KvKey': {
      const [bucket, ...keyParts] = result.resourceId.split('/');
      const bucketName = bucket ?? result.resourceId;
      return keyParts.length > 0
        ? `/kv/buckets/${encodeURIComponent(bucketName)}/keys/${encodeURIComponent(keyParts.join('/'))}`
        : `/kv/buckets/${resourceId}`;
    }
    case 'ObjectBucket':
      return `/objectstore/buckets/${resourceId}`;
    case 'ObjectItem': {
      const [bucket, ...objectParts] = result.resourceId.split('/');
      if (!bucket || !isObjectPathSegment(bucket)) return null;
      const bucketPath = `/objectstore/buckets/${encodeURIComponent(bucket)}`;
      if (objectParts.length === 0) return bucketPath;
      const objectName = objectParts.join('/');
      return isObjectPathSegment(objectName) ? `${bucketPath}/objects/${encodeURIComponent(objectName)}` : null;
    }
    case 'Service':
      return `/services/${resourceId}`;
    default:
      return '/dashboard';
  }
}

const EMPTY_RESULTS: never[] = [];

function useResourceNavigation<T extends SearchResult>(results: T[] = EMPTY_RESULTS) {
  const navigate = useAppNavigate();
  const resultEnvironmentIds = useMemo(
    () => results.map(result => result.environmentId),
    [results],
  );
  const environments = useEnvironmentChoices(resultEnvironmentIds);

  const environmentsById = useMemo(() => {
    const map = new Map<string, (typeof environments)[number]>();
    for (let i = 0; i < environments.length; i += 1) {
      const env = environments[i]!;
      map.set(env.id, env);
    }
    return map;
  }, [environments]);

  return useMemo(() => results.map(result => {
    const environment = result.environmentId ? environmentsById.get(result.environmentId) : undefined;
    const path = buildNavigationUrl(result);
    const label = environment?.name ?? 'Environment unavailable';
    return {
      result,
      label: path ? label : `${label} · Unsupported object name`,
      open: environment && path ? () => navigate(path, { state: { environmentId: environment.id } }) : undefined,
    };
  }), [results, environmentsById, navigate]);
}

function BookmarkRow({ children, onSelect }: { readonly children: ReactNode; readonly onSelect: (() => void) | undefined }) {
  const activation = useRowActivation(() => onSelect?.());
  return (
    <UnstyledButton className="bookmark-row" disabled={!onSelect} flex={1} p="xs" {...activation}>
      {children}
    </UnstyledButton>
  );
}

export function GlobalSearch() {
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState(false);
  const [debouncedQuery] = useDebouncedValue(query, 300);
  const { data: results, isLoading } = useSearch(debouncedQuery);
  const links = useResourceNavigation(results);
  const placeholder = isLoading || query !== debouncedQuery;

  return (
    <Popover opened={opened && query.length >= 2} onChange={setOpened} width={400} position="bottom-start">
      <Popover.Target>
        <TextInput
          placeholder="Search bookmarks..."
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value);
            setOpened(true);
          }}
          onFocus={() => query.length >= 2 && setOpened(true)}
          size="sm"
          style={{ width: 300 }}
        />
      </Popover.Target>
      <Popover.Dropdown>
        <ScrollArea.Autosize mah={400}>
          {placeholder && <BookmarkPlaceholder />}
          {!placeholder && links.length > 0 && (
            <Stack gap="xs">
              {links.map(({ result: r, label, open }, i) => (
                <BookmarkRow
                  key={`${r.resourceType}-${r.resourceId}-${i}`}
                  onSelect={open && (() => {
                    setOpened(false);
                    setQuery('');
                    open();
                  })}
                >
                  <Group justify="space-between">
                    <div>
                      <Text size="sm" fw={500}>{r.displayName}</Text>
                      <Text size="xs" c="dimmed">{label}</Text>
                      {r.description && r.description !== r.displayName && <Text size="xs" c="dimmed">{r.description}</Text>}
                    </div>
                    <Group gap="xs"><Text size="xs" c="dimmed">{r.resourceType}</Text><IconChevronRight size={14} /></Group>
                  </Group>
                </BookmarkRow>
              ))}
            </Stack>
          )}
          {!placeholder && links.length === 0 && (
            <Text size="sm" c="dimmed" ta="center" py="md">
              No bookmarks match
            </Text>
          )}
        </ScrollArea.Autosize>
      </Popover.Dropdown>
    </Popover>
  );
}

function BookmarkPlaceholder() {
  return (
    <Group gap="xs" role="status" aria-label="Loading bookmarks" h={42} px="xs">
      <Skeleton height={14} width="50%" />
      <Skeleton height={14} width="20%" />
      <Skeleton height={22} width={22} ml="auto" />
    </Group>
  );
}

export function BookmarkList() {
  const { data: bookmarks, isLoading } = useBookmarks();
  const links = useResourceNavigation(bookmarks);
  const deleteBookmark = useDeleteBookmark();

  if (isLoading) return <BookmarkPlaceholder />;

  if (links.length === 0) {
    return <Text size="sm" c="dimmed">No bookmarks yet</Text>;
  }

  return (
    <Stack gap="xs">
      {links.map(({ result: b, label, open }) => (
        <Group key={b.id} justify="space-between">
          <BookmarkRow onSelect={open}>
            <Group gap="xs">
              <Text size="sm">{b.displayName}</Text>
              <Text size="xs" c="dimmed">{label}</Text>
              <Text size="xs" c="dimmed">{b.resourceType}</Text>
              <IconChevronRight size={14} style={{ marginLeft: 'auto' }} />
            </Group>
          </BookmarkRow>
          <ActionIcon
            size="sm"
            variant="subtle"
            color="red"
            aria-label={`Delete bookmark ${b.displayName}`}
            onClick={() => deleteBookmark.mutate(b.id)}
            loading={deleteBookmark.isPending}
          >
            <IconX size={14} />
          </ActionIcon>
        </Group>
      ))}
    </Stack>
  );
}

export default GlobalSearch;
