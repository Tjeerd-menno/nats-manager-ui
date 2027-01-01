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
  redraw,
  refresh,
  save,
  type H,
} from '../../model'
import { btn, facts, field, modal, pending, table, title } from '../../controls'
import { mapLink } from '../search/SearchPage'
import { apiClient } from '../../api/client'
import { formatDateTime, formatBytes } from '../../shared/formatting'
import { maskCredentials, maskCredentialsPrefix } from '../../shared/maskCredentials'
import { validateNatsSubject, validateOptionalNatsSubject } from '../../shared/validation'
import type { NatsServerInfo, NatsSubjectInfo, NatsLiveMessage } from './types'
import { status } from '../../ui'

function publish(h: H, url: string, max: number) {
  const v = d(),
    format = v.format || 'PlainText',
    payload = v.payload ?? '',
    subject = v.subject ?? ''
  const bytes = format === 'HexBytes' ? payload.length / 2 : new TextEncoder().encode(payload).length
  const entries = Array.from({ length: +v.count || 0 }, (_, i) => i)
    .filter((i) => !v['removed' + i])
    .map((i) => ({ i, key: v['key' + i]?.trim() || '', value: v['value' + i] || '' }))
  const env = app.environments.find((e) => e.id === app.env)
  let error = validateNatsSubject(subject) || validateOptionalNatsSubject(v.replyTo || '', 'Reply-To')
  if (format === 'Json' && payload)
    try {
      JSON.parse(payload)
    } catch {
      error = 'Invalid JSON payload'
    }
  if (format === 'HexBytes' && !/^([0-9a-f]{2})*$/i.test(payload)) error = 'Invalid hex bytes'
  if (bytes > max) error = 'Payload exceeds the server limit'
  if (
    entries.some((e) => !e.key || /[\r\n]/.test(e.key + e.value)) ||
    new Set(entries.map((e) => e.key.toLowerCase())).size !== entries.length
  )
    error = 'Provide unique header names and single-line values.'
  return modal(
    h,
    [
      field(h, 'subject', 'Subject', 'e.g. orders.created'),
      h.div.class('switch').children(
        ...['PlainText', 'Json', 'HexBytes'].map((f, i) =>
          h.button
            .attr('aria-pressed', format === f ? 'true' : 'false')
            .on(
              'click',
              act(() => (v.format = f)),
            )
            .children(['Plain text', 'JSON', 'Hex Bytes'][i]),
        ),
      ),
      field(h, 'payload', 'Payload', '', 'area'),
      h.small.children(bytes + ' of ' + max + ' bytes'),
      field(h, 'replyTo', 'Reply-To (optional)'),
      ...entries.map(({ i }) =>
        h.div.class('tools').children(
          field(h, 'key' + i, 'Header', 'Key'),
          field(h, 'value' + i, 'Header value', 'Value'),
          btn(h, 'Remove', () => (v['removed' + i] = 'yes')),
        ),
      ),
      btn(h, 'Add Header', () => (v.count = String((+v.count || 0) + 1))),
      h.p.children(
        'Publish to ',
        subject || 'a subject',
        ' in ',
        env?.name ?? app.env,
        env?.isProduction && env.name.toLowerCase() !== 'production' ? ' (production)' : '',
        '. Subscribers may change live data.',
      ),
      error && subject ? h.small.class('warning').children(error) : null,
    ],
    'Publish live message',
    () => {
      if (!error)
        void save(
          () =>
            apiClient.post(url + '/publish', {
              subject,
              payload: payload || undefined,
              payloadFormat: format,
              replyTo: v.replyTo || undefined,
              headers: Object.fromEntries(entries.map((e) => [e.key, e.value])),
            }),
          'Message published successfully',
          () => {
            app.publishDraft = {}
            if (location.hash === '#publish')
              history.replaceState(history.state, '', location.pathname + location.search)
          },
        )
    },
    !!error,
  )
}
function payload(m: NatsLiveMessage, preview = false) {
  try {
    const raw = atob(preview ? m.payloadBase64.slice(0, 512) : m.payloadBase64)
    if (m.isBinary)
      return (
        'Binary · ' +
        formatBytes(m.payloadSize) +
        ' · ' +
        Array.from(raw, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' ')
      )
    const text = new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))
    if (!preview) return maskCredentials(text)
    const prefix = maskCredentialsPrefix(text, 80, raw.length < m.payloadSize ? () => payload(m) : undefined)
    return prefix.text + (prefix.truncated ? '…' : '')
  } catch {
    return 'Invalid payload'
  }
}
function session(url: string) {
  let source: EventSource | undefined,
    state = 'Not subscribed',
    paused = false,
    cap = 200,
    pattern = '',
    filter = ''
  const decoded = new WeakMap<NatsLiveMessage, string>()
  const expanded = new WeakSet<NatsLiveMessage>()
  const structured = new WeakSet<NatsLiveMessage>()
  const messages: NatsLiveMessage[] = [],
    buffer: NatsLiveMessage[] = []
  function stop() {
    source?.close()
    source = undefined
    state = 'Not subscribed'
    paused = false
    buffer.length = 0
  }
  function subscribe() {
    const error = validateNatsSubject(pattern)
    if (error) return fail(error)
    stop()
    state = 'Connecting'
    messages.length = 0
    const es = new EventSource('/api' + url + '/stream?subject=' + enc(pattern))
    source = es
    es.onopen = () => {
      if (source === es) {
        state = 'Connected'
        refresh(url + '/subjects')
        redraw()
      }
    }
    es.onerror = () => {
      if (source !== es) return
      if (es.readyState === EventSource.CLOSED) {
        stop()
        state = 'Closed'
      } else state = 'Reconnecting'
      redraw()
    }
    es.onmessage = (e) => {
      if (es !== source) return
      try {
        const msg: NatsLiveMessage = JSON.parse(e.data)
        if (typeof msg.payloadBase64 !== 'string' || typeof msg.subject !== 'string') return
        const target = paused ? buffer : messages
        target.unshift(msg)
        target.splice(cap)
        redraw()
      } catch {
        return
      }
    }
  }
  const timer = setInterval(() => {
    if (!document.hidden) {
      refresh(url + '/subjects')
      redraw()
    }
  }, 10000)
  app.onLeave = () => {
    stop()
    clearInterval(timer)
  }
  if (location.hash === '#publish' && operate()) openDialog('Publish Message')
  if (location.hash === '#live') requestAnimationFrame(() => document.getElementById('live')?.scrollIntoView())
  return (h: H) => {
    const subjects = get<NatsSubjectInfo[]>(url + '/subjects')
    return h.div.class('stack').children(
      h.section
        .class('panel inset stack')
        .attr('id', 'live')
        .children(
          h.div.class('between').children(h.h2.children('Live messages'), status(h, state, state !== 'Connected')),
          h.div.class('tools').children(
            h.input
              .class('field')
              .attrs({
                'aria-label': 'Subject pattern',
                placeholder: 'Subject pattern',
                disabled: source ? '' : undefined,
              })
              .value(pattern)
              .on('input', (e) => act(() => (pattern = e.value))),
            btn(h, source ? 'Unsubscribe' : 'Subscribe', source ? stop : subscribe, true),
            btn(
              h,
              paused ? 'Resume' : 'Pause',
              () => {
                paused = !paused
                if (!paused) {
                  messages.unshift(...buffer.splice(0))
                  messages.splice(cap)
                }
              },
              false,
              !source,
            ),
            btn(h, 'Clear messages', () => {
              messages.length = buffer.length = 0
            }),
            h.label.children(
              'Message cap ',
              h.input
                .attrs({ type: 'number', min: '100', max: '500', 'aria-label': 'Message cap' })
                .value(String(cap))
                .on('change', (e) =>
                  act(() => {
                    cap = Math.max(100, Math.min(500, Math.floor(+e.value)))
                    messages.splice(cap)
                    buffer.splice(cap)
                  }),
                ),
            ),
            paused ? h.small.children(buffer.length + ' waiting') : null,
          ),
          table(
            h,
            ['Time', 'Subject', 'Payload Preview', 'Size'],
            messages.map((m) => {
              const text = decoded.get(m) ?? payload(m, true)
              decoded.set(m, text)
              const open = expanded.has(m)
              let full = open ? payload(m) : ''
              if (open && structured.has(m)) {
                try {
                  full = JSON.stringify(JSON.parse(full), null, 2)
                } catch {
                  /* Non-JSON payloads stay in their original format. */
                }
              }
              return [
                formatDateTime(m.receivedAt),
                m.subject,
                h.div.children(
                  h.button
                    .class('preview')
                    .attr('aria-expanded', open ? 'true' : 'false')
                    .on(
                      'click',
                      act(() => (open ? expanded.delete(m) : expanded.add(m))),
                    )
                    .children(text.slice(0, 81) || '(empty)'),
                  open
                    ? h.div.children(
                        m.isBinary
                          ? null
                          : btn(h, structured.has(m) ? 'Raw' : 'Format JSON', () =>
                              structured.has(m) ? structured.delete(m) : structured.add(m),
                            ),
                        h.pre.children(full),
                        h.pre.children(
                          maskCredentials(JSON.stringify({ replyTo: m.replyTo, headers: m.headers }, null, 2)),
                        ),
                      )
                    : null,
                ),
                formatBytes(m.payloadSize),
              ]
            }),
            'Waiting for messages…',
          ),
        ),
      h.section.class('panel inset stack').children(
        h.div.class('between').children(
          h.h2.children('Active subjects'),
          h.input
            .class('field')
            .attrs({ placeholder: 'Filter subjects', 'aria-label': 'Filter subjects' })
            .value(filter)
            .on('input', (e) => act(() => (filter = e.value))),
        ),
        subjects.subjectsSource === 'unavailable'
          ? h.p.children('Subject monitoring unavailable')
          : subjects.data
            ? table(
                h,
                ['Subject', 'Subscriptions', ''],
                subjects.data
                  .filter((s) => s.subject.includes(filter))
                  .map((s) => [
                    s.subject,
                    s.subscriptions,
                    h.div.class('tools').children(
                      btn(h, 'Use', () => (pattern = s.subject), false, !!source),
                      mapLink(h, 'Subject', s.subject),
                    ),
                  ]),
                filter ? 'No subjects match your filter' : 'No active subjects',
              )
            : pending(h, subjects),
      ),
    )
  }
}
let live: ReturnType<typeof session>
export default function core(h: H) {
  const url = envApi() + '/core-nats',
    res = get<NatsServerInfo>(url + '/status'),
    s = res.data
  if (!s) return pending(h, res)
  if (!app.onLeave) live = session(url)
  return h.div.class('stack').children(
    title(
      h,
      'Core NATS',
      mapLink(h, 'Server', s.serverId),
      btn(h, 'Refresh', () => refresh(url)),
      operate() ? btn(h, 'Publish Message', () => openDialog('Publish Message', app.publishDraft), true) : null,
    ),
    facts(h, {
      Server: s.serverName || s.serverId,
      Version: s.version,
      Address: s.host + ':' + s.port,
      Connections: s.connections,
      JetStream: s.jetStreamEnabled ? 'Enabled' : 'Disabled',
      Uptime: s.uptime,
      'Max payload': formatBytes(s.maxPayload),
      'Inbound messages': s.inMsgs,
      'Outbound messages': s.outMsgs,
      'Bytes in': formatBytes(s.inBytes),
      'Bytes out': formatBytes(s.outBytes),
    }),
    live(h),
    app.dialog === 'Publish Message' ? publish(h, url, s.maxPayload) : null,
  )
}
