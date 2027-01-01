import { brotliCompressSync, gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import { makePlugin } from '@weft/vite'

const backendTarget =
  process.env.services__backend__http__0 || process.env.services__backend__https__0 || 'http://localhost:5062'

function precompress(): Plugin {
  return {
    name: 'precompress',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.fileName === 'index.html' || !/\.(html|js|css)$/.test(file.fileName)) continue
          const bytes = file.type === 'chunk' ? file.code : file.source
          this.emitFile({ type: 'asset', fileName: file.fileName + '.gz', source: gzipSync(bytes, { level: 6 }) })
          this.emitFile({ type: 'asset', fileName: file.fileName + '.br', source: brotliCompressSync(bytes) })
        }
      },
    },
  }
}

export default defineConfig({
  plugins: [makePlugin(), precompress()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: Number.parseInt(process.env.PORT || '5173', 10),
    proxy: {
      '/api': {
        target: backendTarget,
        changeOrigin: true,
        secure: false,
      },
      '/hubs': {
        target: backendTarget,
        changeOrigin: true,
        secure: false,
        ws: true,
      },
      '/signin-oidc': {
        target: backendTarget,
        changeOrigin: true,
        secure: false,
      },
      '/signout-callback-oidc': {
        target: backendTarget,
        changeOrigin: true,
        secure: false,
      },
    },
  },
  build: {
    outDir: 'dist',
  },
})
