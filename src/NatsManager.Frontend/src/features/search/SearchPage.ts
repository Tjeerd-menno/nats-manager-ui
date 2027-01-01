import { Bookmark, BookmarkCheck, Network, Trash2 } from 'lucide'
import { app, act, d, enc, get, go, query, save, type H } from '../../model'
import { iconButton } from '../../ui'
import { field, modal } from '../../controls'
import { apiClient } from '../../api/client'
import { isObjectPathSegment } from '../../shared/validation'
import type { EnvironmentListItem } from '../environments/types'
import type { BookmarkDto, SearchResult } from './types'

export function mapLink(h: H, resourceType: string, resourceId: string, id = app.env) {
  return iconButton(
    h,
    'View Relationships',
    act(() => go('/environments/' + enc(id) + '/relationships' + query({ resourceType, resourceId }), id)),
    Network,
  )
}
export function pin(
  h: H,
  resourceType: string,
  resourceId: string,
  displayName = resourceId,
  environmentId = app.env,
) {
  const items = get<BookmarkDto[]>('/bookmarks')
  const existing = items.data?.find(
    (b) => b.resourceType === resourceType && b.resourceId === resourceId && b.environmentId === environmentId,
  )
  if (!items.data) return h.span.class('icon-slot').attr('aria-hidden', 'true')
  return iconButton(
    h,
    existing ? 'Remove bookmark' : 'Add bookmark',
    act(() =>
      save(
        () =>
          existing
            ? apiClient.delete('/bookmarks/' + enc(existing.id))
            : apiClient.post('/bookmarks', {
                resourceId,
                resourceType,
                environmentId,
                displayName: displayName.slice(0, 200),
              }),
        existing ? 'Bookmark removed' : 'Bookmark added',
      ),
    ),
    existing ? BookmarkCheck : Bookmark,
  )
}
export function search(h: H, items: EnvironmentListItem[]) {
  const q = d().term?.trim() ?? ''
  const saved = get<BookmarkDto[]>('/bookmarks')
  const results = q.length >= 2 ? get<SearchResult[]>('/search' + query({ q, type: d().type })) : undefined
  const local: SearchResult[] = items.map((e) => ({
    resourceType: 'Environment',
    resourceId: e.id,
    displayName: e.name,
    environmentId: e.id,
  }))
  const rows =
    results?.data ??
    [...(saved.data ?? []), ...(results ? local : [])].filter(
      (r) => (!d().type || d().type === r.resourceType) && r.displayName.toLowerCase().includes(q.toLowerCase()),
    )
  return modal(h, [
    field(h, 'term', 'Search bookmarks', 'Search bookmarks...'),
    q.length === 1 ? h.small.children('Enter at least two characters to search.') : null,
    h.details.children(
      h.summary.children('Filter by resource'),
      h.div
        .class('tools')
        .attrs({ role: 'group', 'aria-label': 'Resource type' })
        .children(
          ...Object.entries({
            '': 'All resources',
            Environment: 'Environment',
            Stream: 'Stream',
            Consumer: 'Consumer',
            KvBucket: 'KV bucket',
            KvKey: 'KV key',
            ObjectBucket: 'Object bucket',
            ObjectItem: 'Object',
            Service: 'Service',
          }).map(([type, label]) =>
            h.label.class('check').children(
              h.input
                .attrs({ type: 'radio', name: 'resource-type' })
                .checked((d().type ?? '') === type)
                .on(
                  'change',
                  act(() => (d().type = type)),
                ),
              label,
            ),
          ),
        ),
    ),
    results?.error
      ? h.p.children('Search unavailable.')
      : saved.error && !results
        ? h.p.children(saved.error)
        : null,
    h.div
      .class('hits wide')
      .attr('role', 'listbox')
      .children(
        ...rows.map((r) => {
          const env = r.environmentId ?? (r.resourceType === 'Environment' ? r.resourceId : '')
          const target = items.some((e) => e.id === env) ? buildNavigationUrl(r) : null
          const id = 'id' in r ? String(r.id) : ''
          return h.div.class('between').children(
            h.button
              .attrs({ role: 'option', 'aria-label': r.displayName, disabled: target ? undefined : '' })
              .on(
                'click',
                act(() => {
                  if (target) go(target, env)
                }),
              )
              .children(
                r.displayName,
                h.small.children(
                  r.resourceType,
                  ' · ',
                  items.find((e) => e.id === env)?.name ?? (r as SearchResult).environmentName ?? 'Unavailable',
                ),
              ),
            id
              ? iconButton(
                  h,
                  'Remove ' + r.displayName,
                  act(() => save(() => apiClient.delete('/bookmarks/' + enc(id)), 'Bookmark removed')),
                  Trash2,
                )
              : null,
          )
        }),
        !rows.length && !results?.error
          ? h.p.class('empty').children(results ? 'No matches' : 'No bookmarks saved')
          : null,
      ),
  ])
}

export function buildNavigationUrl(result: Pick<SearchResult, 'resourceType' | 'resourceId' | 'environmentId'>) {
  if (!result.resourceId || (result.environmentId && !/^[\w-]+$/.test(result.environmentId))) return null
  if (result.resourceId.split('/').some((part) => part === '.' || part === '..')) return null
  const resourceId = encodeURIComponent(result.resourceId)

  switch (result.resourceType) {
    case 'Environment':
      return '/environments/' + encodeURIComponent(result.environmentId ?? result.resourceId)
    case 'Stream':
      return `/jetstream/streams/${resourceId}`
    case 'Consumer': {
      const [stream, consumer, extra] = result.resourceId.split('/')
      return stream && consumer && extra === undefined
        ? '/jetstream/streams/' + encodeURIComponent(stream) + '/consumers/' + encodeURIComponent(consumer)
        : null
    }
    case 'KvBucket':
      return `/kv/buckets/${resourceId}`
    case 'KvKey': {
      const [bucket, ...keyParts] = result.resourceId.split('/')
      const bucketName = bucket ?? result.resourceId
      return keyParts.length > 0
        ? `/kv/buckets/${encodeURIComponent(bucketName)}/keys/${encodeURIComponent(keyParts.join('/'))}`
        : `/kv/buckets/${resourceId}`
    }
    case 'ObjectBucket':
      return `/objectstore/buckets/${resourceId}`
    case 'ObjectItem': {
      const [bucket, ...objectParts] = result.resourceId.split('/')
      if (!bucket || !isObjectPathSegment(bucket)) return null
      const bucketPath = `/objectstore/buckets/${encodeURIComponent(bucket)}`
      if (objectParts.length === 0) return bucketPath
      const objectName = objectParts.join('/')
      return isObjectPathSegment(objectName) ? `${bucketPath}/objects/${encodeURIComponent(objectName)}` : null
    }
    case 'Service':
      return `/services/${resourceId}`
    default:
      return null
  }
}
