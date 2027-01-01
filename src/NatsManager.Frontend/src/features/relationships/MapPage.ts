import { graphControls } from '../../shared/graph'
import { app, act, d, envApi, get, go, query, refresh, type H } from '../../model'
import { action, btn, check, choice, field, listing, pending, table, title } from '../../controls'
import { formatDateTime } from '../../shared/formatting'
import { resourceLabels, relationshipLabels } from './labels'
import type { RelationshipMap, ResourceNode } from './types'
import type { StreamListItem } from '../jetstream/types'
import type { PaginatedResult } from '../../api/types'
import { status } from '../../ui'

function filters(h: H, params: URLSearchParams) {
  const v = d()
  const multi = (key: string, name: string, options: Record<string, string>) =>
    h.details.children(
      h.summary.children(name),
      ...Object.entries(options).map(([k, label]) => check(h, key + k, label)),
    )
  const list = (key: string, opts: Record<string, string>) =>
    Object.keys(opts)
      .filter((k) => v[key + k] === 'true')
      .join(',')
  const health = Object.fromEntries(
    ['Healthy', 'Degraded', 'Warning', 'Stale', 'Unavailable', 'Unknown'].map((k) => [k, k]),
  )
  const types = { resourceTypes: resourceLabels, relationshipTypes: relationshipLabels, healthStates: health }
  if (!v.depth) {
    for (const [key, opts] of Object.entries(types))
      for (const k of Object.keys(opts)) v[key + k] = String(params.get(key)?.split(',').includes(k) ?? false)
    for (const [key, val] of params) v[key] = val
  }
  function apply(reset: boolean) {
    const next = new URLSearchParams()
    for (const key of ['resourceId', 'resourceType']) next.set(key, params.get(key)!)
    if (!reset) {
      for (const key of ['depth', 'includeStale', 'includeInferred', 'minimumConfidence', 'maxNodes', 'maxEdges'])
        next.set(key, v[key])
      for (const [key, opts] of Object.entries(types)) {
        const value = list(key, opts)
        if (value) next.set(key, value)
      }
    }
    go(location.pathname + '?' + next)
  }
  return h.details.class('inset').children(
    h.summary.children('Map filters'),
    h.div
      .class('tools')
      .children(
        choice(h, 'depth', 'Depth', ['1', '2', '3']),
        choice(h, 'minimumConfidence', 'Minimum confidence', ['Low', 'Medium', 'High']),
        field(h, 'maxNodes', 'Node limit', '', 'number'),
        field(h, 'maxEdges', 'Edge limit', '', 'number'),
        check(h, 'includeStale', 'Include stale'),
        check(h, 'includeInferred', 'Include inferred'),
      ),
    multi('resourceTypes', 'Resources', resourceLabels),
    multi('relationshipTypes', 'Relationships', relationshipLabels),
    multi('healthStates', 'Health', health),
    h.div.class('tools').children(
      btn(h, 'Apply filters', () => apply(false), true),
      btn(h, 'Clear filters', () => apply(true)),
    ),
  )
}
export function localRoute(route: string | null, environment: string) {
  if (
    !route ||
    !/^\/(jetstream|services|kv|objectstore|core-nats|environments|monitoring|audit)(\/|\?|$)/.test(route) ||
    route.includes('\\')
  )
    return null
  const url = new URL(route, location.origin)
  if (
    url.origin !== location.origin ||
    url.searchParams.getAll('environmentId').length > 1 ||
    url.pathname.split('/')[1] !== route.split(/[/?]/)[1]
  )
    return null
  if (url.pathname.startsWith('/environments/') && url.pathname.split('/')[2] !== environment) return null
  if (url.searchParams.has('environmentId') && url.searchParams.get('environmentId') !== environment) return null
  return url.pathname + url.search + url.hash
}
function diagram(h: H, map: RelationshipMap, selected: ResourceNode) {
  const v = d(),
    zoom = Number(v.zoom || (matchMedia('(max-width:700px)').matches ? 0.62 : 1))
  const nodes = map.nodes.filter((n) => n.environmentId === app.env)
  const focal = nodes.find((n) => n.isFocal) ?? nodes[0]
  const groups = [
    nodes.filter(
      (n) => n !== focal && map.edges.some((e) => e.sourceNodeId === n.nodeId && e.targetNodeId === focal.nodeId),
    ),
    [focal],
  ]
  groups.push(nodes.filter((n) => n !== focal && !groups[0].includes(n)))
  const height = Math.max(410, ...groups.map((g) => g.length * 90 + 40))
  const coords = new Map(
    groups.flatMap((g, i) =>
      g.map((n, j) => [n.nodeId, { x: 115 + i * 245, y: height / 2 + (j - (g.length - 1) / 2) * 90 }] as const),
    ),
  )
  const related = map.edges.filter(
    (e) =>
      e.environmentId === app.env && (e.sourceNodeId === selected.nodeId || e.targetNodeId === selected.nodeId),
  )
  const route = localRoute(selected.detailRoute || (selected.isFocal ? map.focalResource.route : null), app.env)
  const select = (id: string) =>
    act(() => {
      v.selected = id
      v.edge = ''
    })
  return h.div.children(
    h.div.class('mapbar').children(
      h.strong.children(nodes.length + ' resources · ' + map.edges.length + ' relationships'),
      graphControls(h, coords, 720, height, zoom, (n) => (v.zoom = String(n))),
    ),
    h.div.class('maplayout').children(
      h.div.class('mapscroll').children(
        h.svg
          .attrs({
            viewBox: '0 0 720 ' + height,
            width: String(720 * zoom),
            height: String(height * zoom),
            'aria-label': 'Relationship graph',
          })
          .children(
            ...map.edges.map((e) => {
              const a = coords.get(e.sourceNodeId),
                b = coords.get(e.targetNodeId)
              if (!a || !b) return null
              const color = related.includes(e) ? '#b3a5ff' : '#586184'
              return h.path
                .attrs({
                  d:
                    'M' +
                    a.x +
                    ' ' +
                    a.y +
                    ' C' +
                    (a.x === b.x ? a.x + 195 : (a.x + b.x) / 2) +
                    ' ' +
                    a.y +
                    ' ' +
                    (a.x === b.x ? a.x + 195 : (a.x + b.x) / 2) +
                    ' ' +
                    b.y +
                    ' ' +
                    b.x +
                    ' ' +
                    b.y,
                  stroke: v.edge === e.edgeId ? '#51d8b1' : color,
                  fill: 'none',
                  cursor: 'pointer',
                  'stroke-width': v.edge === e.edgeId ? '5' : '3',
                  'stroke-dasharray': e.observationKind === 'Inferred' ? '5 5' : 'none',
                })
                .on(
                  'click',
                  act(() => {
                    v.selected = e.sourceNodeId
                    v.edge = e.edgeId
                  }),
                )
            }),
            ...nodes.map((n) => {
              const { x, y } = coords.get(n.nodeId)!
              const recenter = () =>
                go(
                  location.pathname +
                    query({
                      ...Object.fromEntries(new URLSearchParams(location.search)),
                      resourceType: n.resourceType,
                      resourceId: n.resourceId,
                    }),
                )
              return h.g
                .attrs({
                  role: 'button',
                  tabindex: '0',
                  'aria-label': n.displayName,
                  transform: 'translate(' + x + ' ' + y + ')',
                  cursor: 'pointer',
                })
                .on('click', select(n.nodeId))
                .on('dblclick', act(recenter))
                .on('keydown', (e) => (e.key === 'Enter' || e.key === ' ' ? select(n.nodeId) : undefined))
                .children(
                  h.rect.attrs({
                    x: '-96',
                    y: '-32',
                    rx: '10',
                    width: '192',
                    height: '64',
                    fill: n.isFocal ? '#332952' : '#21242f',
                    stroke: n === selected ? '#bfadff' : '#4c5063',
                    'stroke-width': '2',
                  }),
                  h.svgText
                    .attrs({ x: '-80', y: '-8', fill: '#b3a5ff', 'font-size': '12' })
                    .children(resourceLabels[n.resourceType]),
                  h.svgText
                    .attrs({ x: '-80', y: '15', fill: '#fafaff', 'font-size': '14' })
                    .children(n.displayName.length > 19 ? n.displayName.slice(0, 18) + '…' : n.displayName),
                )
            }),
          ),
      ),
      h.section.class('inspector stack').children(
        h.small.children(resourceLabels[selected.resourceType]),
        h.h2.children(selected.displayName),
        status(h, selected.status + ' · ' + selected.freshness, selected.status !== 'Healthy'),
        route ? btn(h, 'Open details', () => go(route), true) : null,
        btn(h, 'Recenter', () => {
          const p = new URLSearchParams(location.search)
          p.set('resourceId', selected.resourceId)
          p.set('resourceType', selected.resourceType)
          go(location.pathname + '?' + p)
        }),
        ...Object.entries(selected.metadata ?? {}).map(([k, value]) => h.p.children(k, ' · ', value)),
        h.h2.children('Evidence'),
        ...related
          .slice()
          .sort((a, b) => Number(b.edgeId === v.edge) - Number(a.edgeId === v.edge))
          .map((e) => {
            const other = nodes.find(
              (n) => n.nodeId === (selected.nodeId === e.targetNodeId ? e.sourceNodeId : e.targetNodeId),
            )
            return h.div.children(
              other
                ? action(h, other.displayName, () => {
                    v.selected = other.nodeId
                    v.edge = ''
                  })
                : null,
              h.p.children(
                relationshipLabels[e.relationshipType],
                ' · ',
                e.direction,
                ' · ',
                e.observationKind,
                ' · ',
                e.confidence,
                ' · ',
                e.freshness,
                ' · ',
                e.status,
              ),
              ...e.evidence.map((ev) =>
                h.details
                  .attr('open', v.edge === e.edgeId ? '' : undefined)
                  .children(
                    h.summary.children(ev.summary),
                    h.small.children(
                      ev.sourceModule,
                      ' · ',
                      ev.evidenceType,
                      ' · ',
                      formatDateTime(ev.observedAt),
                      ' · ',
                      ev.freshness,
                    ),
                    h.pre.children(JSON.stringify(ev.safeFields, null, 2)),
                  ),
              ),
            )
          }),
      ),
    ),
    h.div.class('mapfoot').children(
      map.omittedCounts?.collapsedNodes || map.omittedCounts?.collapsedEdges
        ? btn(h, 'Expand branches', () => {
            const p = new URLSearchParams(location.search)
            p.set('depth', String(Math.min(3, map.depth + 1)))
            p.set('maxNodes', '500')
            p.set('maxEdges', '2000')
            go(location.pathname + '?' + p)
          })
        : null,
      ...Object.entries(map.omittedCounts ?? {}).map(([k, n]) => (n ? h.small.children(k + ' ' + n) : null)),
      h.small.children(formatDateTime(map.generatedAt)),
    ),
  )
}
export default function relationships(h: H) {
  const p = new URLSearchParams(location.search),
    type = p.get('resourceType') || p.get('type'),
    id = p.get('resourceId') || p.get('id')
  const heading = title(
    h,
    'Relationship Map',
    btn(h, 'Refresh', () => refresh()),
  )
  if (!id || !type) {
    const streams = get<PaginatedResult<StreamListItem>>(
      envApi() + '/jetstream/streams' + query({ pageSize: 100, search: app.search }),
    )
    return h.div.children(
      heading,
      listing(
        h,
        'streams',
        streams.data
          ? table(
              h,
              ['Stream', 'Subjects'],
              streams.data.items.map((s) => [
                action(h, s.name, () =>
                  go(location.pathname + query({ resourceType: 'Stream', resourceId: s.name })),
                ),
                s.subjects.join(', '),
              ]),
              'Open a resource and select View Relationships.',
            )
          : pending(h, streams),
      ),
    )
  }
  const cap = (key: string, max: number, fallback: number) =>
    String(Math.min(max, Math.max(1, Math.floor(Number(p.get(key)) || fallback))))
  const params = new URLSearchParams({
    resourceType: type,
    resourceId: id,
    depth: cap('depth', 3, 1),
    minimumConfidence: p.get('minimumConfidence') || p.get('minConfidence') || 'Low',
    maxNodes: cap('maxNodes', 500, 100),
    maxEdges: cap('maxEdges', 2000, 500),
    includeStale: p.get('includeStale') ?? 'true',
    includeInferred: p.get('includeInferred') ?? 'true',
  })
  for (const key of ['resourceTypes', 'relationshipTypes', 'healthStates'])
    if (p.get(key)) params.set(key, p.get(key)!)
  const r = get<RelationshipMap>(envApi() + '/relationships/map?' + params),
    map = r.data
  const nodes = map?.nodes.filter((n) => n.environmentId === app.env)
  const selected = nodes?.find((n) => n.nodeId === d().selected) ?? nodes?.find((n) => n.isFocal) ?? nodes?.[0]
  return h.div.children(
    heading,
    h.section
      .class('panel')
      .children(
        filters(h, params),
        !map
          ? pending(h, r)
          : selected && map.environmentId === app.env
            ? diagram(h, map, selected)
            : h.p.class('empty').children('No matching relationships'),
      ),
  )
}
