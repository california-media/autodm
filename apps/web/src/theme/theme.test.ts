import { describe, expect, it } from 'vitest'
import { applyTheme, readStoredPreference, resolveTheme } from './theme.ts'

describe('resolveTheme', () => {
  it('follows the system only when asked to', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
})

describe('readStoredPreference', () => {
  it('falls back to system when storage is blocked, missing or holds junk', () => {
    expect(
      readStoredPreference({
        getItem: () => {
          throw new Error('blocked')
        },
      }),
    ).toBe('system')
    expect(readStoredPreference(undefined)).toBe('system')
    expect(readStoredPreference({ getItem: () => 'bogus' })).toBe('system')
    expect(readStoredPreference({ getItem: () => 'dark' })).toBe('dark')
  })
})

describe('applyTheme', () => {
  it('toggles the dark class and color scheme on the root', () => {
    const root = document.documentElement
    applyTheme(root, 'dark')
    expect(root.classList.contains('dark')).toBe(true)
    expect(root.style.colorScheme).toBe('dark')
    applyTheme(root, 'light')
    expect(root.classList.contains('dark')).toBe(false)
    expect(root.style.colorScheme).toBe('light')
  })
})
