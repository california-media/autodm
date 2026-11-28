import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionQuery } from './session.ts'
import { requireSession } from './session-guards.ts'

const client = vi.hoisted(() => ({ getSession: vi.fn() }))
vi.mock('./auth-client.ts', () => ({ authClient: client }))

const signedIn = { data: { user: { id: 'u1', name: 'Ana', email: 'a@x.test', emailVerified: true } } }

beforeEach(() => vi.clearAllMocks())

describe('requireSession', () => {
  it('checks again after sign-in instead of trusting a remembered "signed out"', async () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(sessionQuery.queryKey, null) // remembered from the signed-out redirect
    await queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey }) // what sign-in does
    client.getSession.mockResolvedValue(signedIn)
    const session = await requireSession({ queryClient, location: { href: '/w/maya/accounts' } })
    expect(session.user.id).toBe('u1')
  })

  it('redirects signed-out visitors to sign-in with a way back', async () => {
    const queryClient = new QueryClient()
    client.getSession.mockResolvedValue({ data: null })
    await expect(requireSession({ queryClient, location: { href: '/w/maya/accounts' } })).rejects.toMatchObject({
      options: { to: '/sign-in', search: { next: '/w/maya/accounts' } },
    })
  })
})
