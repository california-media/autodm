import { describe, expect, it } from 'vitest'
import { safeNext } from './session.ts'

describe('safeNext', () => {
  it('keeps same-site paths', () => {
    expect(safeNext('/w/a/accounts')).toBe('/w/a/accounts')
    expect(safeNext('/w/a/settings?tab=security')).toBe('/w/a/settings?tab=security')
  })

  it('refuses anything that could leave the site', () => {
    expect(safeNext('//evil.test')).toBe('/app')
    expect(safeNext('https://evil.test')).toBe('/app')
    expect(safeNext('/\\evil.test')).toBe('/app')
    expect(safeNext('javascript:alert(1)')).toBe('/app')
    expect(safeNext(undefined)).toBe('/app')
    expect(safeNext(42)).toBe('/app')
  })
})
