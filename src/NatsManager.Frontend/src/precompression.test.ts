import { brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib'
import { build } from 'vite'

async function buildFrontend() {
  const bundle = await build({ logLevel: 'silent', build: { write: false } })
  if (!('output' in bundle)) throw new Error('Expected one production bundle')
  const files = new Map(
    bundle.output.map((file) => [file.fileName, Buffer.from(file.type === 'chunk' ? file.code : file.source)]),
  )
  const chunks = new Map(
    bundle.output.filter((file) => file.type === 'chunk').map((chunk) => [chunk.fileName, chunk]),
  )
  return { files, chunks }
}

let production: Awaited<ReturnType<typeof buildFrontend>>
beforeAll(async () => {
  production = await buildFrontend()
}, 30_000)

it('leaves the SPA entry document uncompressed for per-response CSP nonces', () => {
  const { files } = production
  expect(files.get('index.html')!.toString()).toContain('<html lang="en">')
  expect(files.has('index.html.gz')).toBe(false)
  expect(files.has('index.html.br')).toBe(false)
})

it('ships byte-identical gzip and Brotli variants for production scripts and styles', () => {
  const { files } = production
  for (const extension of ['.js', '.css']) {
    const originals = [...files.keys()].filter((name) => name.endsWith(extension))
    expect(originals.length).toBeGreaterThan(0)
    for (const name of originals) {
      expect(files.has(name + '.gz'), name + '.gz').toBe(true)
      expect(files.has(name + '.br'), name + '.br').toBe(true)
      const original = files.get(name)!
      expect(gunzipSync(files.get(name + '.gz')!).equals(original), name).toBe(true)
      expect(brotliDecompressSync(files.get(name + '.br')!).equals(original), name).toBe(true)
    }
  }
})

it('keeps every shipped JavaScript gzip within 5% of optimal compression', () => {
  const { files, chunks } = production
  expect(chunks.size).toBeGreaterThan(0)
  for (const name of chunks.keys()) {
    const reference = gzipSync(files.get(name)!, { level: 6 })
    expect(files.get(name + '.gz')!.length, name + '.gz').toBeLessThanOrEqual(reference.length * 1.05)
  }
})

it('keeps authenticated dependencies off login and Monitoring dependencies off the dashboard', () => {
  const { files, chunks } = production
  const html = new DOMParser().parseFromString(files.get('index.html')!.toString(), 'text/html')
  const scripts = html.querySelectorAll<HTMLScriptElement | HTMLLinkElement>(
    'script[type="module"][src], link[rel="modulepreload"], link[rel="preload"][as="script"]',
  )
  const loaded = new Set(Array.from(scripts, (el) => new URL('src' in el ? el.src : el.href).pathname.slice(1)))

  function chunksFor(module: string) {
    const matches = [...chunks.values()].filter((chunk) =>
      chunk.moduleIds.some((id) => id.replaceAll('\\', '/').includes(module)),
    )
    expect(matches.length, module).toBeGreaterThan(0)
    return matches.map((chunk) => chunk.fileName)
  }

  // Follow static imports transitively, leaving dynamic imports for navigation or user intent.
  function followImports() {
    for (const name of loaded) {
      const chunk = chunks.get(name)
      if (!chunk) throw new Error('Missing production chunk: ' + name)
      for (const dependency of chunk.imports) loaded.add(dependency)
    }
  }

  chunksFor('/node_modules/effect/')
  chunksFor('/node_modules/@weft/')
  followImports()
  for (const name of chunksFor('/src/features/auth/LoginPage.ts')) expect(loaded.has(name)).toBe(true)
  for (const module of ['/src/shared/AppLayout.ts']) {
    for (const name of chunksFor(module)) expect(loaded.has(name), module + ' on login').toBe(false)
  }

  for (const name of [
    ...chunksFor('/src/shared/AppLayout.ts'),
    ...chunksFor('/src/features/dashboard/DashboardPage.ts'),
  ]) {
    loaded.add(name)
  }
  followImports()
  for (const module of ['/src/features/monitoring/MonitoringPage.ts', '@microsoft/signalr/']) {
    for (const name of chunksFor(module)) expect(loaded.has(name), module + ' on dashboard').toBe(false)
  }
})
