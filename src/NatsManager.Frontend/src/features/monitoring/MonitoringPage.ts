import { HubConnectionBuilder, HubConnectionState } from '@microsoft/signalr'
import { act, app, d, envApi, get, go, pathParts, redraw, refresh, type H } from '../../model'
import { action, btn, facts, link, listing, pending, table, title } from '../../controls'
import { chart, watch } from '../dashboard/DashboardPage'
import { mapLink } from '../search/SearchPage'
import { formatDateTime, formatBytes } from '../../shared/formatting'
import { status } from '../../ui'
import type { ClusterObservation } from './cluster-observability/types'
import type { MonitoringHistoryResult, MonitoringSnapshot } from './types'

import { graphControls } from '../../shared/graph'
function topology(h: H, c: ClusterObservation, name: (id: string) => string) {
  const nodes = [
    ...new Set([
      ...c.servers.map((s) => s.serverId),
      ...c.topology.flatMap((r) => [r.sourceNodeId, r.targetNodeId]),
    ]),
  ]
  if (!nodes.length) return null
  const radius = Math.max(150, Math.ceil((nodes.length * 180) / (2 * Math.PI)))
  const width = radius * 2 + 200,
    height = radius * 2 + 100
  const zoom = Number(d().zoom || Math.min(1, (window.innerWidth - 65) / width))
  const coords = new Map(
    nodes.map((id, i) => {
      const angle = (i * 2 * Math.PI) / nodes.length
      return [
        id,
        {
          x: width / 2 + (nodes.length > 1 ? radius * Math.cos(angle) : 0),
          y: height / 2 + radius * Math.sin(angle),
        },
      ] as const
    }),
  )
  return h.div.children(
    h.div.class('mapbar').children(
      h.strong.children(nodes.length + ' servers · ' + c.topology.length + ' links'),
      graphControls(h, coords, width, height, zoom, (n) => (d().zoom = String(n))),
    ),
    h.div.class('mapscroll').children(
      h.svg
        .attrs({
          viewBox: '0 0 ' + width + ' ' + height,
          width: String(width * zoom),
          height: String(height * zoom),
          'aria-label': 'Cluster topology',
        })
        .children(
          ...c.topology.map((r) => {
            const a = coords.get(r.sourceNodeId)!,
              b = coords.get(r.targetNodeId)!
            return h.line.attrs({
              x1: String(a.x),
              y1: String(a.y),
              x2: String(b.x),
              y2: String(b.y),
              stroke: r.status === 'Healthy' ? '#9983ee' : '#f7bd66',
              'stroke-width': '2',
              'stroke-dasharray': r.freshness === 'Live' ? 'none' : '6 5',
            })
          }),
          ...nodes.map((id) => {
            const p = coords.get(id)!,
              label = name(id)
            const select = act(() => (d().server = id))
            const s = c.servers.find((s) => s.serverId === id)
            return h.g
              .attrs({
                role: 'button',
                tabindex: '0',
                'aria-label': label,
                transform: 'translate(' + p.x + ' ' + p.y + ')',
                cursor: 'pointer',
              })
              .on('click', select)
              .on('keydown', (e) => (e.key === 'Enter' || e.key === ' ' ? select : undefined))
              .children(
                h.rect.attrs({
                  x: '-80',
                  y: '-28',
                  width: '160',
                  height: '56',
                  rx: '10',
                  fill: '#21242f',
                  stroke: id === d().server ? '#b3a5ff' : '#586184',
                  'stroke-width': '2',
                }),
                h.svgText
                  .attrs({ x: '-65', y: '-3', fill: '#fafaff', 'font-size': '14' })
                  .children(label.length > 16 ? label.slice(0, 15) + '…' : label),
                h.svgText
                  .attrs({
                    x: '-65',
                    y: '16',
                    fill: s?.status === 'Healthy' ? '#51d8b1' : '#f7bd66',
                    'font-size': '12',
                  })
                  .children(s?.status || 'Peer'),
              )
          }),
        ),
    ),
  )
}
function cluster(h: H) {
  const url = envApi() + '/monitoring/cluster/overview',
    res = get<ClusterObservation>(url),
    c = res.data
  watch(15000, url)
  if (!c) return pending(h, res)
  if (c.freshness === 'Unavailable' || c.status === 'Unavailable')
    return h.div
      .class('stack')
      .children(title(h, 'Cluster overview'), pending(h, { error: 'Cluster monitoring unavailable.' }))
  const order = ['Healthy', 'Warning', 'Stale', 'Unavailable', 'Unknown']
  const servers = c.servers
    .slice()
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.serverId.localeCompare(b.serverId))
    .filter((s) =>
      [s.serverName, s.serverId, s.clusterName, s.status]
        .join(' ')
        .toLowerCase()
        .includes(app.search.toLowerCase()),
    )
  const selected = c.servers.find((s) => s.serverId === d().server)
  const name = (id: string) => c.servers.find((s) => s.serverId === id)?.serverName || id
  return h.div.class('stack').children(
    title(
      h,
      'Cluster overview',
      link(h, 'Monitoring', '/monitoring'),
      btn(h, 'Refresh', () => refresh(url)),
    ),
    facts(h, {
      Health: c.status,
      Freshness: c.freshness,
      Servers: c.serverCount,
      Degraded: c.degradedServerCount,
      Connections: c.connectionCount,
      'In msg/s': c.inMsgsPerSecond,
      'Out msg/s': c.outMsgsPerSecond,
      JetStream: c.jetStreamAvailable,
      Observed: formatDateTime(c.observedAt),
    }),
    ...c.warnings.map((w) =>
      h.p
        .class('notice')
        .children(
          w.severity,
          ' · ',
          w.message,
          w.serverId ? ' · ' + name(w.serverId) : '',
          w.metricName ? ' · ' + w.metricName + ' ' + w.currentValue + ' / ' + w.thresholdValue : '',
        ),
    ),
    listing(
      h,
      'servers',
      table(
        h,
        ['Server', 'Cluster', 'Version', 'Status', 'Freshness', 'Connections', 'Slow consumers', 'Observed', ''],
        servers.map((s) => [
          action(h, name(s.serverId), () => (d().server = s.serverId)),
          s.clusterName,
          s.version,
          status(h, s.status, s.status !== 'Healthy'),
          s.freshness,
          s.connections,
          s.slowConsumers,
          formatDateTime(s.lastObservedAt),
          mapLink(h, 'Server', s.serverId),
        ]),
      ),
    ),
    selected ? facts(h, { ...selected }) : null,
    h.section.class('panel inset stack').children(
      h.h2.children('Topology'),
      topology(h, c, name),
      h.div.class('topology').children(
        ...c.topology.map((r) =>
          h.div.class('tools').children(
            btn(h, name(r.sourceNodeId), () => (d().server = r.sourceNodeId)),
            h.small.children(
              r.type,
              r.direction === 'Bidirectional' ? ' ↔ ' : r.direction === 'Inbound' ? ' ← ' : ' → ',
            ),
            btn(h, name(r.targetNodeId), () => (d().server = r.targetNodeId)),
            status(h, r.status, r.status !== 'Healthy'),
            h.small.children(
              r.safeLabel,
              ' · ',
              r.sourceEndpoint,
              ' · ',
              r.freshness,
              ' · ',
              formatDateTime(r.observedAt),
            ),
          ),
        ),
      ),
      !c.topology.length ? h.small.children('No observed links') : null,
    ),
  )
}
let stream: { state: string; samples: MonitoringSnapshot[] }
function connect(env: string, history: MonitoringSnapshot[]) {
  const active = {
    state: 'Connecting',
    samples: history
      .filter((s) => s.environmentId === env)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .slice(0, 120),
  }
  stream = active
  const hub = new HubConnectionBuilder()
    .withUrl('/hubs/monitoring', { withCredentials: true })
    .withAutomaticReconnect()
    .build()
  let disposed = false
  const update = (s: string) => {
    if (!disposed) {
      active.state = s
      redraw()
    }
  }
  async function subscribe() {
    if (disposed) return
    try {
      await hub.invoke('SubscribeToEnvironment', env)
      update('Connected')
    } catch {
      update('Subscription failed')
    }
  }
  hub.onreconnecting(() => update('Reconnecting'))
  hub.onreconnected(subscribe)
  hub.onclose(() => update('Disconnected'))
  hub.on('ReceiveMonitoringSnapshot', (s: MonitoringSnapshot) => {
    if (!disposed && s.environmentId === env) {
      active.samples = [s, ...active.samples.filter((x) => x.timestamp !== s.timestamp)]
        .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
        .slice(0, 120)
      redraw()
    }
  })
  void hub.start().then(subscribe, () => update('Disconnected'))
  app.onLeave = () => {
    disposed = true
    const stop = () => hub.stop().catch(() => {})
    if (hub.state === HubConnectionState.Connected)
      void hub.invoke('UnsubscribeFromEnvironment', env).then(stop, stop)
    else void stop()
  }
}
export default function monitoring(h: H) {
  if (pathParts()[0] === 'environments') return cluster(h)
  const heading = title(
    h,
    'Monitoring',
    app.env ? link(h, 'Cluster overview', envApi() + '/monitoring/cluster') : null,
    app.env ? btn(h, 'Reconnect', () => go('/monitoring', app.env, true)) : null,
  )
  if (!app.env)
    return h.div.children(heading, h.p.class('empty').children('Select an environment to view monitoring data'))
  const history = get<MonitoringHistoryResult>(envApi() + '/monitoring/metrics/history')
  if (!history.data && (!history.error || [400, 404].includes(history.code ?? 0)))
    return h.div.children(
      heading,
      history.code === 400
        ? link(h, 'Configure a monitoring URL in Environments', '/environments')
        : pending(h, history),
    )
  if (!app.onLeave) connect(app.env, history.data?.snapshots ?? [])
  const s = stream.samples[0],
    m = s?.server
  return h.div.class('stack').children(
    heading,
    status(h, stream.state, stream.state !== 'Connected'),
    history.error ? h.small.children(history.error) : null,
    chart(h, stream.samples, 'Waiting for monitoring samples', true),
    s
      ? facts(h, {
          Status: s.status,
          Health: s.healthStatus,
          Observed: formatDateTime(s.timestamp),
          Version: m?.version,
          Connections: m?.connections,
          Total: m?.totalConnections,
          Maximum: m?.maxConnections,
          Memory: m ? formatBytes(m.memoryBytes) : null,
          'Uptime (s)': m?.uptimeSeconds,
          'Messages in': m?.inMsgsTotal,
          'Messages out': m?.outMsgsTotal,
          'Bytes in': m?.inBytesTotal,
          'Bytes out': m?.outBytesTotal,
        })
      : null,
    s?.jetStream
      ? facts(h, {
          Streams: s.jetStream.streamCount,
          Consumers: s.jetStream.consumerCount,
          Messages: s.jetStream.totalMessages,
          Size: formatBytes(s.jetStream.totalBytes),
        })
      : null,
  )
}
