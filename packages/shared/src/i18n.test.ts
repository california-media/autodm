import { describe, expect, it } from 'vitest'
import { DEFAULT_LOCALE, ENABLED_LOCALES, SUPPORTED_LOCALES, isRtl } from './i18n.ts'

describe('i18n locales', () => {
  it('marks Arabic as right-to-left and English as left-to-right', () => {
    expect(isRtl('ar')).toBe(true)
    expect(isRtl('en')).toBe(false)
  })

  it('ships English only until Arabic is translated', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en', 'ar'])
    expect(ENABLED_LOCALES).toEqual(['en'])
    expect(DEFAULT_LOCALE).toBe('en')
  })
})
