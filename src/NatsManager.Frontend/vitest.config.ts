import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

const buildTests = ['src/precompression.test.ts']

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'app',
          // Reuse jsdom workers while keeping each test file in its own VM context.
          pool: 'vmThreads',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: buildTests,
        },
      },
      // Rolldown's native bindings reject Vite plugin objects from another VM context.
      { extends: true, test: { name: 'build', pool: 'forks', include: buildTests } },
    ],
    coverage: {
      provider: 'v8',
      // SonarQube analyses from the repository root, so LCOV paths must be relative to it.
      reporter: ['text', ['lcov', { projectRoot: '../..' }]],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test-setup.ts', 'src/main.tsx', 'src/vite-env.d.ts'],
    },
  },
})
