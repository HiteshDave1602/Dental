import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
  ],
  build: {
    // F-07: strip console.* and debugger from production bundles so no internal
    // error detail (URLs, response bodies) leaks to end-user DevTools. Terser's
    // drop_console handles all positions (statements, arrow bodies, etc.)
    // without corrupting the output.
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
      },
    },
  },
  server: {
    port: 5174,
    // Docker Desktop on Windows often doesn't propagate native file-change
    // events from bind-mounted volumes, so Vite never sees edits. Polling the
    // filesystem guarantees HMR/full-reload triggers on every save.
    watch: {
      usePolling: true,
      interval: 300,
    },
    // Fail loudly if 5174 is taken instead of silently moving to the next free
    // port. A different port is a different origin, which the /api proxy below
    // doesn't fix by itself for anything that bypasses it (see assetUrl in
    // src/Script/api.js) — better to see "port in use" than a mystery CORS error.
    strictPort: true,
    // The live API permits the deployed frontend origin but rejects localhost.
    // During local development Vite forwards same-origin /api requests to it,
    // so the browser never makes a cross-origin request. API_PROXY_TARGET has
    // no VITE_ prefix on purpose: it is dev-server config, never bundled.
    proxy: {
      '/api': {
        target: loadEnv(mode, process.cwd(), '').API_PROXY_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
}))
