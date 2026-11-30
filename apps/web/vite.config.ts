import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Connect, Plugin } from 'vite'
import { isMarketingPath } from './src/marketing/paths.ts'
import { NO_FLASH_SCRIPT } from './src/theme/no-flash.ts'

/** Inlines the theme script in <head> so the right theme paints before any JS bundle loads. */
function noFlashScript(): Plugin {
  return {
    name: 'autodm:no-flash-script',
    transformIndexHtml: () => [{ tag: 'script', children: NO_FLASH_SCRIPT, injectTo: 'head-prepend' }],
  }
}

/** `vite preview` mirror of the Hostinger .htaccess: app routes get app.html, marketing pages stay static. */
function spaFallback(): Plugin {
  const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
    const url = new URL(req.url ?? '/', 'http://local')
    const isPage = (req.method === 'GET' || req.method === 'HEAD') && !/\.[a-z0-9]+$/i.test(url.pathname)
    const isInternal = /^\/(@|assets\/|src\/|node_modules\/)/.test(url.pathname)
    if (isPage && !isInternal && !isMarketingPath(url.pathname)) req.url = '/app.html'
    next()
  }
  return {
    name: 'autodm:spa-fallback',
    configurePreviewServer: (server) => {
      server.middlewares.use(rewrite)
    },
  }
}

export default defineConfig({
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true, routeFileIgnorePattern: '\\.test\\.' }),
    react(),
    tailwindcss(),
    noFlashScript(),
    spaFallback(),
  ],
  server: {
    // Fixed port so AutoDM never lands on whatever another local project left free (5173/5174 are often taken).
    port: 5180,
    strictPort: true,
    // Live Instagram testing from this computer: one secure tunnel address (cloudflared) serves the website and,
    // through this proxy, the API, so Meta's login return and webhooks reach the local API on 8787.
    allowedHosts: ['.trycloudflare.com'],
    proxy: Object.fromEntries(['/v1', '/api', '/webhooks', '/meta'].map((path) => [path, 'http://localhost:8787'])),
  },
  build: { manifest: true },
})
