import type { KeywordRules } from './schema.ts'

const MARKS = /\p{M}+/gu
const SPACES = /\s+/gu
const TRAILING_PUNCTUATION = /[\p{P}\s]+$/u

/**
 * Text as the matcher sees it (spec §10.2): NFKC (full-width letters, ligatures), accents and other
 * combining marks removed (é → e, Arabic vowel marks), lower case, single spaces. Emoji-safe.
 */
export function normalizeForMatch(text: string): string {
  return text.normalize('NFKC').normalize('NFD').replace(MARKS, '').normalize('NFC').toLowerCase().replace(SPACES, ' ').trim()
}

const stripTrailingPunctuation = (s: string) => s.replace(TRAILING_PUNCTUATION, '')

function hit(text: string, keyword: string, mode: KeywordRules['match']): boolean {
  if (!keyword) return false
  if (mode === 'equals') return stripTrailingPunctuation(text) === stripTrailingPunctuation(keyword)
  if (mode === 'starts_with') return text.startsWith(keyword)
  return text.includes(keyword)
}

/** Whether a comment starts the automation. Excluded words are looked for anywhere and always win. */
export function matchesKeywords(text: string, rules: KeywordRules): boolean {
  const normalized = normalizeForMatch(text)
  if (rules.exclude.some((k) => hit(normalized, normalizeForMatch(k), 'contains'))) return false
  if (rules.anyComment) return true
  const words = rules.include.map(normalizeForMatch).filter(Boolean)
  if (words.length === 0) return false
  const matches = (k: string) => hit(normalized, k, rules.match)
  return rules.combine === 'all' ? words.every(matches) : words.some(matches)
}

/** True when two keyword rule sets could both match the same comment (used for overlap warnings). */
export function keywordsOverlap(a: KeywordRules, b: KeywordRules): boolean {
  if (a.anyComment || b.anyComment) return true
  const left = new Set(a.include.map(normalizeForMatch))
  return b.include.map(normalizeForMatch).some((k) => left.has(k) || [...left].some((l) => l.includes(k) || k.includes(l)))
}
