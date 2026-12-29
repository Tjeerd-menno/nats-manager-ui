import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { computeStats, recordResult, writeResultsIfRequested, type BenchmarkStats } from './bench-utils';

const results: BenchmarkStats[] = [];

afterAll(() => {
  writeResultsIfRequested('BENCH_BUNDLE_OUT', results);
});

it('B2-bundle: measures ClusterObservabilityPage initial static JS+CSS payload bytes', async () => {
  const runs = 3;
  const rawSamples: number[] = [];
  const gzipSamples: number[] = [];
  let loadedFiles: string[] = [];

  for (let i = 0; i < runs; i += 1) {
    const bundle = await build({ logLevel: 'silent', build: { write: false } });
    if (!('output' in bundle)) throw new Error('Expected single production bundle');

    const files = new Map(
      bundle.output.map((file) => [
        file.fileName,
        Buffer.from(file.type === 'chunk' ? file.code : file.source),
      ]),
    );
    const chunks = new Map(
      bundle.output
        .filter((file) => file.type === 'chunk')
        .map((chunk) => [chunk.fileName, chunk]),
    );

    const entryChunk = [...chunks.values()].find((chunk) =>
      chunk.moduleIds.some((id) =>
        id.replaceAll('\\', '/').includes('/src/features/monitoring/cluster-observability/ClusterObservabilityPage.tsx'),
      ),
    );
    if (!entryChunk) throw new Error('ClusterObservabilityPage chunk not found');

    // Follow all static JS imports and imported CSS reachable on initial mount of ClusterObservabilityPage,
    // excluding shared app shell / react chunks already loaded before navigating to this route.
    const visitedChunks = new Set<string>([entryChunk.fileName]);
    const visitedCss = new Set<string>();

    for (const fileName of visitedChunks) {
      const chunk = chunks.get(fileName);
      if (!chunk) continue;
      for (const dep of chunk.imports) {
        if (dep.includes('/react-') || dep.includes('/core-') || dep.includes('/shell-') || dep.includes('/rolldown-runtime-')) {
          continue;
        }
        visitedChunks.add(dep);
      }
      const cssFiles = chunk.viteMetadata?.importedCss;
      if (cssFiles) {
        for (const css of cssFiles) visitedCss.add(css);
      }
    }

    const allRouteAssets = [...visitedChunks, ...visitedCss].sort();
    loadedFiles = allRouteAssets;

    let totalRaw = 0;
    let totalGzip = 0;
    for (const name of allRouteAssets) {
      const bytes = files.get(name);
      if (!bytes) continue;
      totalRaw += bytes.length;
      totalGzip += gzipSync(bytes, { level: 6 }).length;
    }

    rawSamples.push(totalRaw);
    gzipSamples.push(totalGzip);
  }

  const rawStats = computeStats(
    'B2-bundle-raw',
    'ClusterObservabilityPage initial static route JS+CSS (raw bytes)',
    'bytes',
    rawSamples,
    0,
    { gzipBytes: gzipSamples[0] ?? 0, assetCount: loadedFiles.length, assets: loadedFiles.join(', ') },
  );
  const gzipStats = computeStats(
    'B2-bundle-gzip',
    'ClusterObservabilityPage initial static route JS+CSS (gzip bytes)',
    'bytes',
    gzipSamples,
    0,
    { rawBytes: rawSamples[0] ?? 0, assetCount: loadedFiles.length },
  );

  recordResult(rawStats);
  recordResult(gzipStats);
  results.push(rawStats, gzipStats);
  expect(rawStats.median).toBeGreaterThan(0);
});
