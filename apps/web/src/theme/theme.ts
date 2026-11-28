export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'autodm-theme'

const PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system']

export function resolveTheme(pref: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (pref === 'system') return systemDark ? 'dark' : 'light'
  return pref
}

/** Storage can be missing or throw (private mode, blocked site data); both mean "system". */
export function readStoredPreference(storage: Pick<Storage, 'getItem'> | undefined): ThemePreference {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY)
    return PREFERENCES.find((p) => p === value) ?? 'system'
  } catch {
    return 'system'
  }
}

export function writeStoredPreference(storage: Pick<Storage, 'setItem'> | undefined, pref: ThemePreference): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, pref)
  } catch {
    // Preference still applies for this page view.
  }
}

export function applyTheme(root: HTMLElement, theme: ResolvedTheme): void {
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
}
