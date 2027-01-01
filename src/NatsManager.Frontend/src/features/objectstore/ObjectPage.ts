import {
  app,
  act,
  d,
  enc,
  envApi,
  fail,
  get,
  openDialog,
  operate,
  pathParts,
  save,
  scopedLink,
  type H,
} from '../../model'
import { btn, facts, field, link, listing, modal, pending, table, title } from '../../controls'
import { mapLink, pin } from '../search/SearchPage'
import { apiClient } from '../../api/client'
import type { ListResponse } from '../../api/types'
import { formatDateTime, formatBytes } from '../../shared/formatting'
import { confirm, confirmation, remove } from '../../shared/confirmation'
import {
  validateNatsName,
  validateObjectName,
  validateUnlimitedInteger,
  isObjectPathSegment,
} from '../../shared/validation'
import type { ObjectBucketInfo, ObjectInfo } from './types'
const root = '/objectstore/buckets'
function editor(h: H, url: string) {
  const v = d()
  if (app.dialog === 'Create Bucket')
    return modal(
      h,
      [
        field(h, 'bucketName', 'Bucket Name'),
        field(h, 'description', 'Description'),
        field(h, 'size', 'Max Size (bytes)', 'Unlimited', 'number'),
      ],
      'Create',
      () => {
        const err =
          validateNatsName(v.bucketName ?? '', 'Bucket name', 255) ||
          (v.size && validateUnlimitedInteger(v.size, 'Max Size', 1))
        if (err) return fail(err)
        void save(
          () =>
            apiClient.post(url, {
              bucketName: v.bucketName,
              description: v.description,
              maxBucketSize: v.size ? +v.size : undefined,
            }),
          'Bucket created',
        )
      },
    )
  if (app.dialog === 'Upload Object') {
    const file = app.file,
      error = validateObjectName(v.name ?? '')
    return modal(
      h,
      [
        h.label.class('control').children(
          'Object file',
          h.input.attrs({ type: 'file', id: 'upload' }).on(
            'change',
            act(() => {
              const f = (document.getElementById('upload') as HTMLInputElement).files?.[0]
              if (!d().name || d().name === app.file?.name) d().name = f?.name ?? ''
              app.file = f ?? null
            }),
          ),
        ),
        field(h, 'name', 'Object Name'),
        v.name && error ? h.small.class('warning').children(error) : null,
        file
          ? h.p.children('Upload ', file.name, ' · ', formatBytes(file.size), ' to ', pathParts()[2], ' / ', v.name)
          : null,
      ],
      'Upload',
      () => {
        if (file && !error)
          void save(
            () =>
              apiClient.post(url + '/' + enc(v.name) + '/upload', file, {
                headers: { 'Content-Type': file.type || 'application/octet-stream' },
                transformRequest: (data) => data,
              }),
            'Object uploaded',
          )
      },
      !file || !!error,
    )
  }
  return confirmation(h)
}
export default function objects(h: H) {
  const [, , bucket, , name] = pathParts(),
    path = root + (bucket ? '/' + enc(bucket) + '/objects' : ''),
    url = envApi() + path,
    write = operate(),
    filter = (s: string) => s.toLowerCase().includes(app.search.toLowerCase())
  if (!bucket) {
    const r = get<ListResponse<ObjectBucketInfo>>(url)
    return h.div.children(
      title(h, 'Object Store', write ? btn(h, 'Create Bucket', () => openDialog('Create Bucket'), true) : null),
      listing(
        h,
        'buckets',
        r.data
          ? table(
              h,
              ['Bucket', 'Description', 'Objects', 'Size', ''],
              r.data.items
                .filter((b) => filter(b.bucketName))
                .map((b) => [
                  link(h, b.bucketName, scopedLink(root + '/' + enc(b.bucketName))),
                  b.description,
                  b.objectCount,
                  formatBytes(b.totalSize),
                  write
                    ? remove(
                        h,
                        'Bucket',
                        b.bucketName,
                        url + '/' + enc(b.bucketName),
                        'Delete bucket ' + b.bucketName,
                      )
                    : null,
                ]),
              'No object store buckets',
            )
          : pending(h, r),
      ),
      editor(h, url),
    )
  }
  if (name) {
    if (!write || !isObjectPathSegment(name))
      return h.p.children('Opening an object requires operator access and a valid object name.')
    const item = url + '/' + enc(name),
      r = get<ObjectInfo>(item),
      o = r.data,
      back = root + '/' + enc(bucket)
    if (!o) return pending(h, r)
    return h.div.class('stack').children(
      link(h, bucket, back),
      title(
        h,
        name,
        pin(h, 'ObjectItem', bucket + '/' + name),
        mapLink(h, 'ObjectStoreObject', bucket + '/' + name),
        btn(h, 'Delete', () => confirm('Object', name, item, back)),
        h.a
          .class('link')
          .attrs({ href: '/api' + item + '/download', download: name })
          .children('Download'),
      ),
      facts(h, {
        Size: formatBytes(o.size),
        'Content type': o.contentType,
        Modified: formatDateTime(o.lastModified),
        Chunks: o.chunks,
      }),
      h.p.children(o.description),
      h.pre.children(o.digest),
      editor(h, url),
    )
  }
  const r = get<ListResponse<ObjectInfo>>(url)
  return h.div.class('stack').children(
    link(h, 'Object Store', root),
    title(
      h,
      bucket,
      pin(h, 'ObjectBucket', bucket),
      mapLink(h, 'ObjectBucket', bucket),
      write ? btn(h, 'Upload Object', () => openDialog('Upload Object'), true) : null,
    ),
    write ? null : h.p.children('Opening, uploading and deleting objects requires operator access.'),
    listing(
      h,
      'objects',
      r.data
        ? table(
            h,
            ['Object', 'Size', 'Content type', 'Modified', ''],
            r.data.items
              .filter((o) => filter(o.name))
              .map((o) => {
                const allowed = write && isObjectPathSegment(o.name)
                return [
                  allowed ? link(h, o.name, scopedLink(path + '/' + enc(o.name))) : o.name,
                  formatBytes(o.size),
                  o.contentType,
                  formatDateTime(o.lastModified),
                  allowed ? remove(h, 'Object', o.name, url + '/' + enc(o.name), 'Delete object ' + o.name) : null,
                ]
              }),
          )
        : pending(h, r),
    ),
    editor(h, url),
  )
}
