import { brotliCompressSync, gzipSync } from 'node:zlib'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ColorSchemeScript } from '@mantine/core'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const backendTarget =
  process.env.services__backend__http__0 || process.env.services__backend__https__0 || 'http://localhost:5062'

function mantineColorSchemePlugin(): Plugin {
  const scriptHtml = renderToStaticMarkup(
    createElement(ColorSchemeScript, { defaultColorScheme: 'auto' }),
  )
  return {
    name: 'mantine-color-scheme-script',
    generateBundle() {
      const source = scriptHtml.slice(scriptHtml.indexOf('>') + 1, scriptHtml.lastIndexOf('</script>'))
      this.emitFile({ type: 'asset', fileName: 'assets/color-scheme.js', source })
    },
    transformIndexHtml(html, context) {
      if (!context.bundle) return html.replace('<head>', '<head>' + scriptHtml)
      return html.replace('<head>', '<head><script src="/assets/color-scheme.js"></script>')
    },
  }
}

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
  plugins: [react(), mantineColorSchemePlugin(), precompress()],
  resolve: {
    // XYFlow imports the compatibility package for React versions before 19.
    alias: { 'react-compiler-runtime': 'react/compiler-runtime' },
  },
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
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: 'tanstack-db', test: /node_modules\/@tanstack\/(db|react-db)\// },
            // Claim startup dependencies first so the authenticated shell stays lazy.
            { name: 'core', test: /\/src\/main\.tsx$/ },
            { name: 'shell', test: /\/src\/shared\/AppLayout\.tsx$/ },
            { name: 'signalr', test: /node_modules\/@microsoft\/signalr\// },
          ],
        },
      },
    },
  },
})
