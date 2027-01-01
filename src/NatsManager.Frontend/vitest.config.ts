import { fileURLToPath } from 'node:url'
import { makePlugin } from '@weft/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    {
      // Weft also resolves cached CSS imports as root-relative IDs. Vitest on Windows needs a drive letter.
      name: 'weft-test-paths',
      enforce: 'pre',
      resolveId(id) {
        if (id.startsWith('/src/') && id.endsWith('.weft.css')) {
          return fileURLToPath(new URL('.' + id, import.meta.url)).replaceAll('\\', '/')
        }
      },
    },
    makePlugin(),
  ],
  test: {
    globals: true,
    environment: 'jsdom',
    pool: 'forks',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // SonarQube analyses from the repository root, so LCOV paths must be relative to it.
      reporter: ['text', ['lcov', { projectRoot: '../..' }]],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/main.ts'],
    },
  },
})
