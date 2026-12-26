import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    // Most of the run used to be spent starting jsdom and re-importing Mantine for each test
    // file. VM threads reuse the worker and its loaded dependencies, and still give every file
    // its own global scope and module graph, so mocks and DOM state do not leak between files.
    pool: 'vmThreads',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test-setup.ts'],
    coverage: {
      provider: 'v8',
      // SonarQube analyses from the repository root, so LCOV paths must be relative to it.
      reporter: ['text', ['lcov', { projectRoot: '../..' }]],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test-setup.ts', 'src/main.tsx', 'src/vite-env.d.ts'],
    },
  },
})
