import { describe, expect, it } from 'vitest'
import { messageWithLink, parseTapPayload, tapPayload } from './graph.ts'
import { keywordsOverlap } from './keywords.ts'
import type { KeywordRules } from './schema.ts'

const kw = (include: string[], anyComment = false): KeywordRules => ({ anyComment, include, exclude: [], combine: 'any', match: 'contains' })

describe('automation helpers', () => {
  it('spots two automations that could answer the same comment', () => {
    expect(keywordsOverlap(kw(['Price']), kw(['price list']))).toBe(true)
    expect(keywordsOverlap(kw(['price']), kw(['link']))).toBe(false)
    expect(keywordsOverlap(kw([], true), kw(['link']))).toBe(true)
  })

  it('round-trips the button payload and rejects anything else', () => {
    const runId = '0123456789abcdef01234567'
    expect(parseTapPayload(tapPayload(runId, 'wait_tap'))).toEqual({ runId, nodeId: 'wait_tap' })
    expect(parseTapPayload('autodm:not-an-id:x')).toBeNull()
    expect(parseTapPayload('somebody-else:123')).toBeNull()
    expect(parseTapPayload(undefined)).toBeNull()
  })

  it('puts the link under the message', () => {
    expect(messageWithLink('Here you go', { label: 'Prices', url: 'https://x.test' })).toBe('Here you go\n\nPrices: https://x.test')
    expect(messageWithLink('Here you go', null)).toBe('Here you go')
  })
})
