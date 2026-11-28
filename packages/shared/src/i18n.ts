export const SUPPORTED_LOCALES = ['en', 'ar'] as const

export type Locale = (typeof SUPPORTED_LOCALES)[number]

/** Locales customers can pick today. Arabic becomes enabled once its catalog is translated. */
export const ENABLED_LOCALES: readonly Locale[] = ['en']

export const DEFAULT_LOCALE: Locale = 'en'

const RTL_LOCALES: ReadonlySet<Locale> = new Set<Locale>(['ar'])

export function isRtl(locale: Locale): boolean {
  return RTL_LOCALES.has(locale)
}
