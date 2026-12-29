import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { 'react-compiler-runtime': 'react/compiler-runtime' },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'bench-runtime',
          pool: 'forks',
          include: ['benchmarks/runtime.bench.test.tsx'],
        },
      },
      {
        extends: true,
        test: {
          name: 'bench-bundle',
          pool: 'forks',
          include: ['benchmarks/bundle.bench.test.ts'],
        },
      },
    ],
  },
});
