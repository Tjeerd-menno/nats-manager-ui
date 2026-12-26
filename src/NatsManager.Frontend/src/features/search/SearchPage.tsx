import { IconChevronRight, IconX } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { useRowActivation } from '../../shared/useRowActivation';
import { useNavigate } from 'react-router-dom';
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
import type { BookmarkDto, SearchResult } from './types';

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
      const bucketName = bucket ?? result.resourceId;
      return objectParts.length > 0
        ? `/objectstore/buckets/${encodeURIComponent(bucketName)}/objects/${encodeURIComponent(objectParts.join('/'))}`
        : `/objectstore/buckets/${resourceId}`;
    }
    case 'Service':
      return `/services/${resourceId}`;
    default:
      return '/dashboard';
  }
}

function bookmarkToSearchResult(bookmark: BookmarkDto): SearchResult {
  return {
    resourceType: bookmark.resourceType,
    resourceId: bookmark.resourceId,
    displayName: bookmark.displayName,
    environmentId: bookmark.environmentId,
  };
}

function BookmarkRow({ children, onSelect }: { children: ReactNode; onSelect: () => void }) {
  const activation = useRowActivation(onSelect);
  return (
    <UnstyledButton className="bookmark-row" flex={1} p="xs" {...activation}>
      {children}
    </UnstyledButton>
  );
}

export function GlobalSearch() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState(false);
  const [debouncedQuery] = useDebouncedValue(query, 300);
  const { data: results, isLoading } = useSearch(debouncedQuery);

  const handleSelect = (url: string) => {
    setOpened(false);
    setQuery('');
    navigate(url);
  };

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
          {isLoading || query !== debouncedQuery ? <BookmarkPlaceholder /> : results && results.length > 0 ? (
            <Stack gap="xs">
              {results.map((r, i) => (
                <BookmarkRow
                  key={`${r.resourceType}-${r.resourceId}-${i}`}
                  onSelect={() => handleSelect(buildNavigationUrl(r))}
                >
                  <Group justify="space-between">
                    <div>
                      <Text size="sm" fw={500}>{r.displayName}</Text>
                      {r.description && r.description !== r.displayName && <Text size="xs" c="dimmed">{r.description}</Text>}
                    </div>
                    <Group gap="xs"><Text size="xs" c="dimmed">{r.resourceType}</Text><IconChevronRight size={14} /></Group>
                  </Group>
                </BookmarkRow>
              ))}
            </Stack>
          ) : (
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
  const navigate = useNavigate();
  const { data: bookmarks, isLoading } = useBookmarks();
  const deleteBookmark = useDeleteBookmark();

  if (isLoading) return <BookmarkPlaceholder />;

  if (!bookmarks || bookmarks.length === 0) {
    return <Text size="sm" c="dimmed">No bookmarks yet</Text>;
  }

  return (
    <Stack gap="xs">
      {bookmarks.map((b) => (
        <Group key={b.id} justify="space-between">
          <BookmarkRow onSelect={() => navigate(buildNavigationUrl(bookmarkToSearchResult(b)))}>
            <Group gap="xs">
              <Text size="sm">{b.displayName}</Text>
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

export default function SearchPage() {
  return <GlobalSearch />;
}
