import {
  app,
  d,
  enc,
  envApi,
  fail,
  get,
  openDialog,
  operate,
  pathParts,
  query,
  refresh,
  save,
  scopedLink,
  type H,
} from '../../model'
import { btn, facts, field, link, listing, modal, pending, table, title } from '../../controls'
import { mapLink, pin } from '../search/SearchPage'
import { isAxiosError } from 'axios'
import { apiClient } from '../../api/client'
import type { ListResponse } from '../../api/types'
import { formatDateTime, formatBytes } from '../../shared/formatting'
import { confirm, confirmation, remove } from '../../shared/confirmation'
import { validateNatsName, validateInteger, validateUnlimitedInteger } from '../../shared/validation'
import type { KvBucketInfo, KvEntry, KvKeyHistoryEntry } from './types'
const root = '/kv/buckets'
export function decode(value: string | null) {
  try {
    const raw = atob(value ?? '')
    try {
      return {
        text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          Uint8Array.from(raw, (c) => c.charCodeAt(0)),
        ),
        latin: false,
      }
    } catch {
      return { text: raw, latin: true }
    }
  } catch {
    return null
  }
}
export function encode(value: string, latin = false) {
  if (latin) return btoa(value)
  return btoa(Array.from(new TextEncoder().encode(value), (c) => String.fromCharCode(c)).join(''))
}
function editor(h: H, url: string) {
  const v = d()
  if (app.dialog === 'Create Bucket')
    return modal(
      h,
      [
        field(h, 'bucketName', 'Bucket Name'),
        field(h, 'history', 'History', '', 'number'),
        field(h, 'maxBytes', 'Max Bytes', '', 'number'),
        field(h, 'maxValueSize', 'Max Value Size', '', 'number'),
        field(h, 'ttl', 'TTL (seconds)', '', 'number'),
        h.small.children('Use −1 for unlimited size and 0 for no TTL.'),
      ],
      'Create',
      () => {
        const err =
          validateNatsName(v.bucketName ?? '', 'Bucket name') ||
          validateInteger(v.history, 'History', 1, 64) ||
          validateUnlimitedInteger(v.maxBytes, 'Max Bytes', 1) ||
          validateUnlimitedInteger(v.maxValueSize, 'Max Value Size', 1) ||
          validateInteger(v.ttl, 'TTL', 0)
        if (err) return fail(err)
        void save(
          () =>
            apiClient.post(url, {
              bucketName: v.bucketName,
              history: +v.history,
              maxBytes: +v.maxBytes > 0 ? +v.maxBytes : undefined,
              maxValueSize: +v.maxValueSize > 0 ? +v.maxValueSize : undefined,
              ttl: +v.ttl || undefined,
            }),
          'Bucket created',
        )
      },
    )
  if (['Add Key', 'Edit Key'].includes(app.dialog)) {
    const conflict = v.conflict === 'true'
    const latest = conflict ? get<KvEntry>(url + '/keys/' + enc(v.key)) : null
    const compare = latest?.data ? decode(latest.data.value) : null
    const revision = latest?.data?.revision ?? 0
    return modal(
      h,
      [
        latest
          ? h.div.children(
              h.p.children('The key changed. Compare the latest value before updating.'),
              !latest.data
                ? pending(h, latest)
                : compare &&
                    compare.latin === (v.latin === 'true') &&
                    revision > +v.revision &&
                    latest.data.operation === 'Put'
                  ? h.div.children(
                      h.p.children('Current value at revision ' + revision),
                      h.pre.children(compare.text),
                      btn(h, 'Keep draft and target revision ' + revision, () => {
                        v.revision = String(revision)
                        v.conflict = ''
                        app.error = ''
                      }),
                    )
                  : h.p.children('Cannot update this revision safely. Reopen the key.'),
            )
          : null,
        field(h, 'key', 'Key', '', 'text', !!v.revision),
        field(h, 'value', 'Value', '', 'area'),
        v.revision ? h.small.children('Updating revision ', v.revision) : null,
      ],
      v.revision ? 'Update' : 'Create',
      () => {
        if (!v.key?.trim() || ['.', '..'].includes(v.key)) return fail('A valid key is required')
        let value: string
        try {
          value = encode(v.value ?? '', v.latin === 'true')
        } catch {
          return fail('Only Latin-1 characters are supported for this value.')
        }
        void save(
          () =>
            apiClient.put(url + '/keys/' + enc(v.key), {
              value,
              expectedRevision: v.revision ? +v.revision : undefined,
            }),
          'Value saved',
          undefined,
          (error) => {
            if (v.revision && isAxiosError(error) && error.response?.status === 409) {
              v.conflict = 'true'
              refresh(url + '/keys/' + enc(v.key))
            }
          },
        )
      },
      conflict,
    )
  }
  return confirmation(h)
}
export default function kv(h: H) {
  const [, , bucket, , key] = pathParts(),
    path = root + (bucket ? '/' + enc(bucket) : ''),
    url = envApi() + path,
    write = operate()
  if (!bucket) {
    const r = get<ListResponse<KvBucketInfo>>(url)
    return h.div.children(
      title(
        h,
        'Key-Value Store',
        write
          ? btn(
              h,
              'Create Bucket',
              () => openDialog('Create Bucket', { history: 1, maxBytes: -1, maxValueSize: -1, ttl: 0 }),
              true,
            )
          : null,
      ),
      listing(
        h,
        'buckets',
        r.data
          ? table(
              h,
              ['Bucket', 'Keys', 'Size', 'History', 'TTL', ''],
              r.data.items
                .filter((b) => b.bucketName.toLowerCase().includes(app.search.toLowerCase()))
                .map((b) => [
                  link(h, b.bucketName, scopedLink(root + '/' + enc(b.bucketName))),
                  b.keyCount,
                  formatBytes(b.byteCount),
                  b.history,
                  b.ttl ? b.ttl + ' s' : 'None',
                  write
                    ? remove(h, 'Bucket', b.bucketName, url + '/' + enc(b.bucketName), 'Delete ' + b.bucketName)
                    : null,
                ]),
              'No KV buckets found in this environment',
            )
          : pending(h, r),
      ),
      editor(h, url),
    )
  }
  const keys = url + '/keys'
  if (!write && key) return h.p.children('Viewing keys requires operator access in this environment.')
  if (key) {
    const item = keys + '/' + enc(key),
      r = get<KvEntry>(item),
      history = get<ListResponse<KvKeyHistoryEntry>>(item + '/history'),
      e = r.data
    if (!e) return app.dialog === 'Edit Key' ? editor(h, url) : pending(h, r)
    const val = decode(e.value)
    return h.div.class('stack').children(
      link(h, bucket, path),
      title(
        h,
        key,
        pin(h, 'KvKey', bucket + '/' + key),
        mapLink(h, 'KvKey', bucket + '/' + key),
        write ? btn(h, 'Delete', () => confirm('Key', key, item, path)) : null,
        write && val
          ? btn(
              h,
              val.latin ? 'Edit as Latin-1' : 'Edit',
              () => openDialog('Edit Key', { key, value: val.text, latin: val.latin, revision: e.revision }),
              true,
            )
          : null,
      ),
      facts(h, {
        Revision: e.revision,
        Operation: e.operation,
        Size: formatBytes(e.size),
        Created: formatDateTime(e.createdAt),
      }),
      h.h2.children(!val || val.latin ? 'Value (Base64)' : 'Value'),
      h.pre.children((!val || val.latin ? e.value : val.text) || '(empty)'),
      h.h2.children('Revision history'),
      history.data
        ? table(
            h,
            ['Revision', 'Operation', 'Time', 'Size'],
            history.data.items.map((x) => [
              x.revision,
              x.operation,
              formatDateTime(x.createdAt),
              formatBytes(x.size),
            ]),
          )
        : pending(h, history),
      editor(h, url),
    )
  }
  const info = get<KvBucketInfo>(url),
    b = info.data,
    r = write ? get<ListResponse<KvEntry>>(keys + query({ search: app.search })) : null
  return h.div.class('stack').children(
    link(h, 'Key-Value Store', root),
    title(
      h,
      bucket,
      pin(h, 'KvBucket', bucket),
      mapLink(h, 'KvBucket', bucket),
      write ? btn(h, 'Add Key', () => openDialog('Add Key'), true) : null,
    ),
    b
      ? facts(h, {
          Keys: b.keyCount,
          History: b.history,
          Size: formatBytes(b.byteCount),
          'Max bytes': b.maxBytes,
          'Max value size': b.maxValueSize,
          TTL: b.ttl || 'None',
        })
      : pending(h, info),
    !r
      ? h.p.children('Viewing keys requires operator access in this environment.')
      : listing(
          h,
          'keys',
          r.data
            ? table(
                h,
                ['Key', 'Revision', 'Size', 'Updated', ''],
                r.data.items.map((e) => [
                  link(h, e.key, scopedLink(path + '/keys/' + enc(e.key))),
                  e.revision,
                  formatBytes(e.size),
                  formatDateTime(e.createdAt),
                  write ? remove(h, 'Key', e.key, keys + '/' + enc(e.key), 'Delete ' + e.key) : null,
                ]),
              )
            : pending(h, r),
        ),
    editor(h, url),
  )
}
