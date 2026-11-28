import { describe, expect, it } from 'vitest'
import en from './locales/en.json'
import { initI18n, setDocumentLocale } from './index.ts'

describe('setDocumentLocale', () => {
  it('sets lang and direction for right-to-left locales', () => {
    const root = document.documentElement
    setDocumentLocale(root, 'ar')
    expect(root.dir).toBe('rtl')
    expect(root.lang).toBe('ar')
    setDocumentLocale(root, 'en')
    expect(root.dir).toBe('ltr')
    expect(root.lang).toBe('en')
  })
})

describe('initI18n', () => {
  it('is ready synchronously with the English catalog', () => {
    const i18n = initI18n()
    expect(i18n.t('landing.title')).toBe(en.landing.title)
  })
})
