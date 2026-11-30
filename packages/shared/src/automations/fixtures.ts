import type { SimpleAutomation } from './schema.ts'

/** A valid simple-mode form for tests (web, core and API tests reuse it). */
export const sampleForm = (over: Partial<SimpleAutomation> = {}): SimpleAutomation => ({
  name: 'Price list',
  accountId: '0123456789abcdef01234567',
  posts: { kind: 'all' },
  keywords: { anyComment: false, include: ['PRICE'], exclude: [], combine: 'any', match: 'contains' },
  publicReply: { enabled: true, variants: ['Sent you a DM 💌'] },
  dm: { enabled: true, text: 'Here is our price list', link: { label: 'Price list', url: 'https://example.com/prices' } },
  followGate: { enabled: false, prompt: 'Tap below to get the link', buttonLabel: "I'm following ✅", profileButtonLabel: 'Visit profile', notFollowingText: 'Follow us first, then tap again', unknownBehaviour: 'send' },
  ...over,
})
