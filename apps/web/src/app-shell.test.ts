import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// app.html is served for every app page; until the app's code arrives, this is all a visitor sees.
describe('app shell', () => {
  it('shows a loading spinner instead of a blank page while the app downloads', () => {
    const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8')
    const root = html.slice(html.indexOf('<div id="root">'), html.indexOf('<script type="module"'))
    expect(root).toContain('role="status"')
    expect(root).toContain('aria-label="Loading"')
    expect(root).toContain('animate-spin')
  })
})
