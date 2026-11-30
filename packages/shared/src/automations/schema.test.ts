import { describe, expect, it } from 'vitest'
import { simpleAutomationSchema } from './schema.ts'
import { sampleForm } from './fixtures.ts'
import { summarizeTrigger } from './summary.ts'

const issues = (form: unknown) => {
  const r = simpleAutomationSchema.safeParse(form)
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'))
}

describe('simple automation form', () => {
  it('accepts a complete form', () => {
    expect(issues(sampleForm())).toEqual([])
  })

  it('needs at least one action', () => {
    const form = sampleForm({ publicReply: { enabled: false, variants: [''] }, dm: { ...sampleForm().dm, enabled: false } })
    expect(issues(form)).toContain('publicReply')
  })

  it('needs a private message for the follower check', () => {
    const form = sampleForm({ dm: { ...sampleForm().dm, enabled: false }, followGate: { ...sampleForm().followGate, enabled: true } })
    expect(issues(form)).toContain('followGate.enabled')
  })

  it('needs words unless any comment is chosen', () => {
    expect(issues(sampleForm({ keywords: { ...sampleForm().keywords, include: [] } }))).toContain('keywords.include')
    expect(issues(sampleForm({ keywords: { ...sampleForm().keywords, include: [], anyComment: true } }))).toEqual([])
  })

  it('checks the content of enabled sections only', () => {
    expect(issues(sampleForm({ publicReply: { enabled: true, variants: [''] } }))).toContain('publicReply.variants.0')
    expect(issues(sampleForm({ publicReply: { enabled: true, variants: ['a', 'b', 'c', 'd', 'e', 'f'] } }))).toContain('publicReply.variants')
    expect(issues(sampleForm({ publicReply: { enabled: false, variants: [''] } }))).toEqual([])
    expect(issues(sampleForm({ dm: { enabled: true, text: 'x', link: { label: 'Go', url: 'http://insecure.example' } } }))).toContain('dm.link.url')
  })

  it('keeps the message and its link within Instagram’s 1000-character limit (final review M10)', () => {
    const long = 'x'.repeat(990)
    expect(issues(sampleForm({ dm: { enabled: true, text: long, link: { label: 'Prices', url: 'https://example.com/prices' } } }))).toContain('dm.text')
    expect(issues(sampleForm({ dm: { enabled: true, text: long, link: null } }))).toEqual([])
  })

  it('limits picked posts to 1–20', () => {
    expect(issues(sampleForm({ posts: { kind: 'selected', postIds: [] } }))).toContain('posts.postIds')
    expect(issues(sampleForm({ posts: { kind: 'selected', postIds: ['p1'] } }))).toEqual([])
  })

  it('summarises the trigger for list views', () => {
    expect(summarizeTrigger(sampleForm())).toEqual({ anyComment: false, keywords: ['PRICE'], posts: 'all' })
    expect(summarizeTrigger(sampleForm({ posts: { kind: 'selected', postIds: ['a', 'b'] } })).posts).toBe(2)
  })

  it('needs the profile button label while the follower check is on, and fills it in for older forms (2026-11-30)', () => {
    const gate = { ...sampleForm().followGate, enabled: true }
    expect(issues(sampleForm({ followGate: { ...gate, profileButtonLabel: '' } }))).toContain('followGate.profileButtonLabel')
    expect(issues(sampleForm({ followGate: { ...gate, profileButtonLabel: 'x'.repeat(21) } }))).toContain('followGate.profileButtonLabel')
    const { profileButtonLabel: _omit, ...older } = gate
    const parsed = simpleAutomationSchema.parse({ ...sampleForm(), followGate: older })
    expect(parsed.followGate.profileButtonLabel).toBe('Visit profile')
  })
})
