import { describe, expect, it } from 'vitest'
import { initI18n } from '../i18n/index.ts'
import { trialLabel } from './format.ts'

const { t } = initI18n()

describe('trialLabel', () => {
  it('describes the trial in plain words', () => {
    expect(trialLabel({ daysLeft: 14, active: true }, t)).toBe('14 days left in your trial')
    expect(trialLabel({ daysLeft: 1, active: true }, t)).toBe('Last day of your trial')
    expect(trialLabel({ daysLeft: 0, active: false }, t)).toBe('Your trial has ended')
  })
})
