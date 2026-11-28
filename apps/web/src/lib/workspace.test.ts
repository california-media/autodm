import { describe, expect, it } from 'vitest'
import { slugify } from './workspace.ts'

describe('slugify', () => {
  it('turns a business name into a web-address-safe slug', () => {
    expect(slugify('Maya Bakes & Co.')).toBe('maya-bakes-co')
    expect(slugify('  Café Olé  ')).toBe('cafe-ole')
  })

  it('falls back to a random workspace slug when nothing usable remains', () => {
    expect(slugify('مخبز')).toMatch(/^workspace-[a-z0-9]{4}$/)
    expect(slugify('A')).toMatch(/^a-[a-z0-9]{4}$/)
  })

  it('keeps slugs within 40 characters without trailing dashes', () => {
    const slug = slugify('The Very Long Name Of A Small Business That Sells Cakes')
    expect(slug.length).toBeLessThanOrEqual(40)
    expect(slug).not.toMatch(/-$/)
  })
})
