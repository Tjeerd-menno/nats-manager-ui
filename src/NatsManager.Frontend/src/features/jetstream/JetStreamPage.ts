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
  query,
  refresh,
  save,
  type H,
} from '../../model'
import {
  btn,
  choice,
  facts,
  field,
  fresh,
  link,
  listing,
  modal,
  pager,
  pages,
  pending,
  table,
  title,
} from '../../controls'
import { mapLink, pin } from '../search/SearchPage'
import { apiClient } from '../../api/client'
import type { PaginatedResult } from '../../api/types'
import { formatDateTime, formatBytes } from '../../shared/formatting'
import { confirm, confirmation, remove } from '../../shared/confirmation'
import {
  validateNatsName,
  validateNatsSubject,
  validateOptionalNatsSubject,
  validateInteger,
  validateUnlimitedInteger,
} from '../../shared/validation'
import type { StreamListItem, StreamDetail, StreamMessageItem, ConsumerInfo } from './types'
import { maskCredentials } from '../../shared/maskCredentials'
import { status } from '../../ui'
const root = '/jetstream/streams'
function editor(h: H, url: string) {
  const v = d()
  if (app.dialog === 'Add Consumer') {
    return modal(
      h,
      [
        field(h, 'name', 'Name'),
        field(h, 'description', 'Description'),
        choice(h, 'deliverPolicy', 'Deliver Policy', ['All', 'Last', 'New', 'LastPerSubject']),
        choice(h, 'ackPolicy', 'Ack Policy', ['Explicit', 'None', 'All']),
        field(h, 'filterSubject', 'Filter Subject'),
        field(h, 'maxDeliver', 'Max Deliver', '', 'number'),
      ],
      'Create',
      () => {
        const err =
          validateNatsName(v.name ?? '', 'Consumer name') ||
          validateOptionalNatsSubject(v.filterSubject ?? '') ||
          validateUnlimitedInteger(v.maxDeliver, 'Max Deliver', 1)
        if (err) return fail(err)
        void save(
          () =>
            apiClient.post(url + '/consumers', {
              name: v.name,
              description: v.description,
              deliverPolicy: v.deliverPolicy || 'All',
              ackPolicy: v.ackPolicy || 'Explicit',
              filterSubject: v.filterSubject || undefined,
              maxDeliver: +v.maxDeliver,
            }),
          'Consumer created',
        )
      },
    )
  }
  const edit = app.dialog === 'Update Stream'
  if (!edit && app.dialog !== 'Create Stream') return confirmation(h)
  const subjects = (v.subjects ?? '').split(',').filter(Boolean)
  return modal(
    h,
    [
      field(h, 'name', 'Name', '', 'text', edit),
      field(h, 'description', 'Description'),
      field(h, 'subject', 'Subjects', 'Type a subject and press Enter').on('keydown', (e) =>
        e.key === 'Enter'
          ? act(() => {
              if (d().subject) {
                d().subjects = [...new Set([...subjects, d().subject.trim()])].join(',')
                d().subject = ''
              }
            })
          : undefined,
      ),
      h.div
        .class('tools')
        .children(
          ...subjects.map((s) => btn(h, s + ' ×', () => (v.subjects = subjects.filter((x) => x !== s).join(',')))),
        ),
      edit ? null : choice(h, 'retentionPolicy', 'Retention Policy', ['Limits', 'Interest', 'WorkQueue']),
      edit ? null : choice(h, 'storageType', 'Storage Type', ['File', 'Memory']),
      edit ? null : choice(h, 'discardPolicy', 'Discard Policy', ['Old', 'New']),
      field(h, 'maxMessages', 'Max Messages', '', 'number'),
      field(h, 'maxBytes', 'Max Bytes', '', 'number'),
      field(h, 'replicas', 'Replicas', '', 'number'),
      h.small.children('Use −1 for unlimited messages or bytes.'),
    ],
    edit ? 'Update' : 'Create',
    () => {
      const list = [
        ...new Set([...subjects, ...(v.subject?.split(',') ?? [])].map((s) => s.trim()).filter(Boolean)),
      ]
      const err =
        validateNatsName(v.name ?? '', 'Stream name') ||
        (!list.length
          ? 'At least one subject is required'
          : list.map((s) => validateNatsSubject(s)).find(Boolean)) ||
        validateUnlimitedInteger(v.maxMessages, 'Max Messages', 1) ||
        validateUnlimitedInteger(v.maxBytes, 'Max Bytes', 1) ||
        validateInteger(v.replicas, 'Replicas', 1, 5)
      if (err) return fail(err)
      const body = {
        description: v.description,
        subjects: list,
        maxMessages: +v.maxMessages,
        maxBytes: +v.maxBytes,
        replicas: +v.replicas,
      }
      void save<unknown>(
        () =>
          edit
            ? apiClient.put(url, body)
            : apiClient.post(url, {
                ...body,
                name: v.name,
                retentionPolicy: v.retentionPolicy || 'Limits',
                storageType: v.storageType || 'File',
                discardPolicy: v.discardPolicy || 'Old',
              }),
        edit ? 'Stream updated' : 'Stream created',
      )
    },
  )
}
function messages(h: H, url: string) {
  const v = d(),
    path = url + '/messages',
    r = get<StreamMessageItem[]>(path + query({ startSequence: v.start, count: v.count || 25 }))
  return h.section.class('panel inset stack').children(
    h.h2.children('Message browser'),
    h.div.class('tools').children(
      field(h, 'sequence', 'Start sequence', '', 'number'),
      field(h, 'limit', 'Count', '25', 'number'),
      btn(h, 'Browse', () => {
        const err =
          (v.sequence && validateInteger(v.sequence, 'Start sequence', 1)) ||
          validateInteger(v.limit || 25, 'Count', 1, 100)
        if (err) return fail(err)
        v.start = v.sequence
        v.count = v.limit
        refresh(path)
        app.error = ''
      }),
    ),
    r.data
      ? table(
          h,
          ['Sequence', 'Subject', 'Time', 'Size', 'Payload'],
          r.data.map((m) => [
            m.sequence,
            m.subject,
            formatDateTime(m.timestamp),
            formatBytes(m.size),
            h.details.children(
              h.summary.children(maskCredentials(m.data ?? '').slice(0, 42) || '(empty)'),
              h.pre.children(maskCredentials(m.data ?? '')),
              h.pre.children(maskCredentials(JSON.stringify(m.headers ?? {}, null, 2))),
            ),
          ]),
          'No messages',
        )
      : pending(h, r),
  )
}
export default function jetstream(h: H) {
  const params = new URLSearchParams(location.search)
  params.delete('environmentId')
  const list = root + (params.size ? '?' + params : '')
  params.set('environmentId', app.env)
  const [, section, name, , consumer] = pathParts(),
    path = root + (name ? '/' + enc(name) : ''),
    url = envApi() + path,
    write = operate(),
    consumers = section === 'consumers'
  if (!name) {
    const res = get<PaginatedResult<StreamListItem>>(
      url + query({ ...pages(), pageSize: 25, ...(consumers ? { sortBy: 'consumers', sortOrder: 'desc' } : {}) }),
    )
    return h.div.children(
      title(
        h,
        consumers ? 'Consumers' : 'JetStream Streams',
        write
          ? btn(
              h,
              'Create Stream',
              () => openDialog('Create Stream', { maxMessages: -1, maxBytes: -1, replicas: 1 }),
              true,
            )
          : null,
      ),
      listing(
        h,
        'streams',
        res.data
          ? h.div.children(
              table(
                h,
                ['Name', 'Subjects', 'Messages', 'Size', 'Consumers', 'Retention', 'Storage', 'Created'],
                res.data.items.map((s) => [
                  link(h, s.name, root + '/' + enc(s.name) + '?' + params + (consumers ? '#consumers' : '')),
                  s.subjects.join(', '),
                  s.messages,
                  formatBytes(s.bytes),
                  s.consumerCount,
                  s.retentionPolicy,
                  s.storageType,
                  formatDateTime(s.created),
                ]),
                'No streams found',
              ),
              pager(h, res.data),
            )
          : pending(h, res),
        fresh(h, res),
      ),
      editor(h, url),
    )
  }
  const child = path + '/consumers/'
  if (consumer) {
    const item = envApi() + child + enc(consumer),
      r = get<ConsumerInfo>(item),
      c = r.data
    if (!c) return pending(h, r)
    return h.div
      .class('stack')
      .children(
        link(h, name, path + '?' + params),
        title(
          h,
          c.name,
          pin(h, 'Consumer', name + '/' + consumer),
          mapLink(h, 'Consumer', name + '/' + consumer),
          write ? btn(h, 'Delete', () => confirm('Consumer', consumer, item, path)) : null,
        ),
        status(h, c.isHealthy ? 'Healthy' : 'Unhealthy', !c.isHealthy),
        h.p.children(c.description),
        fresh(h, r),
        facts(h, {
          Stream: name,
          Filter: c.filterSubject,
          Delivery: c.deliverPolicy,
          Acknowledgement: c.ackPolicy,
          Pending: c.numPending,
          'Ack pending': c.numAckPending,
          Redelivered: c.numRedelivered,
          Delivered: c.state?.delivered,
          'Ack floor': c.state?.ackFloor,
          Created: formatDateTime(c.created),
        }),
        confirmation(h),
      )
  }
  const res = get<StreamDetail>(url)
  if (!res.data) return pending(h, res)
  const { info: s, config: c, consumers: rows } = res.data
  return h.div.class('stack').children(
    link(h, 'JetStream Streams', list),
    title(
      h,
      name,
      pin(h, 'Stream', name),
      mapLink(h, 'Stream', name),
      write ? btn(h, 'Edit', () => openDialog('Update Stream', { ...c, subjects: c.subjects.join(',') })) : null,
      write && !c.denyPurge ? btn(h, 'Purge', () => confirm('Stream', name, url, '', true)) : null,
      write ? btn(h, 'Delete', () => confirm('Stream', name, url, list)) : null,
    ),
    fresh(h, res),
    h.p.children(c.description),
    facts(h, {
      Messages: s.messages,
      Size: formatBytes(s.bytes),
      Consumers: s.consumerCount,
      Subjects: s.subjects.join(', '),
      Storage: c.storageType,
      Retention: c.retentionPolicy,
      Replicas: c.replicas,
    }),
    h.details
      .class('panel inset')
      .children(
        h.summary.children('Configuration and sequence'),
        facts(h, {
          'Max messages': c.maxMessages,
          'Max bytes': c.maxBytes,
          'Max message size': c.maxMsgSize,
          'Max age': c.maxAge,
          Discard: c.discardPolicy,
          'Deny delete': c.denyDelete,
          'Deny purge': c.denyPurge,
          Rollup: c.allowRollup,
          Created: formatDateTime(s.created),
          First: s.state?.firstSeq,
          Last: s.state?.lastSeq,
          'First message': formatDateTime(s.state?.firstTimestamp),
          'Last message': formatDateTime(s.state?.lastTimestamp),
        }),
      ),
    h.section
      .class('panel listing')
      .attr('id', 'consumers')
      .children(
        h.div
          .class('between listhead')
          .children(
            h.h2.children('Stream consumers'),
            write ? btn(h, 'Add Consumer', () => openDialog('Add Consumer', { maxDeliver: -1 }), true) : null,
          ),
        table(
          h,
          ['Consumer', 'Status', 'Filter', 'Ack pending', 'Pending', 'Redelivered', ''],
          rows.map((r) => [
            link(h, r.name, child + enc(r.name) + '?' + params),
            status(h, r.isHealthy ? 'Healthy' : 'Unhealthy', !r.isHealthy),
            r.filterSubject,
            r.numAckPending,
            r.numPending,
            r.numRedelivered,
            write ? remove(h, 'Consumer', r.name, envApi() + child + enc(r.name), 'Delete ' + r.name) : null,
          ]),
          'No consumers',
        ),
      ),
    write ? messages(h, url) : null,
    editor(h, url),
  )
}
