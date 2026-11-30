import { describe, expect, it } from 'vitest'
import { accountHealth } from './health.ts'

const NOW = new Date('2026-11-30T12:00:00.000Z')
const DAY = 86_400_000
const base = { status: 'active' as const, webhookSubscribed: true, lastError: undefined, tokenExpiresAt: new Date(NOW.getTime() + 50 * DAY) }

describe('account health (go-live)', () => {
  it('says comments are arriving when one came in recently', () => {
    expect(accountHealth(base, new Date(NOW.getTime() - DAY), NOW)).toMatchObject({ receiving: 'yes', signup: 'ok', problem: null })
  })

  it('says none have arrived yet instead of a silent tick (review focus 1)', () => {
    expect(accountHealth(base, null, NOW)).toMatchObject({ receiving: 'not_yet', signup: 'ok', problem: null })
    expect(accountHealth(base, new Date(NOW.getTime() - 40 * DAY), NOW).receiving).toBe('not_yet')
  })

  it('reports a failed sign-up with its reason', () => {
    expect(accountHealth({ ...base, webhookSubscribed: false, lastError: 'not_approved' }, null, NOW)).toMatchObject({
      receiving: 'problem',
      signup: 'failed',
      problem: 'not_approved',
    })
  })

  it('reports expired access before anything else', () => {
    expect(accountHealth({ ...base, status: 'expired', lastError: 'token_invalid' }, new Date(NOW.getTime() - DAY), NOW)).toMatchObject({
      receiving: 'problem',
      problem: 'access_expired',
    })
  })

  it('treats accounts connected before sign-ups were recorded as unknown, not failed', () => {
    expect(accountHealth({ ...base, webhookSubscribed: undefined }, null, NOW)).toMatchObject({ signup: 'unknown', receiving: 'not_yet' })
  })

  it('warns when Instagram blocks messages, with how many people are waiting (live test 2026-11-30)', () => {
    expect(accountHealth({ ...base, messagesBlockedAt: new Date(NOW.getTime() - DAY) }, new Date(NOW.getTime() - DAY), NOW, 2)).toMatchObject({
      receiving: 'yes',
      messagesBlocked: true,
      missedMessages: 2,
    })
    expect(accountHealth(base, null, NOW)).toMatchObject({ messagesBlocked: false, missedMessages: 0 })
  })
})
