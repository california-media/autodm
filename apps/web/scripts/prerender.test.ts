// @vitest-environment node
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { NO_FLASH_SCRIPT } from '../src/theme/no-flash.ts'
import { prerender } from './prerender.ts'

const sha256b64 = (s: string) => createHash('sha256').update(s).digest('base64')

let dist: string
const read = (p: string) => readFileSync(join(dist, p), 'utf8')

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'autodm-prerender-'))
  dist = join(root, 'dist')
  mkdirSync(join(dist, '.vite'), { recursive: true })
  mkdirSync(join(dist, 'assets'))
  writeFileSync(join(dist, 'index.html'), '<!doctype html><html><head></head><body><div id="root"></div></body></html>')
  writeFileSync(join(dist, 'assets', 'app-abc.css'), 'body{}')
  writeFileSync(
    join(dist, '.vite', 'manifest.json'),
    JSON.stringify({ 'index.html': { file: 'assets/index-x.js', css: ['assets/app-abc.css'], isEntry: true } }),
  )
  const ssrEntry = join(root, 'render.mjs')
  writeFileSync(
    ssrEntry,
    `export const MARKETING_PATHS = ['/']
     export function renderMarketingPage(path) {
       return { html: '<main><h1>Hello & welcome</h1></main>', title: 'AutoDM <test>', description: 'Say "hi"' }
     }`,
  )
  await prerender({ distDir: dist, ssrEntry, apiOrigin: 'https://api.example.test' })
})

describe('prerender', () => {
  it('keeps the SPA shell as app.html and does not publish the build manifest', () => {
    expect(existsSync(join(dist, 'app.html'))).toBe(true)
    expect(existsSync(join(dist, '.vite'))).toBe(false)
  })

  it('writes the landing page as static HTML with CSS and no JS bundle', () => {
    const home = read('index.html')
    expect(home).toContain('<h1')
    expect(home).toContain('/assets/app-abc.css')
    expect(home).not.toMatch(/<script[^>]+src=/)
    expect(home).toContain(`<script>${NO_FLASH_SCRIPT}</script>`)
    expect(home).toContain('<title>AutoDM &lt;test&gt;</title>')
    expect(home).toContain('content="Say &quot;hi&quot;"')
  })

  it('writes a Hostinger .htaccess with SPA fallback and a CSP matching the inline script', () => {
    const ht = read('.htaccess')
    expect(ht).toContain('RewriteRule ^ /app.html [L]')
    expect(ht).toContain("connect-src 'self' https://api.example.test")
    expect(ht).toContain(`'sha256-${sha256b64(NO_FLASH_SCRIPT)}'`)
    expect(ht).not.toContain('__')
  })

  it('avoids <If> (unreliable on LiteSpeed) and lets missing assets 404 (final review #5)', () => {
    const ht = read('.htaccess')
    expect(ht).not.toMatch(/<If\b/)
    const fallback = ht.indexOf('RewriteRule ^ /app.html [L]')
    const assetGuard = ht.indexOf('RewriteCond %{REQUEST_URI} !^/assets/')
    expect(assetGuard).toBeGreaterThan(-1)
    expect(assetGuard).toBeLessThan(fallback)
    expect(read('assets/.htaccess')).toContain('Cache-Control "public, max-age=31536000, immutable"')
  })
})
