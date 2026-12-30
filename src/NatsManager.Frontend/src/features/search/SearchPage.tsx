import { matchPath, useLocation } from 'react-router-dom';
import { IconBookmark, IconChevronRight, IconX } from '@tabler/icons-react';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRowActivation } from '../../shared/useRowActivation';
import { useAppNavigate } from '../../shared/useAppNavigate';
import {
  TextInput,
  Text,
  Group,
  Stack,
  ActionIcon,
  UnstyledButton,
  Combobox,
  useCombobox,
  Button,
  Modal,
  Skeleton,
} from '@mantine/core';
import './SearchPage.css';
import { useDebouncedValue } from '@mantine/hooks';
import { useSearch, useBookmarks, useCreateBookmark, useDeleteBookmark } from './hooks/useSearch';
import { isObjectPathSegment } from '../../shared/validation';
import { useEnvironmentChoices } from '../environments/hooks/useEnvironmentChoices';
import type { SearchResult } from './types';

function buildNavigationUrl(result: Pick<SearchResult, 'resourceType' | 'resourceId' | 'environmentId'>) {
  if (result.resourceId.split('/').some(part => part === '.' || part === '..')) return null;
  const resourceId = encodeURIComponent(result.resourceId);

  switch (result.resourceType) {
    case 'Environment':
      return '/environments/' + encodeURIComponent(result.environmentId ?? result.resourceId);
    case 'Stream':
      return `/jetstream/streams/${resourceId}`;
    case 'Consumer': {
      const [stream, consumer, extra] = result.resourceId.split('/');
      return stream && consumer && extra === undefined ? '/jetstream/streams/' + encodeURIComponent(stream) + '/consumers/' + encodeURIComponent(consumer) : null;
    }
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
      return null;
  }
}

const resourceLabels = new Map([
  ['KvBucket', 'KV bucket'],
  ['KvKey', 'KV key'],
  ['ObjectBucket', 'Object Store bucket'],
  ['ObjectItem', 'Object'],
]);

const EMPTY_RESULTS: never[] = [];

function useResourceNavigation<T extends SearchResult>(results: T[] = EMPTY_RESULTS, onOpen?: SearchProps['onOpen']) {
  const navigate = useAppNavigate();
  const resultEnvironmentIds = useMemo(
    () => results.map(result => result.environmentId),
    [results],
  );
  const environments = useEnvironmentChoices(resultEnvironmentIds);

  const environmentsById = useMemo(() => {
    const map = new Map<string, (typeof environments)[number]>();
    for (const env of environments) {
      map.set(env.id, env);
    }
    return map;
  }, [environments]);

  return useMemo(() => results.map(result => {
    const environment = result.environmentId ? environmentsById.get(result.environmentId) : undefined;
    const path = buildNavigationUrl(result);
    let label = environment?.name ?? 'Environment unavailable';
    if (!path) {
      label += result.resourceType === 'ObjectItem' ? ' · Unsupported object name' : ' · Unsupported bookmark';
    }
    return {
      result,
      label,
      open: environment && path ? () => {
        navigate(path, { state: { environmentId: environment.id } });
        onOpen?.(path);
      } : undefined,
    };
  }), [results, environmentsById, navigate, onOpen]);
}

function BookmarkRow({ children, onSelect }: { readonly children: ReactNode; readonly onSelect: (() => void) | undefined }) {
  const activation = useRowActivation(() => onSelect?.());
  return (
    <UnstyledButton className="bookmark-row" disabled={!onSelect} flex={1} p="xs" {...activation}>
      {children}
    </UnstyledButton>
  );
}

function currentBookmark(path: string, environmentId: string | null) {
  const targets = [
    ['/environments/:id', 'Environment'],
    ['/jetstream/streams/:name/consumers/:child', 'Consumer'],
    ['/jetstream/streams/:name', 'Stream'],
    ['/kv/buckets/:name/keys/:child', 'KvKey'],
    ['/kv/buckets/:name', 'KvBucket'],
    ['/objectstore/buckets/:name/objects/:child', 'ObjectItem'],
    ['/objectstore/buckets/:name', 'ObjectBucket'],
    ['/services/:name', 'Service'],
  ] as const;
  for (const [pattern, resourceType] of targets) {
    if (!matchPath(pattern, path)) continue;
    // Decode each segment once so a literal %2F in an object name survives a round trip.
    let segments: string[];
    try {
      segments = path.split('/').map(decodeURIComponent);
    } catch {
      return;
    }
    const child = segments[5];
    const name = child ? segments[3] : segments.findLast(Boolean);
    const id = resourceType === 'Environment' ? name : environmentId;
    if (!name || !id) return;
    return { resourceType, resourceId: child ? name + '/' + child : name, environmentId: id };
  }
}

export function BookmarkSearch({ environmentId }: { readonly environmentId: string | null }) {
  const [dialog, setDialog] = useState<'open' | 'closed' | 'navigating'>('closed');
  const { pathname } = useLocation();
  return (
    <>
      <Button variant="default" aria-label="Search bookmarks" onClick={() => setDialog('open')} px="xs">
        <IconBookmark size={18} />
        <Text component="span" visibleFrom="sm" size="sm" ml="xs">Bookmarks</Text>
      </Button>
      <Modal
        opened={dialog === 'open'}
        onClose={() => setDialog('closed')}
        returnFocus={dialog !== 'navigating'}
        title="Bookmarks"
        size="lg"
      >
        <GlobalSearch
          key={JSON.stringify([pathname, environmentId])}
          onOpen={path => setDialog(path === pathname ? 'closed' : 'navigating')}
          target={currentBookmark(pathname, environmentId)}
        />
      </Modal>
    </>
  );
}

interface SearchProps {
  readonly onOpen?: (path: string) => void;
  readonly target?: ReturnType<typeof currentBookmark>;
}

function bookmarkKey(result: SearchResult) {
  return JSON.stringify([result.environmentId, result.resourceType, result.resourceId]);
}

export function GlobalSearch({ onOpen, target }: SearchProps = {}) {
  const [query, setQuery] = useState('');
  const [debouncedQuery] = useDebouncedValue(query, 300);
  const search = useSearch(debouncedQuery);
  const links = useResourceNavigation(search.data, onOpen);
  const pending = search.isLoading || query !== debouncedQuery;
  const store = useCombobox({ onDropdownClose: () => store.resetSelectedOption() });
  const { getSelectedOptionIndex, updateSelectedOptionIndex } = store;
  const previousResults = useRef(search.data);

  // React moves the highlighted option by key, but Mantine submits by index on Enter.
  useLayoutEffect(() => {
    const selected = previousResults.current?.[getSelectedOptionIndex()];
    previousResults.current = search.data;
    if (!selected) return;

    const key = bookmarkKey(selected);
    updateSelectedOptionIndex(search.data?.findIndex(result => bookmarkKey(result) === key) ?? -1);
  }, [search.data, getSelectedOptionIndex, updateSelectedOptionIndex]);

  const navigationHint = store.dropdownOpened
    ? 'Use the arrow keys to choose, then press Enter.'
    : 'Press the down arrow to show results again.';
  const hint = query.length < 2 ? 'Type at least 2 characters to search.' : navigationHint;

  return (
    <Stack gap="sm">
      <Combobox
        store={store}
        onOptionSubmit={value => {
          const open = links[Number(value)]?.open;
          if (!open || pending) return;
          store.closeDropdown();
          setQuery('');
          open();
        }}
      >
        <Combobox.Target withExpandedAttribute withKeyboardNavigation={query.length >= 2}>
          <TextInput
            data-autofocus
            aria-label="Search bookmarks"
            placeholder="Search bookmarks..."
            description={hint}
            value={query}
            onChange={event => {
              const value = event.currentTarget.value;
              setQuery(value);
              store.resetSelectedOption();
              if (value.length >= 2) store.openDropdown();
              else store.closeDropdown();
            }}
            onFocus={() => query.length >= 2 && store.openDropdown()}
          />
        </Combobox.Target>
        <Combobox.Options hidden={!store.dropdownOpened} aria-label="Bookmark results" mah="45vh" style={{ overflowY: 'auto' }}>
          {store.dropdownOpened && <>
            {pending && <BookmarkPlaceholder />}
            {!pending && search.isError && (
              <Group p="xs">
                <Text role="alert" size="sm">Search unavailable.{links.length > 0 && ' Showing cached results.'}</Text>
                <Button size="xs" variant="default" onClick={() => void search.refetch()}>Retry</Button>
              </Group>
            )}
            {!pending && links.map(({ result, label, open }, i) => (
              <Combobox.Option
                key={bookmarkKey(result)}
                value={String(i)}
                disabled={!open}
              >
                <Text size="sm" fw={500}>{result.displayName}</Text>
                <Text size="xs">{label} · {resourceLabels.get(result.resourceType) ?? result.resourceType}</Text>
                {result.description && result.description !== result.displayName && <Text size="xs">{result.description}</Text>}
              </Combobox.Option>
            ))}
            {!pending && !search.isError && !links.length && <Combobox.Empty>No bookmarks match</Combobox.Empty>}
          </>}
        </Combobox.Options>
      </Combobox>
      {query.length < 2 && <BookmarkList target={target} onOpen={onOpen} />}
    </Stack>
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

export function BookmarkList({ target, onOpen }: SearchProps = {}) {
  const { data: bookmarks, isLoading, isError, refetch } = useBookmarks();
  const create = useCreateBookmark();
  const environment = useEnvironmentChoices([target?.environmentId]).find(env => env.id === target?.environmentId);
  const saved = target && bookmarks?.some(item => item.environmentId === target.environmentId
    && item.resourceType === target.resourceType && item.resourceId === target.resourceId);
  const links = useResourceNavigation(bookmarks, onOpen);
  const deleteBookmark = useDeleteBookmark();
  const removeTrigger = useRef<HTMLButtonElement>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  if (isLoading) return <BookmarkPlaceholder />;

  if (isError) return <Button variant="default" onClick={() => void refetch()}>Could not load bookmarks. Retry</Button>;

  return (
    <Stack gap="xs">
      {target && environment && !saved && (
        <Button
          variant="light"
          loading={create.isPending}
          onClick={() => create.mutate({
            ...target,
            displayName: (target.resourceType === 'Environment' ? environment.name : target.resourceId).slice(0, 200),
          })}
        >
          Save bookmark
        </Button>
      )}
      {create.isError && <Text role="alert" c="red">Could not save this bookmark. Try again.</Text>}
      {deleteBookmark.isError && <Text role="alert" c="red">Could not remove the bookmark. Try again.</Text>}
      {!links.length && <Text size="sm" c="dimmed">No bookmarks yet</Text>}
      {links.map(({ result: b, label, open }) => (
        <Group key={b.id} justify="space-between">
          <BookmarkRow onSelect={open}>
            <Group gap="xs">
              <Text size="sm">{b.displayName}</Text>
              <Text size="xs" c="dimmed">{label}</Text>
              <Text size="xs" c="dimmed">{resourceLabels.get(b.resourceType) ?? b.resourceType}</Text>
              <IconChevronRight size={14} style={{ marginLeft: 'auto' }} />
            </Group>
          </BookmarkRow>
          <ActionIcon
            size="sm"
            variant="subtle"
            color="red"
            aria-label={`Remove bookmark ${b.displayName} from ${label}`}
            ref={removingId === b.id ? removeTrigger : undefined}
            aria-expanded={removingId === b.id}
            onClick={() => setRemovingId(removingId === b.id ? null : b.id)}
            disabled={deleteBookmark.isPending}
          >
            <IconX size={14} />
          </ActionIcon>
          {removingId === b.id && (
            <Stack gap="xs" w="100%">
              <Text size="sm">Remove the bookmark for “{b.displayName}” in {label}?</Text>
              <Group justify="flex-end" gap="xs">
                <Button autoFocus variant="default" disabled={deleteBookmark.isPending} onClick={() => {
                  removeTrigger.current?.focus();
                  setRemovingId(null);
                }}>
                  Cancel
                </Button>
                <Button color="red" loading={deleteBookmark.isPending} onClick={() => deleteBookmark.mutate(b.id)}>
                  Remove bookmark
                </Button>
              </Group>
            </Stack>
          )}
        </Group>
      ))}
    </Stack>
  );
}

export default GlobalSearch;
