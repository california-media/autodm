import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { resetClientState } from './client-state.ts'

describe('resetClientState (final review #4)', () => {
  it("forgets the previous person's workspace data but keeps public config", () => {
    const qc = new QueryClient()
    qc.setQueryData(['workspace', 'maya'], { name: 'Maya Bakes' })
    qc.setQueryData(['workspaces'], { workspaces: [] })
    qc.setQueryData(['session'], { user: { id: 'old' } })
    qc.setQueryData(['auth-config'], { google: false })
    resetClientState(qc)
    expect(qc.getQueryData(['workspace', 'maya'])).toBeUndefined()
    expect(qc.getQueryData(['workspaces'])).toBeUndefined()
    expect(qc.getQueryData(['session'])).toBeUndefined()
    expect(qc.getQueryData(['auth-config'])).toEqual({ google: false })
  })
})
