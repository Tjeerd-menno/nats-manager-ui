import { ROLES } from '../features/auth/roles'
import {
  Activity,
  Archive,
  Boxes,
  ChartNoAxesCombined,
  ChevronsUpDown,
  CircleUserRound,
  Database,
  FileClock,
  Folder,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Network,
  PanelLeft,
  Radio,
  Search,
  Send,
  Server,
  Sun,
  Users,
  X,
  type IconNode,
} from 'lucide'
import {
  app,
  act,
  admin,
  choose,
  envApi,
  get,
  has,
  openDialog,
  operate,
  pathParts,
  redraw,
  selectionKey,
  type H,
  type Page,
} from '../model'
import { icon, iconButton } from '../ui'
import { Input } from '../components/ui/input'
import { pending, title, btn } from '../controls'
import { logout, brand } from '../features/auth/LoginPage'
import { search } from '../features/search/SearchPage'
import type { PaginatedResult } from '../api/types'
import type { EnvironmentListItem } from '../features/environments/types'
import dashboard from '../features/dashboard/DashboardPage'

function lazy(load: () => Promise<{ default: Page }>) {
  let page: Page | undefined,
    request: Promise<void> | undefined,
    failed = false,
    activated = false
  const start = () =>
    (request ??= load().then(
      (m) => {
        page = m.default
        redraw()
      },
      () => {
        failed = true
        redraw()
      },
    ))
  const view: Page = (h) => {
    if (failed && !activated) {
      activated = true
      location.reload()
      return null
    }
    if (failed) return btn(h, 'Try again', () => location.reload())
    activated = true
    if (!page) {
      void start()
      return pending(h, {})
    }
    return page(h)
  }
  return { start, view }
}
const monitoring = lazy(() => import('../features/monitoring/MonitoringPage'))
const maps = lazy(() => import('../features/relationships/MapPage'))
const routes: Record<string, Page> = {
  dashboard,
  monitoring: monitoring.view,
  environments: lazy(() => import('../features/environments/EnvironmentsPage')).view,
  jetstream: lazy(() => import('../features/jetstream/JetStreamPage')).view,
  kv: lazy(() => import('../features/kv/KvPage')).view,
  objectstore: lazy(() => import('../features/objectstore/ObjectPage')).view,
  services: lazy(() => import('../features/services/ServicesPage')).view,
  'core-nats': lazy(() => import('../features/corenats/CorePage')).view,
  audit: lazy(() => import('../features/audit/AuditPage')).view,
  admin: lazy(() => import('../features/admin/UsersPage')).view,
}
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button === 0 && (e.target as Element).closest('a[href="/monitoring"]'))
    void monitoring.start()
})
function sidebar(h: H) {
  const nav = (label: string, url: string, symbol: IconNode) => {
    const current = location.pathname + location.hash
    return h.a
      .attrs({
        href: url,
        'aria-label': label,
        title: label,
        'aria-current':
          current === url ||
          (current.startsWith(url + '/') && (url !== '/environments' || pathParts().length === 2))
            ? 'page'
            : undefined,
      })
      .children(icon(h, symbol), h.span.children(label))
  }
  const audit = admin() || has(ROLES.Auditor)
  return h.aside.children(
    brand(h),
    h.nav.children(
      nav('Dashboard', '/dashboard', LayoutDashboard),
      nav('Monitoring', '/monitoring', ChartNoAxesCombined),
      app.env ? nav('Cluster', envApi() + '/monitoring/cluster', Server) : null,
      app.env ? nav('Relationship map', envApi() + '/relationships', Network) : null,
      h.h3.children('Messaging'),
      nav('JetStream', '/jetstream/streams', Layers),
      nav('Consumers', '/jetstream/consumers', Users),
      nav('Core NATS', '/core-nats', Radio),
      operate() ? nav('Publish', '/core-nats#publish', Send) : null,
      nav('Live messages', '/core-nats#live', Activity),
      h.h3.children('Resources'),
      nav('Key-Value', '/kv/buckets', Database),
      nav('Object Store', '/objectstore/buckets', Folder),
      nav('Services', '/services', Boxes),
      h.h3.children(audit ? 'Administration' : 'Workspace'),
      nav('Environments', '/environments', Archive),
      admin() ? nav('Users', '/admin/users', Users) : null,
      audit ? nav('Audit Log', '/audit', FileClock) : null,
    ),
    h.div
      .class('bottom')
      .children(
        h.div
          .class('profile')
          .children(
            icon(h, CircleUserRound, 23),
            h.span.children(app.user!.displayName, h.small.children(app.user!.username)),
            iconButton(h, 'Logout', act(logout), LogOut),
          ),
      ),
  )
}
function toggleMode() {
  const root = document.documentElement
  root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark'
  localStorage.setItem('night-mode', root.dataset.mode)
}
function topbar(h: H, items: EnvironmentListItem[], error?: string) {
  const selected = items.find((e) => e.id === app.env)
  const toggle = () => {
    if (matchMedia('(max-width:900px)').matches) app.nav = !app.nav
    else app.collapsed = !app.collapsed
  }
  const matches = items.filter((e) => e.name.toLowerCase().includes(app.term.toLowerCase()))
  return h.header.children(
    iconButton(h, 'Toggle navigation', act(toggle), app.nav ? Menu : PanelLeft),
    h.div.class('divider'),
    h.div.class('env').children(
      icon(h, Server),
      Input(h, {
        value: app.selector ? app.term : (selected?.name ?? ''),
        placeholder: 'Select environment',
        label: 'Select environment',
        class: 'picker',
        onUpdate: ({ value }) =>
          act(() => {
            app.term = value
            app.selector = true
          }),
      })
        .attrs({
          role: 'combobox',
          'aria-expanded': app.selector ? 'true' : 'false',
          'aria-controls': 'choices',
          autocomplete: 'off',
        })
        .on(
          'click',
          act(() => {
            app.selector = true
            app.term = ''
          }),
        )
        .on('keydown', (e) =>
          e.key === 'ArrowDown'
            ? act(() => {
                app.selector = true
                requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('#choices button')?.focus())
              })
            : undefined,
        ),
      app.env
        ? iconButton(
            h,
            'Clear environment',
            act(() => choose('')),
            X,
          )
        : icon(h, ChevronsUpDown, 14),
      app.selector
        ? h.div
            .class('results')
            .attrs({ id: 'choices', role: 'listbox' })
            .children(
              ...matches.map((e) =>
                h.button
                  .attrs({ role: 'option', 'aria-selected': e.id === app.env ? 'true' : 'false' })
                  .on(
                    'click',
                    act(() => choose(e.id)),
                  )
                  .children(e.name),
              ),
              matches.length ? null : h.p.children(error || 'No environments'),
            )
        : null,
    ),
    selected
      ? h.div
          .class('region')
          .children(
            h.i.class(selected.connectionStatus !== 'Available' && 'offline'),
            selected.isProduction && selected.name.toLowerCase() !== 'production'
              ? 'Production'
              : selected.connectionStatus,
          )
      : null,
    h.button
      .class('global cmd')
      .attrs({ id: 'bookmarks', 'aria-label': 'Search bookmarks' })
      .on(
        'click',
        act(() => openDialog('Search bookmarks')),
      )
      .children(icon(h, Search, 16), h.span.children('Search bookmarks'), h.kbd.children('Ctrl K')),
    iconButton(
      h,
      'Toggle color scheme',
      act(toggleMode),
      document.documentElement.dataset.mode === 'dark' ? Moon : Sun,
    ),
  )
}
function content(h: H, items: EnvironmentListItem[]) {
  const [section, id, sub] = pathParts()
  const route =
    section === 'environments' && sub === 'relationships'
      ? maps.view
      : section === 'environments' && sub === 'monitoring'
        ? monitoring.view
        : routes[section]
  if (!route || !Object.hasOwn(routes, section)) return h.h1.children('Page not found')
  if ((section === 'admin' && !admin()) || (section === 'audit' && !admin() && !has(ROLES.Auditor)))
    return h.h1.children('Access denied')
  if (app.invalid)
    return h.p.attr('role', 'alert').children('Invalid environment. Select an environment to continue.')
  if (!['dashboard', 'environments', 'admin', 'audit'].includes(section) && !app.env) {
    if (section === 'monitoring') return monitoring.view(h)
    return h.div.children(
      title(
        h,
        (
          {
            jetstream: 'JetStream',
            kv: 'Key-Value',
            objectstore: 'Object Store',
            services: 'Services',
            'core-nats': 'Core NATS',
          } as Record<string, string>
        )[section],
      ),
      h.p.class('empty').children(
        'Select an environment to view ' +
          (
            {
              jetstream: 'streams',
              kv: 'KV buckets',
              objectstore: 'object store buckets',
              services: 'services',
              'core-nats': 'NATS server info',
            } as Record<string, string>
          )[section],
      ),
    )
  }
  if (
    app.env &&
    ((id &&
      ['services', 'jetstream', 'objectstore', 'kv'].includes(section) &&
      location.search.includes('environmentId=')) ||
      (!items.some((e) => e.id === app.env) && section !== 'environments'))
  ) {
    const check = get<EnvironmentListItem>(envApi())
    if (!check.data || check.data.id !== app.env) return pending(h, check)
  }
  return route(h)
}
export function layout(h: H) {
  const items: EnvironmentListItem[] = []
  let page = 1,
    error = ''
  while (true) {
    const list = get<PaginatedResult<EnvironmentListItem>>('/environments?pageSize=100&page=' + page)
    if (!list.data) {
      error = list.error ?? ''
      break
    }
    items.push(...list.data.items)
    if (!list.data.hasNext || !list.data.items.length) {
      if (
        items.length === 1 &&
        !app.env &&
        !app.invalid &&
        !app.selector &&
        sessionStorage.getItem(selectionKey) === null &&
        !history.state?.cleared
      ) {
        const id = items[0].id
        queueMicrotask(() => {
          if (!app.env && !app.dialog && !app.selector) choose(id)
        })
      }
      break
    }
    page++
  }
  app.environments = items
  return h.div.class('shell', app.collapsed && 'collapsed', app.nav && 'open').children(
    sidebar(h),
    app.nav
      ? h.button
          .class('scrim')
          .attr('aria-label', 'Dismiss navigation')
          .on(
            'click',
            act(() => {
              app.nav = false
              app.collapsed = false
            }),
          )
      : null,
    h.div
      .class('workspace')
      .children(
        topbar(h, items, error),
        h.main.children(
          app.notice ? h.p.class('notice').attr('role', 'status').children(app.notice) : null,
          !app.dialog && app.error ? h.p.attr('role', 'alert').children(app.error) : null,
          content(h, items),
          app.dialog === 'Search bookmarks' ? search(h, items) : null,
        ),
      ),
  )
}
