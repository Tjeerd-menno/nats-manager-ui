import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface BenchmarkStats {
  id: string;
  name: string;
  unit: string;
  warmupRuns: number;
  measuredRuns: number;
  min: number;
  median: number;
  mean: number;
  p95: number;
  max: number;
  stddev: number;
  samples: number[];
  extra?: Record<string, number | string>;
}

export function computeStats(
  id: string,
  name: string,
  unit: string,
  samples: number[],
  warmupRuns: number,
  extra?: Record<string, number | string>,
): BenchmarkStats {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;
  const mid = Math.floor(n / 2);
  const median = n % 2 === 0 ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2 : (sorted[mid] ?? 0);
  const p95Index = Math.min(n - 1, Math.ceil(n * 0.95) - 1);
  const variance = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;

  return {
    id,
    name,
    unit,
    warmupRuns,
    measuredRuns: n,
    min: round(sorted[0] ?? 0),
    median: round(median),
    mean: round(mean),
    p95: round(sorted[p95Index] ?? 0),
    max: round(sorted[n - 1] ?? 0),
    stddev: round(Math.sqrt(variance)),
    samples: samples.map(round),
    extra,
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function measureSync(
  id: string,
  name: string,
  warmupRuns: number,
  measuredRuns: number,
  fn: () => void,
  beforeEachRun?: () => void,
  extra?: Record<string, number | string>,
): BenchmarkStats {
  for (let i = 0; i < warmupRuns; i += 1) {
    beforeEachRun?.();
    fn();
  }
  const samples: number[] = [];
  for (let i = 0; i < measuredRuns; i += 1) {
    beforeEachRun?.();
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  return computeStats(id, name, 'ms', samples, warmupRuns, extra);
}

export async function measureAsync(
  id: string,
  name: string,
  warmupRuns: number,
  measuredRuns: number,
  fn: () => Promise<void>,
  beforeEachRun?: () => void | Promise<void>,
  extra?: Record<string, number | string>,
): Promise<BenchmarkStats> {
  for (let i = 0; i < warmupRuns; i += 1) {
    await beforeEachRun?.();
    await fn();
  }
  const samples: number[] = [];
  for (let i = 0; i < measuredRuns; i += 1) {
    await beforeEachRun?.();
    const start = performance.now();
    await fn();
    samples.push(performance.now() - start);
  }
  return computeStats(id, name, 'ms', samples, warmupRuns, extra);
}

export function recordResult(stats: BenchmarkStats): void {
  const extraStr = stats.extra ? ` | ${JSON.stringify(stats.extra)}` : '';
  console.log(
    `[BENCH] ${stats.id} (${stats.name}): median=${stats.median}${stats.unit} mean=${stats.mean}${stats.unit} p95=${stats.p95}${stats.unit} min=${stats.min}${stats.unit} max=${stats.max}${stats.unit} stddev=${stats.stddev}${stats.unit} (n=${stats.measuredRuns}, warmup=${stats.warmupRuns})${extraStr}`,
  );
}

export function writeResultsIfRequested(envVar: string, results: BenchmarkStats[]): void {
  const outPath = process.env[envVar];
  if (!outPath) return;
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({
    timestamp: new Date().toISOString(),
    node: process.version,
    results,
  }, null, 2));
}
