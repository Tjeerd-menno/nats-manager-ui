import { Ellipsis, Play } from 'lucide'
import {
  app,
  act,
  admin,
  choose,
  d,
  enc,
  fail,
  get,
  go,
  openDialog,
  pathParts,
  query,
  save,
  type H,
} from '../../model'
import {
  action,
  btn,
  check,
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
import { iconButton, status } from '../../ui'
import { apiClient } from '../../api/client'
import { formatDateTime } from '../../shared/formatting'
import { maskCredentials } from '../../shared/maskCredentials'
import { pin } from '../search/SearchPage'
import type { PaginatedResult } from '../../api/types'
import type { EnvironmentDetail, EnvironmentListItem, TestConnectionResult } from './types'

const root = '/environments'
const url = (id: string) => root + '/' + enc(id)
function editor(h: H) {
  const v = d(),
    edit = !!v.id,
    access = edit ? v.canManageAdminSettings === 'true' : admin(),
    kind = v.credentialType
  function submit() {
    const credential =
      kind === 'UserPassword' ? (v.username && v.password ? v.username + ':' + v.password : '') : v[kind]
    if (!v.name?.trim()) return fail('Name is required')
    if (
      !v.serverUrl?.split(',').every((raw) => {
        try {
          const u = new URL(raw)
          return !!u.hostname && ['nats:', 'tls:', 'ws:', 'wss:'].includes(u.protocol)
        } catch {
          return false
        }
      })
    )
      return fail('Enter a valid nats://, tls://, ws:// or wss:// server URL.')
    if (
      kind !== 'None' &&
      (!credential?.trim() || (kind === 'UserPassword' && (!v.username?.trim() || !v.password?.trim())))
    )
      return fail('Credentials are required')
    if (v.monitoringUrl && (!URL.canParse(v.monitoringUrl) || !/^https?:\/\//i.test(v.monitoringUrl)))
      return fail('Monitoring URL must use http:// or https://')
    const interval = Number(v.monitoringPollingIntervalSeconds)
    if (v.monitoringPollingIntervalSeconds && (!Number.isInteger(interval) || interval < 5 || interval > 300))
      return fail('Polling interval must be between 5 and 300 seconds')
    const body = {
      name: v.name,
      description: v.description,
      serverUrl: v.serverUrl
        .split(',')
        .map((s) => s.trim())
        .join(','),
      credentialType: kind,
      credential,
      isEnabled: v.isEnabled === 'true',
      isProduction: v.isProduction === 'true',
      monitoringUrl: v.monitoringUrl || null,
      monitoringPollingIntervalSeconds: interval || null,
    }
    void save(
      () => (edit ? apiClient.put(url(v.id), body) : apiClient.post(root, body)),
      edit ? 'Environment updated' : 'Environment registered',
      () => {
        app.page = 1
      },
    )
  }
  return modal(
    h,
    [
      field(h, 'name', 'Name'),
      field(h, 'description', 'Description'),
      field(h, 'serverUrl', 'Server URL', 'nats://localhost:4222'),
      choice(
        h,
        'credentialType',
        'Credential Type',
        ['None', 'Token', ['UserPassword', 'User/Password'], 'NKey', ['CredsFile', 'Credentials File']],
        () => {
          for (const key of ['username', 'password', 'Token', 'NKey', 'CredsFile']) delete v[key]
        },
      ),
      kind === 'UserPassword' ? field(h, 'username', 'Username') : null,
      kind === 'UserPassword'
        ? field(h, 'password', 'Password', '', 'password')
        : kind !== 'None'
          ? field(
              h,
              kind,
              kind === 'NKey' ? 'NKey seed or file path' : kind === 'CredsFile' ? 'Credentials file path' : 'Token',
              '',
              'password',
            )
          : null,
      access ? check(h, 'isProduction', 'Production environment') : null,
      edit ? check(h, 'isEnabled', 'Enabled') : null,
      field(h, 'monitoringUrl', 'Monitoring URL', 'http://localhost:8222', 'text', !access),
      field(h, 'monitoringPollingIntervalSeconds', 'Polling interval (seconds)', '5–300', 'number'),
    ],
    edit ? 'Update' : 'Register',
    submit,
  )
}
function test(id: string) {
  void save(
    () => apiClient.post<TestConnectionResult>(url(id) + '/test'),
    '',
    ({ data: r }) => {
      app.notice = r.reachable
        ? 'Available · ' +
          r.latencyMs +
          ' ms · NATS ' +
          r.serverVersion +
          ' · JetStream ' +
          (r.jetStreamAvailable ? 'available' : 'unavailable')
        : 'Server unreachable'
    },
  )
}
function tools(h: H, e: EnvironmentListItem) {
  const edit = () => {
    void save(
      () => apiClient.get<EnvironmentDetail>(url(e.id)),
      '',
      (r) => openDialog('Edit Environment', { ...r.data }),
    )
  }
  const item = (name: string, run: () => void) => action(h, name, run).attr('role', 'menuitem')
  return h.div.class('rowmenu').children(
    iconButton(
      h,
      'Test connection for ' + e.name,
      act(() => test(e.id)),
      Play,
    ),
    iconButton(
      h,
      'Actions for ' + e.name,
      act(() => (app.menu = app.menu === e.id ? '' : e.id)),
      Ellipsis,
    ),
    app.menu === e.id
      ? h.div.attr('role', 'menu').children(
          item('Edit', edit),
          item(e.isEnabled ? 'Disable' : 'Enable', () =>
            save(() => apiClient.post(url(e.id) + '/enable', { enable: !e.isEnabled })),
          ),
          item('Delete', () => openDialog('Delete environment', { id: e.id, name: e.name })),
        )
      : null,
  )
}
function dialog(h: H) {
  if (app.dialog === 'Delete environment') {
    const { id, name } = d()
    return modal(h, [h.p.children('Remove ', name, ' from NATS Manager?')], 'Delete', () =>
      save(
        () => apiClient.delete(url(id)),
        'Environment deleted',
        () => {
          if (location.pathname !== root) go(root, app.env === id ? '' : app.env)
          else if (app.env === id) {
            const search = app.search
            choose('')
            app.search = search
          }
        },
      ),
    )
  }
  if (['Register Environment', 'Edit Environment'].includes(app.dialog)) return editor(h)
  return null
}
export default function environments(h: H) {
  const id = pathParts()[1]
  if (id) {
    const res = get<EnvironmentDetail>(url(id)),
      e = res.data
    if (!e) return pending(h, res)
    return h.div.class('stack').children(
      link(h, 'Environments', root),
      title(
        h,
        e.name,
        pin(h, 'Environment', id, e.name, id),
        link(h, 'Relationships', url(id) + '/relationships'),
        tools(h, e),
        btn(h, 'Open dashboard', () => go('/dashboard', id), true),
      ),
      h.p.children(e.description),
      facts(h, {
        Status: e.connectionStatus,
        Server: maskCredentials(e.serverUrl),
        Credential: e.credentialType,
        Enabled: e.isEnabled,
        Production: e.isProduction,
        'Last contact': formatDateTime(e.lastSuccessfulContact),
        Monitoring: e.monitoringUrl ? maskCredentials(e.monitoringUrl) : '—',
        Interval: e.monitoringPollingIntervalSeconds,
        Created: formatDateTime(e.createdAt),
        Updated: formatDateTime(e.updatedAt),
      }),
      link(h, 'Cluster', url(id) + '/monitoring/cluster'),
      dialog(h),
    )
  }
  const res = get<PaginatedResult<EnvironmentListItem>>(root + query(pages()))
  return h.div.children(
    title(
      h,
      'Environments',
      btn(
        h,
        'Register Environment',
        () => openDialog('Register Environment', { credentialType: 'None', isEnabled: true }),
        true,
      ),
    ),
    listing(
      h,
      'environments',
      res.data
        ? h.div.children(
            table(
              h,
              ['Name', 'Description', 'Status', 'Tier', 'Last contact', 'Actions'],
              res.data.items.map((e) => [
                link(h, e.name, url(e.id)),
                e.description,
                e.isEnabled ? status(h, e.connectionStatus, e.connectionStatus !== 'Available') : 'Disabled',
                e.isProduction ? 'Production' : '—',
                formatDateTime(e.lastSuccessfulContact),
                tools(h, e),
              ]),
              'No environments registered yet',
            ),
            pager(h, res.data),
          )
        : pending(h, res),
      fresh(h, res),
    ),
    dialog(h),
  )
}
