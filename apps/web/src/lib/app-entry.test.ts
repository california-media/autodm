import { describe, expect, it } from 'vitest'
import { appEntryTarget } from './app-entry.ts'

const ws = [
  { id: '1', slug: 'maya', name: 'Maya', role: 'owner' as const },
  { id: '2', slug: 'bob', name: 'Bob', role: 'member' as const },
]

describe('appEntryTarget', () => {
  it('sends people without a workspace to onboarding', () => {
    expect(appEntryTarget([], null, undefined)).toEqual({ href: '/welcome' })
  })

  it('opens the last workspace used, if still a member, else the first', () => {
    expect(appEntryTarget(ws, 'bob', undefined)).toEqual({ to: '/w/$workspace', params: { workspace: 'bob' } })
    expect(appEntryTarget(ws, 'gone', undefined)).toEqual({ to: '/w/$workspace', params: { workspace: 'maya' } })
  })

  it('carries a connection result to Connected accounts so its message shows (final review #2)', () => {
    expect(appEntryTarget(ws, 'maya', 'invalid_state')).toEqual({
      to: '/w/$workspace/accounts',
      params: { workspace: 'maya' },
      search: { connect: 'invalid_state' },
    })
  })
})
