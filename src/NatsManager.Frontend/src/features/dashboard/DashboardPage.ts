import { ArrowDownLeft, ArrowUpRight, RefreshCw, Server, ExternalLink } from 'lucide'
import { app, act, envApi, enc, get, go, operate, redraw, refresh, scopedLink, type H } from '../../model'
import { btn, facts, link, pending, table, title } from '../../controls'
import { icon, iconButton, status } from '../../ui'
import { formatBytes, formatDateTime } from '../../shared/formatting'
import type { ClusterObservation } from '../monitoring/cluster-observability/types'
import type { MonitoringHistoryResult, MonitoringSnapshot } from '../monitoring/types'
import type { DashboardSummary } from './types'
import type { StreamListItem } from '../jetstream/types'
import type { PaginatedResult } from '../../api/types'

export function watch(ms: number, prefix: string) {
  if (app.onLeave) return
  const timer = setInterval(() => {
    if (!document.hidden && !app.dialog) {
      refresh(prefix)
      redraw()
    }
  }, ms)
  app.onLeave = () => clearInterval(timer)
}
let unit = 'Messages',
  limit = 120,
  cursor = -1
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
export function chart(
  h: H,
  snapshots: MonitoringSnapshot[],
  message = 'Waiting for monitoring samples',
  monitor = false,
) {
  const points = snapshots
    .slice()
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
    .slice(-limit)
  const options = monitor ? ['Messages', 'Bytes', 'Connections', 'Memory'] : ['Messages', 'Bytes']
  const metric = options.includes(unit) ? unit : options[0]
  const data = points.map(({ status, server: s }) =>
    status === 'Unavailable' || !s
      ? []
      : metric === 'Messages'
        ? [s.inMsgsPerSec, s.outMsgsPerSec]
        : metric === 'Bytes'
          ? [s.inBytesPerSec, s.outBytesPerSec]
          : [metric === 'Memory' ? s.memoryBytes : s.connections],
  )
  const series = metric === 'Memory' || metric === 'Connections' ? [metric] : ['Inbound', 'Outbound']
  const max = Math.max(4, Math.ceil(Math.max(0, ...data.flat()) / 4) * 4)
  const end = points.length - 1,
    at = cursor < 0 || cursor > end ? end : cursor
  const x = (i: number) => (900 * i) / Math.max(1, end)
  const set = (pos: number) =>
    act(() => {
      cursor = pos
    })
  const move = ({ x }: { x: number }) => {
    const rect = document.getElementById('plot')!.getBoundingClientRect()
    return set(Math.max(0, Math.min(end, Math.round(((x - rect.left) * end) / rect.width))))
  }
  const traces = series.map((_, j) => {
    let line = '',
      area = '',
      start = 0
    data.forEach((v, i) => {
      if (!v.length) return
      const first = !data[i - 1]?.length
      if (first) start = x(i)
      const part = (first ? 'M' : 'L') + x(i) + ' ' + (200 - (200 * v[j]) / max)
      line += part
      area += part
      if (!data[i + 1]?.length) area += 'L' + x(i) + ' 200L' + start + ' 200Z'
    })
    const id = 'trace' + j
    return h.g
      .attr('class', id)
      .children(
        h.defs.children(
          h.linearGradient
            .attrs({ id, x1: '0', x2: '0', y1: '0', y2: '1' })
            .children(
              ...['0.26', '0.01'].map((a, i) =>
                h.stop.attrs({ offset: String(i), 'stop-color': 'currentColor', 'stop-opacity': a }),
              ),
            ),
        ),
        h.path.attrs({ d: area, fill: 'url(#' + id + ')' }),
        h.path.attrs({
          d: line,
          stroke: 'currentColor',
          fill: 'none',
          'stroke-width': '2',
          'vector-effect': 'non-scaling-stroke',
        }),
      )
  })
  const time = (i: number) => new Date(points[i].timestamp).toLocaleTimeString()
  return h.section.class('panel traffic').children(
    h.div.class('between').children(
      h.h2.children('Traffic'),
      h.div.class('switch').children(
        ...options.map((label) =>
          h.button
            .attr('aria-pressed', metric === label ? 'true' : 'false')
            .on(
              'click',
              act(() => (unit = label)),
            )
            .children(label),
        ),
      ),
    ),
    at < 0
      ? h.p.class('empty').children(message)
      : h.div
          .class('rates')
          .children(
            ...series.map((s, j) =>
              h.div.children(
                h.span.class('rate-label trace' + j).children(icon(h, j ? ArrowUpRight : ArrowDownLeft), s),
                h.strong.children(
                  data[at].length ? (metric === 'Memory' ? formatBytes(data[at][j]) : fmt(data[at][j])) : '—',
                ),
                h.small.children(metric === 'Bytes' ? 'B/s' : metric === 'Messages' ? 'msg/s' : ''),
              ),
            ),
          ),
    end < 1
      ? null
      : h.div.class('graph').children(
          h.div
            .class('axis')
            .children(
              ...[4, 3, 2, 1, 0].map((n) =>
                h.span.children(((max * n) / 4).toLocaleString(undefined, { notation: 'compact' })),
              ),
            ),
          h.div
            .attrs({
              id: 'plot',
              role: 'slider',
              tabindex: '0',
              'aria-label': 'Traffic over time',
              'aria-valuemin': '0',
              'aria-valuemax': String(end),
              'aria-valuenow': String(at),
              'aria-valuetext': time(at) + ' ' + data[at].join(', '),
            })
            .on('pointermove', move)
            .on('pointerdown', move)
            .on('pointerleave', set(-1))
            .on('blur', set(-1))
            .on('keydown', ({ key }) =>
              key === 'ArrowLeft'
                ? set(Math.max(0, at - 1))
                : key === 'ArrowRight'
                  ? set(Math.min(end, at + 1))
                  : set(-1),
            )
            .children(
              h.svg
                .attrs({ viewBox: '0 0 900 200', preserveAspectRatio: 'none', 'aria-hidden': 'true' })
                .children(
                  ...[0, 50, 100, 150, 200].map((y) =>
                    h.line.attrs({
                      x1: '0',
                      x2: '900',
                      y1: String(y),
                      y2: String(y),
                      stroke: 'var(--grid)',
                      'stroke-dasharray': '3 4',
                      'vector-effect': 'non-scaling-stroke',
                    }),
                  ),
                  ...traces,
                  cursor >= 0
                    ? h.line.attrs({
                        x1: String(x(at)),
                        x2: String(x(at)),
                        y1: '0',
                        y2: '200',
                        stroke: 'currentColor',
                        'stroke-dasharray': '4',
                      })
                    : null,
                ),
              h.div.class('time').children(...[0, 0.5, 1].map((n) => h.span.children(time(Math.round(n * end))))),
            ),
        ),
    h.div.class('between').children(
      h.small.children(at >= 0 ? formatDateTime(points[at].timestamp) : ''),
      h.select
        .attr('aria-label', 'Traffic history')
        .value(String(limit))
        .on('change', (e) => act(() => (limit = +e.value)))
        .children(
          ...[120, 60, 30].map((n) => h.option.attr('value', String(n)).children('Last ' + n + ' samples')),
        ),
    ),
  )
}
export default function dashboard(h: H) {
  const heading = title(
    h,
    'Dashboard',
    iconButton(
      h,
      'Refresh',
      act(() => refresh()),
      RefreshCw,
    ),
    app.env && operate() ? btn(h, 'Publish', () => go('/core-nats#publish'), true) : null,
  )
  if (!app.env)
    return h.div.children(
      heading,
      h.section
        .class('panel blank')
        .children(
          icon(h, Server, 32),
          h.h2.children('Cluster overview'),
          h.p.children('Select an environment to see traffic, health and streams.'),
          link(h, 'Manage environments', '/environments'),
        ),
    )
  const prefix = envApi() + '/monitoring'
  watch(30000, envApi() + '/')
  const summary = get<DashboardSummary>(prefix + '/dashboard'),
    info = summary.data
  const history = get<MonitoringHistoryResult>(prefix + '/metrics/history')
  const health = get<ClusterObservation>(prefix + '/cluster/overview'),
    c = health.data
  const streams = get<PaginatedResult<StreamListItem>>(
    envApi() + '/jetstream/streams?page=1&pageSize=5&sortBy=messages&sortOrder=desc',
  )
  const cluster = envApi() + '/monitoring/cluster'
  const healthLabel = c ? (c.freshness === 'Live' ? c.status : c.freshness) : info?.environment?.connectionStatus
  return h.div.children(
    heading,
    h.div.class('overview').children(
      h.div.class('summary').children(
        chart(
          h,
          history.data?.snapshots ?? [],
          history.code === 400
            ? 'Configure a monitoring URL to see traffic.'
            : history.error || 'Waiting for monitoring samples',
        ),
        h.section.class('panel health').children(
          h.div
            .class('between')
            .children(
              h.h2.children('Cluster health'),
              healthLabel ? status(h, healthLabel, !['Healthy', 'Available'].includes(healthLabel)) : null,
            ),
          c?.servers.length
            ? h.a
                .class('nodes')
                .attr('href', cluster)
                .children(
                  ...c.servers
                    .slice(0, 4)
                    .map((s) =>
                      h.span.children(
                        h.span
                          .class('node')
                          .children(icon(h, Server, 24), h.i.class(s.status !== 'Healthy' && 'offline')),
                        s.serverName || s.serverId.slice(0, 9),
                      ),
                    ),
                )
            : h.p.class('empty').children(health.error || 'No server observations'),
          h.div
            .class('healthrows')
            .children(
              ...Object.entries({
                Servers: c?.serverCount,
                Connections: c?.connectionCount,
                JetStream: c?.jetStreamAvailable == null ? '—' : c.jetStreamAvailable ? 'Available' : 'Unavailable',
                'Last contact': formatDateTime(info?.environment?.lastSuccessfulContact),
              }).map(([k, v]) => h.div.children(k, h.strong.children(String(v ?? '—')))),
            ),
          link(h, 'Inspect cluster', cluster),
        ),
      ),
      info
        ? facts(h, {
            Streams: info.jetStream?.streamCount,
            Consumers: info.jetStream?.consumerCount,
            'Unhealthy consumers': info.jetStream?.unhealthyConsumers,
            Messages: info.jetStream?.totalMessages,
            Storage: formatBytes(info.jetStream?.totalBytes ?? 0),
            'KV buckets': info.keyValue?.bucketCount,
            Keys: info.keyValue?.totalKeys,
          })
        : pending(h, summary),
      ...(info?.alerts ?? []).map((a) =>
        h.p
          .class('notice')
          .children(
            a.severity,
            ' · ',
            a.resourceType,
            ' ',
            a.resourceType === 'Consumer' && a.resourceName.split('/').length === 2
              ? link(
                  h,
                  a.resourceName,
                  scopedLink('/jetstream/streams/' + a.resourceName.split('/').map(enc).join('/consumers/')),
                )
              : a.resourceName,
            ' · ',
            a.message,
          ),
      ),
      h.section.class('panel listing').children(
        h.div.class('listhead between').children(
          h.h2.children('Top streams'),
          h.a
            .class('tools link')
            .attr('href', '/jetstream/streams')
            .children('All streams', icon(h, ExternalLink, 15)),
        ),
        streams.data
          ? table(
              h,
              ['Stream', 'Subjects', 'Messages', 'Size', 'Consumers'],
              streams.data.items.map((s) => [
                link(h, s.name, scopedLink('/jetstream/streams/' + enc(s.name))),
                s.subjects.join(', '),
                fmt(s.messages),
                formatBytes(s.bytes),
                s.consumerCount,
              ]),
              'No streams',
            )
          : pending(h, streams),
      ),
    ),
  )
}
