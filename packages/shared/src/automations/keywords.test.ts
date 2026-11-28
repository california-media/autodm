import { describe, expect, it } from 'vitest'
import { matchesKeywords, normalizeForMatch } from './keywords.ts'
import type { KeywordRules } from './schema.ts'

const rules = (over: Partial<KeywordRules> = {}): KeywordRules => ({
  anyComment: false,
  include: ['price'],
  exclude: [],
  combine: 'any',
  match: 'contains',
  ...over,
})

describe('keyword matcher', () => {
  it('matches a whole comment ignoring case and trailing punctuation', () => {
    expect(matchesKeywords('Price?', rules({ match: 'equals' }))).toBe(true)
    expect(matchesKeywords('  PRICE!!! ', rules({ match: 'equals' }))).toBe(true)
    expect(matchesKeywords('price please', rules({ match: 'equals' }))).toBe(false)
  })

  it('ignores accents and letter case when looking inside a comment', () => {
    expect(matchesKeywords('PRICÉ list', rules())).toBe(true)
    expect(matchesKeywords('what is the cost', rules())).toBe(false)
  })

  it('blocks a comment that contains an excluded word, even for "any comment"', () => {
    expect(matchesKeywords('free price', rules({ exclude: ['free'] }))).toBe(false)
    expect(matchesKeywords('is it FREE?', rules({ anyComment: true, include: [], exclude: ['free'] }))).toBe(false)
    expect(matchesKeywords('love it', rules({ anyComment: true, include: [] }))).toBe(true)
  })

  it('can require every word', () => {
    expect(matchesKeywords('price for the cupcake', rules({ include: ['price', 'cupcake'], combine: 'all' }))).toBe(true)
    expect(matchesKeywords('price please', rules({ include: ['price', 'cupcake'], combine: 'all' }))).toBe(false)
    expect(matchesKeywords('cupcake?', rules({ include: ['price', 'cupcake'], combine: 'any' }))).toBe(true)
  })

  it('can match the start of a comment', () => {
    expect(matchesKeywords('Link please', rules({ include: ['link'], match: 'starts_with' }))).toBe(true)
    expect(matchesKeywords('send the link', rules({ include: ['link'], match: 'starts_with' }))).toBe(false)
  })

  it('handles Arabic and emoji text', () => {
    expect(() => normalizeForMatch('السعر 🔥❤️ 👨‍👩‍👧')).not.toThrow()
    expect(matchesKeywords('كم السعر؟', rules({ include: ['السعر'] }))).toBe(true)
    expect(matchesKeywords('السعر؟', rules({ include: ['السعر'], match: 'equals' }))).toBe(true)
    expect(matchesKeywords('I want this 🔥', rules({ include: ['🔥'] }))).toBe(true)
    expect(matchesKeywords('ｐｒｉｃｅ', rules())).toBe(true) // full-width letters (NFKC)
  })
})
