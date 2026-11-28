// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { MARKETING_PATHS } from './paths.ts'
import { renderMarketingPage } from './render.tsx'

describe('marketing pages', () => {
  it('prerenders the landing page and the legal pages Meta requires', () => {
    expect(MARKETING_PATHS).toEqual(['/', '/privacy', '/terms', '/data-deletion'])
  })

  it.each([
    ['/privacy', 'Privacy policy'],
    ['/terms', 'Terms of service'],
    ['/data-deletion', 'Delete your data'],
  ] as const)('%s renders its heading and a contact address', (path, heading) => {
    const page = renderMarketingPage(path)
    expect(page.html).toMatch(new RegExp(`<h1[^>]*>${heading}</h1>`))
    expect(page.html).toContain('mailto:')
    expect(page.title).toContain(heading)
  })
})
