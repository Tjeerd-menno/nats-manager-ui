import { ROLES, type Role } from './features/auth/roles'
import { Schema as S } from 'effect'
import { UiSchema, type View } from 'effect/ui'
import type { Html } from 'effect/ui/html'
import { apiClient, extractProblemDetails, extractDataFreshness } from './api/client'
import type { DataFreshness } from './api/types'
import type { AuthUser } from './features/auth/types'

type Handler = () => void
export const Msg = UiSchema.TaggedEnum({
  Redraw: {},
  Run: { run: S.declare<Handler>((x): x is Handler => typeof x === 'function') },
})
export type Action = typeof Msg.Type
export type H = Html.H<Action>
export type Cell = View.Input<Action, never>
export type Page = (h: H) => Cell
export const act = (run: Handler) => Msg.Run({ run })
export const changes = new EventTarget()
export function redraw() {
  changes.dispatchEvent(new Event('change'))
}
export const enc = encodeURIComponent
export function query(values: Record<string, unknown>) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(values))
    if (value != null && value !== '') params.set(key, String(value))
  return params.size ? '?' + params : ''
}
export function problem(error: unknown) {
  const p = extractProblemDetails(error)
  return (
    Object.values(p?.errors ?? {})
      .flat()
      .join(' ') ||
    p?.detail ||
    p?.title ||
    'Request failed. Check your connection and try again.'
  )
}
export const selectionKey = 'nats-admin:selectedEnvironmentId'
export const app = {
  environments: [] as import('./features/environments/types').EnvironmentListItem[],
  filters: {} as Record<string, string>,
  user: null as AuthUser | null,
  env: '',
  invalid: false,
  nav: false,
  collapsed: false,
  selector: false,
  term: '',
  dialog: '',
  error: '',
  notice: '',
  saving: false,
  menu: '',
  page: 1,
  search: '',
  draft: {} as Record<string, string>,
  publishDraft: {} as Record<string, string>,
  file: null as File | null,
  onLeave: null as Handler | null,
}
export const d = () => app.draft
export const has = (role: Role) => app.user?.roles.includes(role) ?? false
export const admin = () => has(ROLES.Administrator)
export const operate = () =>
  !!app.env && (admin() || has(ROLES.Operator) || !!app.user?.operatorEnvironmentIds?.includes(app.env))
export const envApi = () => '/environments/' + enc(app.env)
export function openDialog(title: string, values: Record<string, unknown> = {}) {
  app.dialog = title
  app.error = app.menu = app.notice = ''
  app.file = null
  app.draft = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v ?? '')]))
}
export function close() {
  if (app.dialog === 'Publish Message') app.publishDraft = app.draft
  openDialog('')
}
type Entry<T> = { data?: T; error?: string; code?: number; freshness?: DataFreshness; subjectsSource?: string }
const cache = new Map<string, Entry<unknown>>()
let scope = new AbortController()
export function get<T>(url: string): Entry<T> {
  const existing = cache.get(url)
  if (existing) return existing as Entry<T>
  const entry: Entry<T> = {}
  cache.set(url, entry)
  apiClient
    .get<T>(url, { signal: scope.signal })
    .then(
      (response) => {
        entry.data = response.data
        entry.subjectsSource = response.headers['x-subjects-source']
        if (response.data == null) entry.error = 'Resource unavailable.'
        entry.freshness = extractDataFreshness(response.headers)
      },
      (error) => {
        entry.error = problem(error)
        entry.code = error.response?.status
      },
    )
    .finally(() => {
      if (cache.get(url) === entry) redraw()
    })
  return entry
}
export function refresh(prefix = '') {
  for (const url of cache.keys()) if (url.startsWith(prefix)) cache.delete(url)
}
export async function save<T>(
  request: () => Promise<T>,
  message = '',
  success?: (response: T) => void,
  onFailure?: (error: unknown) => void,
) {
  if (app.saving) return
  const active = scope
  app.saving = true
  app.error = app.notice = ''
  redraw()
  try {
    const result = await request()
    if (scope !== active) return
    openDialog('')
    refresh()
    app.notice = message
    success?.(result)
  } catch (error) {
    if (scope === active) {
      app.error = problem(error)
      onFailure?.(error)
    }
  } finally {
    if (scope === active) {
      app.saving = false
      redraw()
    }
  }
}
export function fail(message: string) {
  app.error = message
  redraw()
}
export function reset() {
  app.onLeave?.()
  app.onLeave = null
  scope.abort()
  scope = new AbortController()
  refresh()
  close()
  app.nav = app.selector = app.saving = false
  app.search = app.term = ''
  app.page = 1
  app.filters = {}
  app.publishDraft = {}
  app.environments = []
  window.scrollTo(0, 0)
}
export function selection() {
  const path = location.pathname
  const params = new URLSearchParams(location.search)
  if (/^\/jetstream\/(streams|consumers)$/.test(path)) {
    const page = Number(params.get('page'))
    app.search = params.get('search') ?? ''
    app.page = Number.isSafeInteger(page) && page > 0 ? page : 1
  }
  const detail = /^\/(jetstream\/streams|kv\/buckets|objectstore\/buckets|services)\/[^/]+/.test(path)
  const scoped = path.match(/^\/environments\/([^/]+)\/(?:relationships|monitoring)/)?.[1]
  const ids = detail ? params.getAll('environmentId') : []
  const id = scoped ?? ids[0] ?? history.state?.environment ?? sessionStorage.getItem(selectionKey) ?? ''
  app.invalid = ids.length > 1 || ((ids.length > 0 || !!id) && !/^[\w-]+$/.test(id))
  app.env = app.invalid ? '' : id
  if (!app.invalid) remember(detail)
}
function remember(detail: boolean) {
  const url = new URL(location.href)
  if (detail) {
    if (app.env) url.searchParams.set('environmentId', app.env)
    else url.searchParams.delete('environmentId')
  }
  history.replaceState({ environment: app.env, cleared: !app.env && history.state?.cleared }, '', url)
  if (app.env) sessionStorage.setItem(selectionKey, app.env)
  else sessionStorage.removeItem(selectionKey)
}
export function go(url: string, environment = app.env, replace = false) {
  if (!/^\/[a-z]/i.test(url) || url.includes('\\')) return
  reset()
  history[replace ? 'replaceState' : 'pushState']({ environment }, '', url)
  selection()
  redraw()
}
export function choose(id: string) {
  const url = new URL(location.href)
  const filters = app.filters
  if (/^\/environments\/[^/]+\/(relationships|monitoring)/.test(url.pathname)) return go('/dashboard', id, true)
  url.searchParams.delete('environmentId')
  go(url.pathname + url.search + url.hash, id, true)
  if (url.pathname === '/audit') app.filters = filters
  if (!id) history.replaceState({ environment: '', cleared: true }, '')
}
export function setPage(page: number) {
  app.page = page
  if (/^\/jetstream\/(streams|consumers)$/.test(location.pathname))
    history.replaceState(
      history.state,
      '',
      location.pathname + query({ search: app.search, page: page > 1 ? page : undefined }),
    )
}
export const scopedLink = (path: string, id = app.env) => path + query({ environmentId: id })
export function pathParts() {
  try {
    return location.pathname.split('/').slice(1).map(decodeURIComponent)
  } catch {
    return []
  }
}
