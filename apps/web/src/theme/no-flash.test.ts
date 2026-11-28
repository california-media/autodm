import { afterEach, describe, expect, it, vi } from 'vitest'
import { THEME_STORAGE_KEY } from './theme.ts'
import { NO_FLASH_SCRIPT } from './no-flash.ts'

function run(stored: string | null, systemDark: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: systemDark && q.includes('dark') }))
  if (stored === null) localStorage.removeItem(THEME_STORAGE_KEY)
  else localStorage.setItem(THEME_STORAGE_KEY, stored)
  new Function(NO_FLASH_SCRIPT)()
  return document.documentElement.classList.contains('dark')
}

afterEach(() => vi.unstubAllGlobals())

describe('NO_FLASH_SCRIPT', () => {
  it('matches resolveTheme before React loads', () => {
    expect(run(null, true)).toBe(true)
    expect(run('light', true)).toBe(false)
    expect(run('dark', false)).toBe(true)
    expect(run('junk', false)).toBe(false)
  })
})
