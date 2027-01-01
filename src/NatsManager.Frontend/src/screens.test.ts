import { apiClient } from './api/client'
import { app, go, reset } from './model'
import { Fiber, Effect } from 'effect'

const env = { id: 'west', name: 'West', isProduction: false, connectionStatus: 'Available', isEnabled: true }
const base = '/environments/west'
const stream = { name: 'ORDERS', subjects: ['orders.>'], messages: 245, bytes: 8096, consumerCount: 1 }
const consumer = { name: 'invoice', isHealthy: true, streamName: stream.name, numPending: 3 }
const bucket = { bucketName: 'settings', byteCount: 40, keyCount: 1, totalSize: 42 }
const server = {
  serverId: 'nats-west',
  serverName: 'West node',
  status: 'Healthy',
  freshness: 'Live',
  connections: 123,
}
const node = {
  environmentId: env.id,
  nodeId: 's',
  resourceId: stream.name,
  resourceType: 'Stream',
  displayName: stream.name,
  status: 'Healthy',
  freshness: 'Live',
  isFocal: true,
}
const service = {
  name: 'billing',
  id: 'primary',
  endpoints: [{ name: 'capture', subject: 'billing.capture' }],
  stats: null,
}
const snapshot = {
  environmentId: env.id,
  status: 'Ok',
  timestamp: '2026-03-04T10:00:00Z',
  server: { ...server, inMsgsPerSec: 34, outMsgsPerSec: 23, inBytesPerSec: 700, outBytesPerSec: 250 },
}
const pages: Record<string, unknown> = {
  '/auth/me': { id: 'me', displayName: 'Alex', username: 'alex', roles: ['Administrator'] },
  '/environments': { items: [env] },
  [base]: { ...env, serverUrl: 'nats://localhost:4222', credentialType: 'None' },
  '/bookmarks': [],
  [base + '/monitoring/dashboard']: {
    environment: env,
    jetStream: { streamCount: 1, totalBytes: 8096 },
    keyValue: { bucketCount: 1 },
    alerts: [],
  },
  [base + '/monitoring/metrics/history']: {
    snapshots: [snapshot, { ...snapshot, timestamp: '2026-03-04T10:01:00Z' }],
  },
  [base + '/monitoring/cluster/overview']: {
    ...env,
    servers: [server],
    topology: [],
    warnings: [],
    freshness: 'Live',
    status: 'Healthy',
  },
  [base + '/jetstream/streams']: { items: [stream] },
  [base + '/jetstream/streams/ORDERS']: { info: stream, config: stream, consumers: [consumer] },
  [base + '/jetstream/streams/ORDERS/messages']: [
    { sequence: 1, subject: 'orders.created', size: 5, data: 'hello', headers: {} },
  ],
  [base + '/jetstream/streams/ORDERS/consumers/invoice']: consumer,
  [base + '/kv/buckets']: { items: [bucket] },
  [base + '/kv/buckets/settings']: bucket,
  [base + '/kv/buckets/settings/keys']: { items: [{ key: 'color', revision: 2, size: 6 }] },
  [base + '/kv/buckets/settings/keys/color']: {
    key: 'color',
    revision: 2,
    value: btoa('violet'),
    size: 6,
    operation: 'Put',
  },
  [base + '/kv/buckets/settings/keys/color/history']: { items: [{ revision: 2, size: 6, operation: 'Put' }] },
  [base + '/objectstore/buckets']: { items: [bucket] },
  [base + '/objectstore/buckets/settings/objects']: { items: [{ name: 'file%2Fname', size: 8 }] },
  [base + '/objectstore/buckets/settings/objects/file%252Fname']: {
    name: 'file%2Fname',
    size: 8,
    digest: 'SHA-256',
  },
  [base + '/services']: [service],
  [base + '/services/billing']: service,
  [base + '/core-nats/status']: { ...server, jetStreamEnabled: true, maxPayload: 1024, inBytes: 10, outBytes: 50 },
  [base + '/core-nats/subjects']: [{ subject: 'orders.created', subscriptions: 1 }],
  [base + '/relationships/map']: {
    environmentId: env.id,
    nodes: [node],
    edges: [],
    focalResource: { ...node, route: '/jetstream/streams/ORDERS' },
    omittedCounts: {},
  },
  '/access-control/users': [{ id: 'u', username: 'dispatcher', displayName: 'Order desk', isActive: true }],
  '/access-control/roles': [{ id: 'r', name: 'Operator' }],
  '/access-control/users/u/roles': [],
  '/audit/events': {
    items: [
      { actionType: 'Login', actorName: 'Alex', resourceType: 'User', resourceName: 'alex', outcome: 'Success' },
    ],
    totalCount: 1,
    page: 1,
    pageSize: 50,
  },
}
const original = apiClient.defaults.adapter
const main = () => document.querySelector('main')!
const button = (name: string) =>
  Array.from(document.querySelectorAll('button')).find((b) => b.textContent === name)!
const ready = (text: string) =>
  vi.waitFor(() => expect(main()?.textContent).toContain(text), { timeout: 4000, interval: 20 })
let host: Fiber.Fiber<unknown, unknown>
beforeAll(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  document.body.innerHTML = '<div id="root"></div>'
  history.replaceState({ environment: env.id }, '', '/dashboard')
  apiClient.defaults.adapter = async (config) => {
    const path = config.url!.split('?')[0]
    if (!Object.hasOwn(pages, path)) throw new Error('Unexpected request ' + path)
    return { config, status: 200, statusText: 'OK', data: pages[path], headers: {} }
  }
  host = (await import('./main')).host
  await ready('Top streams')
})
afterAll(async () => {
  if (host) await Effect.runPromise(Fiber.interrupt(host))
  reset()
  apiClient.defaults.adapter = original
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
it('draws the monitoring history and changes traffic units', async () => {
  expect(main().querySelectorAll('#plot path')).toHaveLength(4)
  button('Bytes').click()
  await ready('B/s')
  expect(main().querySelector('a[href*="ORDERS"]')?.getAttribute('href')).toBe(
    '/jetstream/streams/ORDERS?environmentId=west',
  )
})
it.each([
  ['/environments', 'Register Environment'],
  ['/environments/west', 'Open dashboard'],
  ['/jetstream/streams', '245'],
  ['/jetstream/consumers', 'ORDERS'],
  ['/jetstream/streams/ORDERS', 'orders.created'],
  ['/jetstream/streams/ORDERS/consumers/invoice', 'Ack floor'],
  ['/kv/buckets', 'settings'],
  ['/kv/buckets/settings', 'color'],
  ['/kv/buckets/settings/keys/color', 'violet'],
  ['/objectstore/buckets', 'settings'],
  ['/objectstore/buckets/settings', 'file%2Fname'],
  ['/objectstore/buckets/settings/objects/file%252Fname', 'Download'],
  ['/services', 'billing'],
  ['/services/billing?instance=primary', 'billing.capture'],
  ['/core-nats', 'orders.created'],
  ['/environments/west/monitoring/cluster', 'West node'],
  ['/environments/west/relationships?resourceType=Stream&resourceId=ORDERS', 'Open details'],
  ['/admin/users', 'dispatcher'],
  ['/audit', 'Success'],
])('renders backend data for %s', async (path, text) => {
  go(path, env.id)
  await ready(text)
  expect(document.querySelectorAll('nav [aria-current]')).toHaveLength(1)
})
it('keeps global grants disabled until the administrator has confirmed the scope', async () => {
  go('/admin/users', env.id)
  await ready('dispatcher')
  button('Manage roles').click()
  await ready('Assignment scope')
  await ready('Operator')
  const selects = document.querySelectorAll('dialog select')
  for (const [i, value] of ['r', 'global'].entries()) {
    const input = selects[i] as HTMLSelectElement
    input.value = value
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  await ready('across all environments')
  expect(button('Assign role').disabled).toBe(true)
  document.querySelector<HTMLInputElement>('dialog input[type="checkbox"]')!.click()
  await vi.waitFor(() => expect(button('Assign role').disabled).toBe(false))
})
it('withholds the publish action on a read-only route', async () => {
  app.user!.roles = []
  go('/core-nats', env.id)
  await ready('orders.created')
  expect(button('Publish Message')).toBeUndefined()
  app.user!.roles = ['Administrator']
})
it('disables destructive writes until the full stream name is entered', async () => {
  go('/jetstream/streams/ORDERS', env.id)
  await ready('Message browser')
  button('Purge').click()
  await ready('Type ORDERS to confirm')
  const confirm = document.querySelector<HTMLButtonElement>('dialog .formfoot button:last-child')!
  expect(confirm.disabled).toBe(true)
  const input = document.querySelector<HTMLInputElement>('dialog input')!
  input.value = 'ORDERS'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await vi.waitFor(() => expect(confirm.disabled).toBe(false))
})

function fill(label: string, value: string) {
  const input = document.querySelector<HTMLInputElement>('dialog [aria-label="' + label + '"]')!
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
it('compares a conflicting KV write with the latest revision before allowing a retry', async () => {
  const path = base + '/kv/buckets/settings/keys/color'
  const before = pages[path]
  const writes = vi
    .spyOn(apiClient, 'put')
    .mockRejectedValueOnce({ isAxiosError: true, response: { status: 409, data: { detail: 'Revision changed' } } })
    .mockResolvedValueOnce({ data: { revision: 4 } })
  try {
    go('/kv/buckets/settings/keys/color', env.id)
    await ready('violet')
    button('Edit').click()
    await ready('Edit Key')
    fill('Value', 'my draft')
    await vi.waitFor(() => expect(app.draft.value).toBe('my draft'))
    pages[path] = { key: 'color', revision: 3, value: btoa('concurrent value'), operation: 'Put', size: 16 }
    button('Update').click()
    await ready('Keep draft and target revision 3')
    expect(button('Update').disabled).toBe(true)
    expect(app.draft.value).toBe('my draft')
    button('Keep draft and target revision 3').click()
    await vi.waitFor(() => expect(button('Update').disabled).toBe(false))
    button('Update').click()
    await ready('Value saved')
    expect(writes).toHaveBeenNthCalledWith(1, path, { expectedRevision: 2, value: btoa('my draft') })
    expect(writes).toHaveBeenNthCalledWith(2, path, { expectedRevision: 3, value: btoa('my draft') })
  } finally {
    pages[path] = before
    writes.mockRestore()
  }
})
it('blocks invalid JSON and clears the live draft when leaving the environment', async () => {
  go('/core-nats', env.id)
  await ready('Publish Message')
  button('Publish Message').click()
  await ready('Publish live message')
  button('JSON').click()
  fill('Subject', 'orders.created')
  fill('Payload', '{')
  await ready('Invalid JSON payload')
  expect(button('Publish live message').disabled).toBe(true)
  fill('Payload', '{}')
  await vi.waitFor(() => expect(button('Publish live message').disabled).toBe(false))
  button('Cancel').click()
  await vi.waitFor(() => expect(app.publishDraft.payload).toBe('{}'))
  go('/environments', '')
  expect(app.publishDraft).toEqual({})
})
it('does not request restricted KV keys for a reader', async () => {
  const read = vi.spyOn(apiClient, 'get')
  try {
    app.user!.roles = []
    go('/kv/buckets/settings', env.id)
    await ready('Viewing keys requires operator access')
    go('/kv/buckets/settings/keys/color', env.id)
    await vi.waitFor(() => expect(main().querySelector('h1')).toBeNull())
    expect(read.mock.calls.some(([url]) => url.includes('/keys'))).toBe(false)
  } finally {
    read.mockRestore()
    app.user!.roles = ['Administrator']
  }
})
