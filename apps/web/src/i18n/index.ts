import { DEFAULT_LOCALE, isRtl } from '@autodm/shared'
import type { Locale } from '@autodm/shared'
import { createInstance } from 'i18next'
import type { i18n as I18n } from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './locales/en.json'

export const resources = { en: { translation: en } } as const

/** A ready-to-use i18next instance (synchronous: catalogs are bundled). */
export function initI18n(locale: Locale = DEFAULT_LOCALE): I18n {
  const instance = createInstance()
  void instance.use(initReactI18next).init({
    resources,
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    interpolation: { escapeValue: false },
    initAsync: false,
    returnNull: false,
  })
  return instance
}

export function setDocumentLocale(root: HTMLElement, locale: Locale): void {
  root.lang = locale
  root.dir = isRtl(locale) ? 'rtl' : 'ltr'
}
