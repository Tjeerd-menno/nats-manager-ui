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
  [base + '/core-nats/status']: {
    ...server,
    jetStreamEnabled: true,
    maxPayload: 1024,
    inBytes: 10,
    outBytes: 50,
  },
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
      {
        actionType: 'Login',
        actorName: 'Alex',
        resourceType: 'User',
        resourceName: 'alex',
        outcome: 'Success',
      },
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
    .mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 409, data: { detail: 'Revision changed' } },
    })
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

const control = (label: string) => document.querySelector<HTMLElement>('[aria-label="' + label + '"]')!
async function click(name: string) {
  await vi.waitFor(() => expect(button(name)?.disabled).toBe(false), { interval: 10 })
  button(name).click()
}
async function visit(path: string, text: string) {
  go(path, env.id)
  await ready(text)
}
function change(input: HTMLSelectElement | HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
}
function enter(label: string, value: string) {
  const input = control(label) as HTMLInputElement
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
afterEach(() => vi.restoreAllMocks())

it('registers a cluster only after validating its transport, credentials and monitoring interval', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  await visit('/environments', 'Register Environment')
  await click('Register Environment')
  await click('Register')
  await ready('Name is required')
  fill('Name', 'East')
  fill('Server URL', 'broken')
  await click('Register')
  await ready('Enter a valid nats://')
  fill('Server URL', 'nats://one, nats://two')
  const type = control('Credential Type') as HTMLSelectElement
  change(type, 'UserPassword')
  await ready('Username')
  await click('Register')
  await ready('Credentials are required')
  fill('Username', 'east')
  fill('Password', 'sample')
  change(type, 'Token')
  await ready('Token')
  expect(app.draft.username).toBeUndefined()
  change(type, 'None')
  fill('Monitoring URL', 'nats://one')
  await click('Register')
  await ready('Monitoring URL must use')
  fill('Monitoring URL', 'https://one')
  fill('Polling interval (seconds)', '4')
  await click('Register')
  await ready('Polling interval must be between')
  expect(post).not.toHaveBeenCalled()
  fill('Polling interval (seconds)', '20')
  await click('Register')
  await ready('Environment registered')
  expect(post).toHaveBeenCalledWith(
    '/environments',
    expect.objectContaining({
      name: 'East',
      serverUrl: 'nats://one,nats://two',
      credentialType: 'None',
      monitoringPollingIntervalSeconds: 20,
    }),
  )
})
it('reports connection status and updates an environment without admin settings access', async () => {
  const post = vi
    .spyOn(apiClient, 'post')
    .mockResolvedValueOnce({
      data: { reachable: true, latencyMs: 8, serverVersion: '2.10', jetStreamAvailable: true },
    })
    .mockResolvedValueOnce({ data: { reachable: false } })
  const put = vi.spyOn(apiClient, 'put').mockResolvedValue({ data: {} })
  await visit('/environments', 'West')
  control('Test connection for West').click()
  await ready('8 ms · NATS 2.10')
  control('Test connection for West').click()
  await ready('Server unreachable')
  expect(post).toHaveBeenCalledWith(base + '/test')
  control('Actions for West').click()
  await click('Edit')
  await ready('Edit Environment')
  expect((control('Monitoring URL') as HTMLInputElement).disabled).toBe(true)
  fill('Description', 'New description')
  await click('Update')
  await ready('Environment updated')
  expect(put).toHaveBeenCalledWith(
    base,
    expect.objectContaining({ description: 'New description', isEnabled: true }),
  )
})
it('creates an object bucket with a size limit and uploads the file under an encoded name', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  await visit('/objectstore/buckets', 'settings')
  await click('Create Bucket')
  await ready('Bucket Name')
  fill('Bucket Name', 'archive')
  fill('Max Size (bytes)', '4096')
  await click('Create')
  await ready('Bucket created')
  expect(post).toHaveBeenCalledWith(
    base + '/objectstore/buckets',
    expect.objectContaining({ bucketName: 'archive', maxBucketSize: 4096 }),
  )
  await visit('/objectstore/buckets/settings', 'file%2Fname')
  await click('Upload Object')
  await ready('Object file')
  expect(button('Upload').disabled).toBe(true)
  const file = new File(['summary'], 'report.txt', { type: 'text/plain' })
  const input = document.querySelector('#upload')!
  Object.defineProperty(input, 'files', { value: [file] })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await ready('report.txt')
  fill('Object Name', 'shift report.txt')
  await click('Upload')
  await ready('Object uploaded')
  expect(post).toHaveBeenLastCalledWith(
    base + '/objectstore/buckets/settings/objects/shift%20report.txt/upload',
    file,
    expect.objectContaining({ headers: { 'Content-Type': 'text/plain' } }),
  )
})
it('sends an explicit confirmation header when deleting an object', async () => {
  const remove = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: {} })
  await visit('/objectstore/buckets/settings', 'file%2Fname')
  control('Delete object file%2Fname').click()
  await ready('Type file%2Fname to confirm')
  expect(button('Delete').disabled).toBe(true)
  fill('Type file%2Fname to confirm', 'file%2Fname')
  await click('Delete')
  await ready('Deleted')
  expect(remove).toHaveBeenCalledWith(base + '/objectstore/buckets/settings/objects/file%252Fname', {
    headers: { 'X-Confirm': 'true' },
  })
})
it('validates hex bytes, reply subjects and headers before publishing', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  await visit('/core-nats#publish', 'Publish live message')
  await click('Hex Bytes')
  fill('Subject', 'orders.created')
  fill('Payload', 'bad')
  await ready('Invalid hex bytes')
  fill('Payload', '0a0b')
  fill('Reply-To (optional)', 'replies')
  await click('Add Header')
  await ready('Provide unique header names')
  fill('Header', 'Trace')
  fill('Header value', 'A1')
  await click('Publish live message')
  await ready('Message published successfully')
  expect(post).toHaveBeenCalledWith(base + '/core-nats/publish', {
    subject: 'orders.created',
    payload: '0a0b',
    payloadFormat: 'HexBytes',
    replyTo: 'replies',
    headers: { Trace: 'A1' },
  })
  expect(location.hash).toBe('')
})
it('buffers, formats, caps and clears live events and disconnects on unsubscribe', async () => {
  class Feed {
    static CLOSED = 2
    readyState = 1
    close = vi.fn()
    onmessage!: (event: { data: string }) => void
    onopen!: () => void
    onerror!: () => void
    constructor(readonly url: string) {
      feeds.push(this)
    }
    send(text: string, binary = false) {
      this.onmessage({
        data: JSON.stringify({
          subject: 'orders.created',
          receivedAt: snapshot.timestamp,
          payloadBase64: btoa(text),
          payloadSize: text.length,
          isBinary: binary,
        }),
      })
    }
  }
  const feeds: Feed[] = []
  vi.stubGlobal('EventSource', Feed)
  try {
    await visit('/core-nats', 'orders.created')
    enter('Subject pattern', 'orders.>')
    await click('Subscribe')
    await ready('Connecting')
    const [source] = feeds
    expect(source.url).toContain('subject=orders.%3E')
    source.onopen()
    await ready('Connected')
    source.onmessage({ data: 'invalid' })
    source.onmessage({ data: '{}' })
    source.send('{"qty":5}')
    await click('{"qty":5}')
    await click('Format JSON')
    await ready('"qty": 5')
    await click('Raw')
    await click('Pause')
    await ready('Resume')
    source.send('AB', true)
    await ready('1 waiting')
    expect(main().textContent).not.toContain('41 42')
    await click('Resume')
    await ready('41 42')
    change(control('Message cap') as HTMLInputElement, '2')
    await vi.waitFor(() => expect((control('Message cap') as HTMLInputElement).value).toBe('100'))
    await click('Clear messages')
    await ready('Waiting for messages')
    source.onerror()
    await ready('Reconnecting')
    source.onopen()
    await click('Unsubscribe')
    await ready('Not subscribed')
    expect(source.close).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('creates a stream with deduplicated subjects and validates its limits', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  await visit('/jetstream/streams', '245')
  await click('Create Stream')
  await ready('Retention Policy')
  fill('Name', 'SALES')
  await click('Create')
  await ready('At least one subject is required')
  fill('Subjects', 'sales.placed')
  control('Subjects').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await ready('sales.placed ×')
  fill('Subjects', 'sales.placed,sales.closed')
  fill('Replicas', '7')
  await click('Create')
  await vi.waitFor(() => expect(app.error).toContain('Replicas'))
  expect(post).not.toHaveBeenCalled()
  fill('Replicas', '1')
  await click('Create')
  await ready('Stream created')
  expect(post).toHaveBeenCalledWith(
    base + '/jetstream/streams',
    expect.objectContaining({
      name: 'SALES',
      subjects: ['sales.placed', 'sales.closed'],
      maxBytes: -1,
      replicas: 1,
    }),
  )
})
it('requests a sequence range then adds a filtered consumer', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  const read = vi.spyOn(apiClient, 'get')
  await visit('/jetstream/streams/ORDERS', 'orders.created')
  enter('Start sequence', '7')
  enter('Count', '101')
  await click('Browse')
  await vi.waitFor(() => expect(app.error).toContain('Count'))
  enter('Count', '10')
  await click('Browse')
  await vi.waitFor(() =>
    expect(read).toHaveBeenCalledWith(
      base + '/jetstream/streams/ORDERS/messages?startSequence=7&count=10',
      expect.anything(),
    ),
  )
  await click('Add Consumer')
  await ready('Deliver Policy')
  fill('Name', 'receipts')
  fill('Filter Subject', 'orders.created')
  await click('Create')
  await ready('Consumer created')
  expect(post).toHaveBeenCalledWith(
    base + '/jetstream/streams/ORDERS/consumers',
    expect.objectContaining({
      name: 'receipts',
      filterSubject: 'orders.created',
      maxDeliver: -1,
      ackPolicy: 'Explicit',
    }),
  )
})
it('purges only after confirming the stream name', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  await visit('/jetstream/streams/ORDERS', 'orders.created')
  await click('Purge')
  await ready('Type ORDERS to confirm')
  fill('Type ORDERS to confirm', 'ORDERS')
  const submit = document.querySelector<HTMLButtonElement>('dialog .formfoot button:last-child')!
  await vi.waitFor(() => expect(submit.disabled).toBe(false))
  submit.click()
  await ready('Messages purged')
  expect(post).toHaveBeenCalledWith(base + '/jetstream/streams/ORDERS/purge', null, {
    headers: { 'X-Confirm': 'true' },
  })
})
it('targets a service instance and displays a live reply', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { response: 'captured' } })
  await visit('/services', 'billing')
  await click('billing')
  await ready('billing.capture')
  expect(location.search).toContain('instance=primary')
  await click('Live service request')
  await ready('Send live request')
  expect(button('Send live request').disabled).toBe(true)
  await click('billing.capture')
  fill('Payload', 'invoice-22')
  await click('Send live request')
  await ready('captured')
  expect(post).toHaveBeenCalledWith(base + '/services/billing/test', {
    subject: 'billing.capture',
    payload: 'invoice-22',
  })
})
it('sends audit filters and drops the environment when global events are requested', async () => {
  const read = vi.spyOn(apiClient, 'get')
  await visit('/audit', 'Success')
  await click('Action type')
  await click('Test Invoke')
  await click('Resource type')
  await click('KV Key')
  await ready('Success')
  change(control('Scope') as HTMLSelectElement, 'all')
  await vi.waitFor(() =>
    expect(read).toHaveBeenCalledWith(
      '/audit/events?page=1&pageSize=50&actionType=TestInvoke&resourceType=KvKey',
      expect.anything(),
    ),
  )
  expect(location.search).toBe('?scope=all')
})
it('prevents duplicate environment grants and revokes an existing assignment', async () => {
  const remove = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: {} })
  const key = '/access-control/users/u/roles'
  pages[key] = [{ assignmentId: 'grant', roleId: 'r', roleName: 'Operator', environmentId: 'west' }]
  try {
    await visit('/admin/users', 'dispatcher')
    await click('Manage roles')
    await ready('Revoke')
    change(control('Role') as HTMLSelectElement, 'r')
    change(control('Assignment scope') as HTMLSelectElement, 'west')
    await ready('Role already assigned')
    expect(button('Assign role').disabled).toBe(true)
    await click('Revoke')
    await ready('from dispatcher')
    await click('Revoke')
    await ready('Access revoked')
    expect(remove).toHaveBeenCalledWith(key + '/grant')
  } finally {
    pages[key] = []
  }
})
it('lets admins create users only with a valid display name and password', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  await visit('/admin/users', 'dispatcher')
  await click('Create User')
  await click('Create')
  await ready('Enter a username')
  fill('Username', 'desk')
  fill('Display Name', 'Dispatch')
  fill('Password', 'x')
  await click('Create')
  await vi.waitFor(() => expect(app.error.toLowerCase()).toContain('password'))
  expect(post).not.toHaveBeenCalled()
  const value = crypto.randomUUID() + 'A!2'
  fill('Password', value)
  await click('Create')
  await ready('User created')
  expect(post).toHaveBeenCalledWith('/access-control/users', {
    username: 'desk',
    displayName: 'Dispatch',
    password: value,
  })
})
it('navigates a cluster with warnings and supports zoom, fit and keyboard selection', async () => {
  const key = base + '/monitoring/cluster/overview'
  const original = pages[key]
  pages[key] = {
    ...(original as object),
    servers: [server, { ...server, serverName: 'Replicated east node', serverId: 'east', status: 'Warning' }],
    topology: [
      {
        sourceNodeId: 'nats-west',
        targetNodeId: 'east',
        type: 'Route',
        status: 'Healthy',
        direction: 'Bidirectional',
        freshness: 'Live',
        safeLabel: 'Peer route',
      },
    ],
    warnings: [
      {
        severity: 'Warning',
        message: 'High memory',
        serverId: 'east',
        metricName: 'memory',
        currentValue: 92,
        thresholdValue: 90,
      },
    ],
  }
  try {
    await visit(base + '/monitoring/cluster', 'High memory')
    await ready('Peer route')
    expect(main().querySelectorAll('svg[aria-label="Cluster topology"] line')).toHaveLength(1)
    control('Replicated east node').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    )
    await vi.waitFor(() => expect(app.draft.server).toBe('east'))
    await click('+')
    await ready('115%')
    expect(main().querySelector('#mini-map')).toBeTruthy()
    await click('−')
    await ready('100%')
    await click('Fit')
    await ready('5%')
    await click('5%')
    await ready('100%')
  } finally {
    pages[key] = original
  }
})

it('navigates graph evidence and keeps the selected stream when changing filters', async () => {
  const path = base + '/relationships/map'
  const original = pages[path]
  pages[path] = {
    ...(original as object),
    depth: 1,
    omittedCounts: { collapsedNodes: 2 },
    nodes: [
      node,
      {
        ...node,
        isFocal: false,
        nodeId: 'c',
        resourceType: 'Consumer',
        resourceId: 'ORDERS/invoice',
        displayName: 'invoice',
        metadata: { pending: '3' },
      },
    ],
    edges: [
      {
        environmentId: 'west',
        edgeId: 'sc',
        sourceNodeId: 's',
        targetNodeId: 'c',
        relationshipType: 'Contains',
        direction: 'Outbound',
        confidence: 'High',
        freshness: 'Live',
        status: 'Healthy',
        observationKind: 'Observed',
        evidence: [
          { summary: 'Matched consumer', sourceModule: 'JetStream', safeFields: { stream: 'ORDERS' } },
        ],
      },
    ],
  }
  try {
    await visit(base + '/relationships', 'ORDERS')
    await click('ORDERS')
    await ready('Matched consumer')
    await click('invoice')
    await ready('pending · 3')
    await click('Expand branches')
    await ready('Matched consumer')
    expect(location.search).toContain('depth=2')
    change(control('Depth') as HTMLSelectElement, '3')
    enter('Node limit', '100')
    await click('Apply filters')
    await ready('Matched consumer')
    expect(location.search).toContain('maxNodes=100')
    expect(location.search).toContain('depth=3')
    await click('Clear filters')
    await ready('Matched consumer')
    expect(location.search).not.toContain('maxNodes')
    await click('Recenter')
    await ready('Matched consumer')
    await click('Open details')
    await ready('Message browser')
  } finally {
    pages[path] = original
  }
})
it('saves bookmarks, filters search results and opens a scoped resource', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  const read = vi.spyOn(apiClient, 'get')
  const result = {
    resourceId: 'ORDERS',
    resourceType: 'Stream',
    displayName: 'Order events',
    environmentId: 'west',
  }
  pages['/search'] = [result, { ...result, environmentId: 'missing', displayName: 'Old orders' }]
  try {
    await visit('/jetstream/streams/ORDERS', 'Message browser')
    control('Add bookmark').click()
    await ready('Bookmark added')
    expect(post).toHaveBeenCalledWith(
      '/bookmarks',
      expect.objectContaining({ resourceId: 'ORDERS', environmentId: 'west' }),
    )
    control('Search bookmarks').click()
    await ready('Filter by resource')
    fill('Search bookmarks', 'o')
    await ready('Enter at least two characters')
    fill('Search bookmarks', 'orders')
    await ready('Order events')
    document.querySelectorAll<HTMLInputElement>('dialog input[type=radio]')[2].click()
    await vi.waitFor(() =>
      expect(read).toHaveBeenCalledWith('/search?q=orders&type=Stream', expect.anything()),
    )
    await ready('Old orders')
    expect((control('Old orders') as HTMLButtonElement).disabled).toBe(true)
    control('Order events').click()
    await vi.waitFor(() => expect(app.dialog).toBe(''))
    expect(location.pathname).toBe('/jetstream/streams/ORDERS')
    expect(app.env).toBe('west')
  } finally {
    delete pages['/search']
  }
})
it('switches color mode and selects an environment by filtering its name', async () => {
  await visit('/dashboard', 'Top streams')
  const mode = document.documentElement.dataset.mode
  control('Toggle color scheme').click()
  await vi.waitFor(() => expect(localStorage.getItem('night-mode')).toBe(mode === 'dark' ? 'light' : 'dark'))
  control('Toggle navigation').click()
  await vi.waitFor(() => expect(app.collapsed).toBe(true))
  control('Toggle navigation').click()
  control('Select environment').click()
  await vi.waitFor(() => expect(app.selector).toBe(true))
  enter('Select environment', 'absent')
  await vi.waitFor(() => expect(document.querySelector('#choices')!.textContent).toContain('No environments'))
  enter('Select environment', 'we')
  await click('West')
  await vi.waitFor(() => expect(app.selector).toBe(false))
  expect(app.env).toBe('west')
})
it('subscribes to monitoring, ignores cross-environment samples and unsubscribes when leaving', async () => {
  const { HubConnectionBuilder, HubConnectionState } = await import('@microsoft/signalr')
  const receive = new Map<string, (data?: unknown) => void>()
  const invoke = vi.fn().mockResolvedValue(undefined)
  const stop = vi.fn().mockResolvedValue(undefined)
  const mock = {
    state: HubConnectionState.Connected,
    on: (name: string, handler: () => void) => receive.set(name, handler),
    onreconnecting: (handler: () => void) => receive.set('retry', handler),
    onreconnected: (handler: () => void) => receive.set('online', handler),
    onclose: (handler: () => void) => receive.set('close', handler),
    start: vi.fn().mockResolvedValue(undefined),
    invoke,
    stop,
  }
  vi.spyOn(HubConnectionBuilder.prototype, 'build').mockReturnValue(
    mock as unknown as import('@microsoft/signalr').HubConnection,
  )
  await visit('/monitoring', 'Connected')
  expect(invoke).toHaveBeenCalledWith('SubscribeToEnvironment', 'west')
  const update = receive.get('ReceiveMonitoringSnapshot')!
  const latest = {
    ...snapshot,
    timestamp: '2026-03-04T10:02:00Z',
    jetStream: { streamCount: 47, consumerCount: 22, totalMessages: 456, totalBytes: 900 },
  }
  update({ ...latest, environmentId: 'east', status: 'Foreign sample' })
  update({ ...latest, status: 'Local sample' })
  await ready('Local sample')
  expect(main().textContent).not.toContain('Foreign sample')
  await ready('Streams47')
  receive.get('retry')!()
  await ready('Reconnecting')
  receive.get('online')!()
  await ready('Connected')
  receive.get('close')!()
  await ready('Disconnected')
  await visit('/dashboard', 'Top streams')
  expect(invoke).toHaveBeenCalledWith('UnsubscribeFromEnvironment', 'west')
  expect(stop).toHaveBeenCalledOnce()
})

it('steps through traffic samples and links alerts to the affected consumer', async () => {
  const key = base + '/monitoring/dashboard'
  const original = pages[key]
  pages[key] = {
    environment: env,
    alerts: [
      { resourceType: 'Consumer', resourceName: 'ORDERS/invoice', message: 'Slow processing' },
      { resourceType: 'Server', resourceName: 'west', message: 'Storage warning' },
    ],
  }
  try {
    await visit('/dashboard', 'Slow processing')
    await vi.waitFor(() => expect(document.getElementById('plot')).toBeTruthy())
    expect(main().querySelector('a[href*="consumers/invoice"]')?.getAttribute('href')).toContain(
      'environmentId=west',
    )
    const plot = control('Traffic over time')
    const step = async (key: string, index: string) => {
      plot.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      await vi.waitFor(() => expect(plot.getAttribute('aria-valuenow')).toBe(index))
    }
    await step('ArrowLeft', '0')
    await step('ArrowRight', '1')
    await step('ArrowLeft', '0')
    await step('Escape', '1')
    change(control('Traffic history') as HTMLSelectElement, '30')
    await vi.waitFor(() => expect((control('Traffic history') as HTMLSelectElement).value).toBe('30'))
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 500, 200))
    plot.dispatchEvent(new PointerEvent('pointermove', { clientX: 5, bubbles: true }))
    await vi.waitFor(() => expect(plot.getAttribute('aria-valuenow')).toBe('0'))
  } finally {
    pages[key] = original
  }
})
it('keeps new requests out of an unselected environment', async () => {
  await visit('/dashboard', 'Top streams')
  control('Clear environment').click()
  await ready('Manage environments')
  const read = vi.spyOn(apiClient, 'get')
  const previous = pages['/environments']
  pages['/environments'] = { items: [] }
  try {
    for (const [path, resource] of Object.entries({
      '/jetstream/streams': 'streams',
      '/kv/buckets': 'KV buckets',
      '/objectstore/buckets': 'object store buckets',
      '/services': 'services',
      '/core-nats': 'NATS server info',
      '/monitoring': 'monitoring data',
    })) {
      go(path, '')
      await ready('Select an environment to view ' + resource)
      expect(app.env).toBe('')
    }
  } finally {
    pages['/environments'] = previous
  }
  expect(read.mock.calls.some(([url]) => url.startsWith(base + '/'))).toBe(false)
})
it('denies administrator routes to readers and permits only the audit route to auditors', async () => {
  const user = app.user!
  const roles = user.roles
  try {
    user.roles = ['ReadOnly']
    await visit('/admin/users', 'Access denied')
    await visit('/audit', 'Access denied')
    user.roles = ['Auditor']
    await visit('/audit', 'Success')
    await visit('/admin/users', 'Access denied')
    await visit('/unknown', 'Page not found')
  } finally {
    user.roles = roles
  }
})
it('preserves the current search while paging stream results', async () => {
  const path = base + '/jetstream/streams'
  const original = pages[path]
  pages[path] = { items: [stream], totalCount: 200, pageSize: 20 }
  try {
    await visit('/jetstream/streams?search=ord', '245')
    expect(button('Previous').disabled).toBe(true)
    await click('Next')
    await ready('245')
    expect(location.search).toContain('page=2')
    await click('6')
    await ready('245')
    expect(location.search).toContain('page=6')
    await click('Previous')
    await ready('245')
    expect(location.search).toContain('page=5')
    expect(location.search).toContain('search=ord')
  } finally {
    pages[path] = original
  }
})
it('updates stream limits without sending immutable policies', async () => {
  const path = base + '/jetstream/streams/ORDERS'
  const original = pages[path]
  pages[path] = {
    info: stream,
    config: { ...stream, replicas: 1, maxMessages: 10, maxBytes: -1, denyPurge: true },
    consumers: [],
  }
  const put = vi.spyOn(apiClient, 'put').mockResolvedValue({ data: {} })
  try {
    await visit('/jetstream/streams/ORDERS', 'Message browser')
    expect(button('Purge')).toBeUndefined()
    await click('Edit')
    await click('orders.> ×')
    fill('Subjects', 'sales.>')
    fill('Max Messages', '50')
    await click('Update')
    await ready('Stream updated')
    expect(put).toHaveBeenCalledWith(path, {
      subjects: ['sales.>'],
      replicas: 1,
      maxMessages: 50,
      maxBytes: -1,
      description: undefined,
    })
  } finally {
    pages[path] = original
  }
})
it('validates KV retention and encodes a new Unicode value', async () => {
  const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: {} })
  const put = vi.spyOn(apiClient, 'put').mockResolvedValue({ data: {} })
  await visit('/kv/buckets', 'settings')
  await click('Create Bucket')
  await ready('Bucket Name')
  fill('Bucket Name', 'prefs')
  fill('History', '65')
  await click('Create')
  await vi.waitFor(() => expect(app.error).toContain('History'))
  fill('History', '10')
  fill('Max Bytes', '2048')
  fill('Max Value Size', '256')
  fill('TTL (seconds)', '600')
  await click('Create')
  await ready('Bucket created')
  expect(post).toHaveBeenCalledWith(base + '/kv/buckets', {
    bucketName: 'prefs',
    history: 10,
    maxBytes: 2048,
    maxValueSize: 256,
    ttl: 600,
  })
  await visit('/kv/buckets/settings', 'color')
  await click('Add Key')
  await ready('Value')
  await click('Create')
  await ready('A valid key is required')
  fill('Key', 'city')
  fill('Value', 'Köln')
  await click('Create')
  await ready('Value saved')
  expect(put).toHaveBeenCalledWith(base + '/kv/buckets/settings/keys/city', {
    value: 'S8O2bG4=',
    expectedRevision: undefined,
  })
})
it('rejects lossy changes to a Latin-1 key and hides editing for an invalid payload', async () => {
  const route = '/kv/buckets/settings/keys/color'
  const original = pages[base + route]
  try {
    pages[base + route] = { value: btoa('ÿ'), revision: 4 }
    await visit(route, 'Edit as Latin-1')
    await click('Edit as Latin-1')
    await ready('Updating revision')
    fill('Value', '水')
    await click('Update')
    await ready('Only Latin-1')
    pages[base + route] = { value: '!!', revision: 5 }
    await visit(route, '!!')
    expect(button('Edit')).toBeUndefined()
    expect(button('Edit as Latin-1')).toBeUndefined()
  } finally {
    pages[base + route] = original
  }
})
it('clears a removed environment and does not send an empty id', async () => {
  const remove = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: {} })
  await visit('/environments', 'Register Environment')
  control('Actions for West').click()
  await click('Delete')
  await ready('Remove West')
  document.querySelector<HTMLButtonElement>('dialog .formfoot button:last-child')!.click()
  await vi.waitFor(() => expect(app.env).toBe(''))
  expect(remove).toHaveBeenCalledWith(base)
})
it('shows service stats by name and warns when the requested instance disappeared', async () => {
  const key = base + '/services/billing'
  pages[key] = { ...service, stats: { numRequests: 42, numErrors: 3, processingTime: '1.2 ms' } }
  try {
    await visit('/services/billing', '1.2 ms')
    await visit('/services/billing?instance=old', 'Service instance not found')
    expect(button('Live service request')).toBeUndefined()
  } finally {
    pages[key] = service
  }
})
it('pans and recenters an enlarged graph and releases mouse capture', async () => {
  await visit(base + '/monitoring/cluster', 'West node')
  await click('+')
  await ready('115%')
  const viewport = document.querySelector<HTMLElement>('.mapscroll')!
  const overview = document.getElementById('mini-map')!
  viewport.scrollTo = vi.fn()
  viewport.scrollBy = vi.fn()
  viewport.setPointerCapture = vi.fn()
  vi.spyOn(overview, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100))
  overview.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 50 }))
  await vi.waitFor(() => expect(viewport.scrollTo).toHaveBeenCalledOnce())
  control('Cluster topology').dispatchEvent(
    new PointerEvent('pointerdown', { pointerType: 'mouse', pointerId: 5, bubbles: true }),
  )
  viewport.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
  viewport.dispatchEvent(new PointerEvent('lostpointercapture'))
  viewport.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
  expect(viewport.setPointerCapture).toHaveBeenCalledWith(5)
  expect(viewport.scrollBy).toHaveBeenCalledOnce()
})

it('removes a saved stream and keeps unavailable bookmarks disabled', async () => {
  const remove = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: {} })
  const saved = {
    resourceId: 'ORDERS',
    resourceType: 'Stream',
    id: 'my-stream',
    displayName: 'Sales',
    environmentId: 'west',
  }
  pages['/bookmarks'] = [saved, { ...saved, id: 'old', environmentId: 'retired', displayName: 'Archived' }]
  try {
    await visit('/jetstream/streams/ORDERS', 'Message browser')
    control('Search bookmarks').click()
    await ready('Archived')
    expect((control('Archived') as HTMLButtonElement).disabled).toBe(true)
    control('Remove Sales').click()
    await ready('Bookmark removed')
    expect(remove).toHaveBeenCalledWith('/bookmarks/my-stream')
    await vi.waitFor(() => expect(control('Remove bookmark')).toBeTruthy())
    control('Remove bookmark').click()
    await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(2))
  } finally {
    pages['/bookmarks'] = []
  }
})
it('filters active subjects and opens the relationship map for a subscription', async () => {
  await visit('/core-nats', 'orders.created')
  enter('Filter subjects', 'missing')
  await ready('No subjects match your filter')
  enter('Filter subjects', 'orders')
  await click('Use')
  await vi.waitFor(() =>
    expect((control('Subject pattern') as HTMLInputElement).value).toBe('orders.created'),
  )
  document.querySelector<HTMLButtonElement>('tbody [aria-label="View Relationships"]')!.click()
  await ready('Map filters')
  expect(location.search).toContain('resourceType=Subject')
  expect(location.search).toContain('resourceId=orders.created')
})
it('keeps relationship results from a different environment out of the graph', async () => {
  const path = base + '/relationships/map'
  const original = pages[path]
  pages[path] = {
    ...(original as object),
    environmentId: 'east',
    nodes: [{ ...node, environmentId: 'east' }],
  }
  try {
    await visit(base + '/relationships?resourceType=Stream&resourceId=ORDERS', 'No matching relationships')
    expect(control('Relationship graph')).toBeNull()
  } finally {
    pages[path] = original
  }
})
it('shows missing monitoring configuration without attempting a live subscription', async () => {
  const get = apiClient.defaults.adapter
  apiClient.defaults.adapter = async (config) => {
    if (config.url?.includes('/metrics/history')) throw { response: { status: 400 } }
    return { config, status: 200, statusText: 'OK', headers: {}, data: pages[config.url!.split('?')[0]] }
  }
  try {
    await visit('/monitoring', 'Configure a monitoring URL in Environments')
    expect(app.onLeave).toBeNull()
    await visit('/dashboard', 'Configure a monitoring URL to see traffic.')
    expect(control('Traffic over time')).toBeNull()
  } finally {
    apiClient.defaults.adapter = get
  }
})
it('reports unavailable cluster observations instead of drawing stale nodes', async () => {
  const key = base + '/monitoring/cluster/overview'
  const original = pages[key]
  pages[key] = { ...(original as object), status: 'Unavailable' }
  try {
    await visit(base + '/monitoring/cluster', 'Cluster monitoring unavailable')
    expect(control('Cluster topology')).toBeNull()
  } finally {
    pages[key] = original
  }
})
