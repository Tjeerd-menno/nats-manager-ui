import { app, act, get, query, type H } from '../../model'
import { listing, pager, pending, table, title } from '../../controls'
import { formatDateTime } from '../../shared/formatting'
import type { AuditEventsResult } from './types'
const actions = [
  'Create',
  'Update',
  'Delete',
  'TestInvoke',
  'Publish',
  'Subscribe',
  'Login',
  'Logout',
  'PermissionChange',
]
const resources = [
  'Environment',
  'Stream',
  'Consumer',
  'KvBucket',
  'KvKey',
  'ObjectBucket',
  'ObjectItem',
  'Service',
  'User',
  'Role',
]
const label = (s: string) => s.replace(/^Kv/, 'KV ').replace(/([a-z])([A-Z])/g, '$1 $2')
function select(h: H, name: string, options: string[], value: string, change: (v: string) => void) {
  return h.div.class('env').children(
    h.button
      .class('btn')
      .attrs({ role: 'combobox', 'aria-label': name, 'aria-expanded': app.menu === name ? 'true' : 'false' })
      .on(
        'click',
        act(() => (app.menu = app.menu === name ? '' : name)),
      )
      .children(value ? label(value) : name),
    app.menu === name
      ? h.div
          .class('results')
          .attr('role', 'listbox')
          .children(
            ...['', ...options].map((o) =>
              h.button
                .attr('role', 'option')
                .on(
                  'click',
                  act(() => {
                    change(o)
                    app.page = 1
                    app.menu = ''
                  }),
                )
                .children(o ? label(o) : 'All'),
            ),
          )
      : null,
  )
}
export default function audit(h: H) {
  const env = new URLSearchParams(location.search).get('scope') === 'all' ? '' : app.env
  const v = app.filters
  const res = get<AuditEventsResult>(
    '/audit/events' +
      query({ environmentId: env, page: app.page, pageSize: 50, actionType: v.action, resourceType: v.resource }),
  )
  return h.div.children(
    title(h, 'Audit Log'),
    listing(
      h,
      '',
      res.data
        ? h.div.children(
            table(
              h,
              ['Time', 'Actor', 'Environment', 'Action', 'Resource type', 'Resource', 'Outcome', 'Source'],
              res.data.items.map((e) => [
                formatDateTime(e.timestamp),
                e.actorName,
                e.environmentId
                  ? (app.environments.find((x) => x.id === e.environmentId)?.name ?? e.environmentId)
                  : 'Global',
                label(e.actionType),
                label(e.resourceType),
                e.resourceName,
                e.details
                  ? h.details.children(h.summary.children(e.outcome), h.pre.children(e.details))
                  : e.outcome,
                e.source,
              ]),
              'No audit events',
            ),
            pager(h, res.data),
          )
        : pending(h, res),
      h.label.class('control').children(
        'Scope',
        h.select
          .attr('aria-label', 'Scope')
          .value(env || 'all')
          .on('change', (e) =>
            act(() => {
              app.page = 1
              history.replaceState(history.state, '', e.value === 'all' ? '/audit?scope=all' : '/audit')
            }),
          )
          .children(
            h.option.attr('value', 'all').children('All environments and global events'),
            app.env
              ? h.option
                  .attr('value', app.env)
                  .children(app.environments.find((e) => e.id === app.env)?.name ?? app.env)
              : null,
          ),
      ),
      h.div.class('rowmenu').children(
        select(h, 'Action type', actions, v.action, (x) => (v.action = x)),
        select(h, 'Resource type', resources, v.resource, (x) => (v.resource = x)),
      ),
    ),
  )
}
