import { app, close, d, get, go, openDialog, operate, refresh, reset, save, selection, setPage } from './model'
import { apiClient } from './api/client'
import { decode, encode } from './features/kv/KvPage'
import { buildNavigationUrl } from './features/search/SearchPage'
import { localRoute } from './features/relationships/MapPage'
import { loginDestination } from './features/auth/LoginPage'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  sessionStorage.clear()
  history.replaceState(null, '', '/dashboard')
  reset()
  app.user = { id: 'u', username: 'operator', displayName: 'Test', roles: [], operatorEnvironmentIds: ['alpha'] }
  selection()
})
afterEach(() => {
  vi.restoreAllMocks()
})

it.each([
  'https://outside.invalid',
  '//outside.invalid',
  '/\\outside.invalid',
  '/login',
  '/api/auth/logout',
  '/dashboard/../api',
])('rejects unsafe login destination %s', (path) => {
  expect(loginDestination('?returnUrl=' + encodeURIComponent(path))).toBe('/dashboard')
})
it('restores a protected link with instance and environment', () => {
  const path = '/services/cart?instance=west&environmentId=alpha#details'
  expect(loginDestination('?returnUrl=' + encodeURIComponent(path))).toBe(path)
})
it('requires a valid scoped selection before offering writes', () => {
  go('/jetstream/streams/events', 'alpha')
  expect(operate()).toBe(true)
  expect(location.search).toBe('?environmentId=alpha')
  go('/jetstream/streams/events?environmentId=beta')
  expect(operate()).toBe(false)
  go('/jetstream/streams/events?environmentId=alpha&environmentId=beta')
  expect(app.invalid).toBe(true)
  expect(operate()).toBe(false)
})
it('restores stream filters and page on navigation', () => {
  go('/jetstream/streams?search=ord&page=4', 'alpha')
  expect(app.search).toBe('ord')
  expect(app.page).toBe(4)
  setPage(2)
  expect(location.search).toBe('?search=ord&page=2')
  go('/jetstream/streams?page=invalid')
  expect(app.page).toBe(1)
  expect(app.search).toBe('')
})
it('drops publish drafts and terminates the subscription on scope change', () => {
  const stop = vi.fn()
  app.onLeave = stop
  openDialog('Publish Message', { subject: 'work' })
  close()
  expect(app.publishDraft.subject).toBe('work')
  go('/core-nats', 'beta')
  expect(stop).toHaveBeenCalledOnce()
  expect(app.publishDraft).toEqual({})
})
it('ignores a pending write result after leaving its environment', async () => {
  const pending = deferred<string>()
  const done = vi.fn()
  const request = save(() => pending.promise, 'Saved', done)
  const duplicate = vi.fn()
  await save(duplicate)
  expect(duplicate).not.toHaveBeenCalled()
  go('/kv/buckets', 'beta')
  openDialog('Add Key', { key: 'new' })
  pending.resolve('ok')
  await request
  expect(done).not.toHaveBeenCalled()
  expect(d().key).toBe('new')
  expect(app.notice).toBe('')
})
it('isolates late list responses after a write', async () => {
  const first = deferred<{ data: string[]; headers: Record<string, string> }>()
  const second = { data: ['new'], headers: {} }
  vi.spyOn(apiClient, 'get').mockReturnValueOnce(first.promise).mockResolvedValueOnce(second)
  const url = '/environments'
  get<string[]>(url)
  refresh()
  const current = get<string[]>(url)
  await Promise.resolve()
  first.resolve({ data: ['old'], headers: {} })
  await first.promise
  expect(current.data).toEqual(['new'])
  expect(get(url)).toBe(current)
})
it.each(['value', 'é漢字', '\uFEFFvalue', '', '🙂\ntext'])('preserves UTF-8 byte values for %s', (text) => {
  expect(decode(encode(text))).toEqual({ text, latin: false })
})
it('round trips a legacy Latin-1 value and rejects an unrepresentable edit', () => {
  const bytes = btoa('\xffhello')
  expect(decode(bytes)).toEqual({ text: '\xffhello', latin: true })
  expect(encode('\xffhello', true)).toBe(bytes)
  expect(() => encode('漢', true)).toThrow()
  expect(decode('_!')).toBeNull()
})
it.each([
  ['ObjectItem', 'bucket/file%2Fname', '/objectstore/buckets/bucket/objects/file%252Fname'],
  ['ObjectItem', 'bucket/sub/file', null],
  ['KvKey', 'bucket/name', '/kv/buckets/bucket/keys/name'],
  ['Consumer', 'stream/work', '/jetstream/streams/stream/consumers/work'],
  ['Consumer', 'stream/../work', null],
  ['Stream', '..', null],
  ['Service', 'west#1', '/services/west%231'],
])('opens only supported %s bookmarks for %s', (resourceType, resourceId, target) => {
  expect(buildNavigationUrl({ resourceType: resourceType!, resourceId: resourceId! })).toBe(target)
})
it.each([
  '/environments/beta/monitoring/cluster',
  '//other.invalid/stream',
  '/kv/buckets?environmentId=beta',
  '/api/auth/logout',
])('blocks foreign detail routes %s', (route) => {
  expect(localRoute(route, 'alpha')).toBeNull()
})
it('keeps safe relationship detail paths', () => {
  expect(localRoute('/jetstream/streams/orders', 'alpha')).toBe('/jetstream/streams/orders')
})
const originalAdapter = apiClient.defaults.adapter

function mockSession(token?: string) {
  apiClient.defaults.adapter = async (config) => ({
    config,
    status: 200,
    statusText: 'OK',
    data: config.url === '/auth/me' ? { username: 'operator', authProvider: 'oidc' } : {},
    headers: { 'x-xsrf-token': config.url === '/auth/me' ? token : 'unrelated' },
  })
}

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
  vi.restoreAllMocks()
})

it('echoes only the session bootstrap token on unsafe same-origin API requests', async () => {
  mockSession('current')
  await apiClient.get('/auth/me')
  const read = await apiClient.get('/environments')
  const write = await apiClient.post('/environments', {})
  const external = await apiClient.delete('https://other.example/api/resource')
  const nonApi = await apiClient.put('/resource', {}, { baseURL: '/other' })

  expect(write.config.headers.get('X-XSRF-TOKEN')).toBe('current')
  expect(write.config.withXSRFToken).toBe(false)
  for (const { config } of [read, external, nonApi]) {
    expect(config.headers.has('X-XSRF-TOKEN')).toBe(false)
  }
})

it('discards the previous token when a new bootstrap response omits it', async () => {
  mockSession('previous')
  await apiClient.get('/auth/me')
  mockSession()
  await apiClient.get('/auth/me')

  const response = await apiClient.post('/auth/logout')
  expect(response.config.headers.has('X-XSRF-TOKEN')).toBe(false)
})
