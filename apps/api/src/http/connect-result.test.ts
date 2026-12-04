import { AppError, ValidationError } from '@autodm/core/errors'
import { describe, expect, it } from 'vitest'
import { connectResultFor } from './routes/accounts.ts'

describe('what the owner is told after connecting (unified review M2)', () => {
  it('asks them to choose an account when none was shared on Meta’s screen', () => {
    expect(connectResultFor(new ValidationError('No Instagram account was shared during login', { reason: 'instagram_no_account' }))).toBe('no_account')
  })

  it('tells them to switch a personal Instagram account to professional (2026-12-04)', () => {
    const personal = new ValidationError('Only Instagram Business or Creator accounts can be connected', { reason: 'instagram_account_type' })
    expect(connectResultFor(personal)).toBe('not_professional')
  })

  it('keeps the existing results', () => {
    expect(connectResultFor(new AppError('in use', { code: 'account_in_use', httpStatus: 409 }))).toBe('account_in_use')
    expect(connectResultFor(new AppError('trial', { code: 'trial_already_used', httpStatus: 409 }))).toBe('trial_already_used')
    expect(connectResultFor(new Error('boom'))).toBe('failed')
  })
})
