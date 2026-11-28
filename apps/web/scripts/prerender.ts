import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { NO_FLASH_SCRIPT } from '../src/theme/no-flash.ts'

interface SsrModule {
  MARKETING_PATHS: readonly string[]
  renderMarketingPage(path: string): { html: string; title: string; description: string }
}

interface ManifestChunk {
  file: string
  css?: string[]
  isEntry?: boolean
}

const TEMPLATE = fileURLToPath(new URL('../htaccess.template', import.meta.url))

const ASSETS_HTACCESS = `<IfModule mod_headers.c>
  Header set Cache-Control "public, max-age=31536000, immutable"
</IfModule>
`

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function pageHtml(opts: { html: string; title: string; description: string; css: string[] }): string {
  const styles = opts.css.map((href) => `<link rel="stylesheet" href="/${href}" />`).join('')
  return `<!doctype html>
<html lang="en" dir="ltr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light dark" />
    <title>${escapeHtml(opts.title)}</title>
    <meta name="description" content="${escapeHtml(opts.description)}" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <script>${NO_FLASH_SCRIPT}</script>
    ${styles}
  </head>
  <body>
    <div id="root">${opts.html}</div>
  </body>
</html>
`
}

/**
 * Post-build step for Hostinger static hosting:
 *  1. the SPA shell becomes app.html (served for every app route by .htaccess),
 *  2. marketing pages are written as static HTML (no JS) at their own paths,
 *  3. .htaccess gets the API origin and the CSP hash of the inline theme script.
 */
export async function prerender(opts: { distDir: string; ssrEntry: string; apiOrigin: string }): Promise<void> {
  const manifest = JSON.parse(readFileSync(join(opts.distDir, '.vite', 'manifest.json'), 'utf8')) as Record<
    string,
    ManifestChunk
  >
  const css = manifest['index.html']?.css ?? []

  renameSync(join(opts.distDir, 'index.html'), join(opts.distDir, 'app.html'))

  const ssr = (await import(pathToFileURL(opts.ssrEntry).href)) as SsrModule
  for (const path of ssr.MARKETING_PATHS) {
    const page = ssr.renderMarketingPage(path)
    const file = path === '/' ? join(opts.distDir, 'index.html') : join(opts.distDir, path, 'index.html')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, pageHtml({ ...page, css }))
  }

  const hash = createHash('sha256').update(NO_FLASH_SCRIPT).digest('base64')
  const htaccess = readFileSync(TEMPLATE, 'utf8')
    .replaceAll('__API_ORIGIN__', new URL(opts.apiOrigin).origin)
    .replaceAll('__NO_FLASH_SHA256__', hash)
  writeFileSync(join(opts.distDir, '.htaccess'), htaccess)
  // Hashed build assets never change: cache them for a year. A nested .htaccess is the portable way
  // to scope this (LiteSpeed's support for <If> expressions is unreliable).
  mkdirSync(join(opts.distDir, 'assets'), { recursive: true })
  writeFileSync(join(opts.distDir, 'assets', '.htaccess'), ASSETS_HTACCESS)

  // The build manifest was only needed here; don't publish it.
  rmSync(join(opts.distDir, '.vite'), { recursive: true, force: true })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const apiOrigin = process.env.VITE_API_URL
  if (!apiOrigin) {
    console.error('VITE_API_URL must be set to build the site (used for the Content-Security-Policy).')
    process.exit(1)
  }
  const root = fileURLToPath(new URL('..', import.meta.url))
  await prerender({ distDir: join(root, 'dist'), ssrEntry: join(root, 'dist-ssr', 'render.js'), apiOrigin })
  console.log('Prerendered marketing pages and wrote dist/.htaccess')
}
