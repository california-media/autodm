import { closeMongo } from '@autodm/core/db'
import { listDevMail } from '@autodm/core/mail'
import { apiErrorSchema, authConfigSchema } from '@autodm/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { APP_ORIGIN, PASSWORD, cookieFrom, createHarness } from '../testing/harness.ts'
import type { Harness } from '../testing/harness.ts'
import { requireUser } from './middleware/session.ts'

let h: Harness
beforeAll(async () => {
  h = await createHarness()
  // Probe route: anything behind requireUser.
  h.app.get('/v1/me-probe', requireUser(h.auth), (c) => c.json({ id: c.get('user').id, email: c.get('user').email }))
})
afterAll(closeMongo)

describe('sign up and email verification', () => {
  it('requires a verified email before signing in, then signs in through the link', async () => {
    expect((await h.signUp('Ana', 'ana@x.test')).status).toBe(200)

    const blocked = await h.request('/api/auth/sign-in/email', { body: { email: 'ana@x.test', password: PASSWORD } })
    expect(blocked.status).toBe(403)

    const [mail] = await listDevMail(h.data, { to: 'ana@x.test' })
    expect(mail?.subject).toMatch(/confirm/i)

    const { response, cookie } = await h.verifyLatest('ana@x.test')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')?.startsWith(`${APP_ORIGIN}/welcome`)).toBe(true)
    expect(cookie).toMatch(/autodm\.session_token=/)

    const me = await h.request('/v1/me-probe', { cookie })
    expect(me.status).toBe(200)
    expect(await me.json()).toMatchObject({ email: 'ana@x.test' })
  })

  it('signs in with email and password once verified', async () => {
    const res = await h.request('/api/auth/sign-in/email', { body: { email: 'ana@x.test', password: PASSWORD } })
    expect(res.status).toBe(200)
    expect((await h.request('/v1/me-probe', { cookie: cookieFrom(res) })).status).toBe(200)
  })

  it('rejects requests without a session', async () => {
    const res = await h.request('/v1/me-probe')
    expect(res.status).toBe(401)
    expect(apiErrorSchema.parse(await res.json()).error.code).toBe('unauthorized')
  })

  it('limits names to 80 characters on sign-up and profile updates (final review #5)', async () => {
    expect((await h.signUp('x'.repeat(81), 'long@x.test')).status).toBe(400)
    expect((await h.signUp('   ', 'blank@x.test')).status).toBe(400)
    const cookie = await h.signUpVerified('Eve', 'eve@x.test')
    const res = await h.request('/api/auth/update-user', { cookie, body: { name: 'y'.repeat(5000) } })
    expect(res.status).toBe(400)
  })

  it('enforces the 10-character password minimum', async () => {
    expect((await h.signUp('Bea', 'bea@x.test', 'short-pw1')).status).toBe(400)
  })

  it('sends password reset emails', async () => {
    const res = await h.request('/api/auth/request-password-reset', {
      body: { email: 'ana@x.test', redirectTo: `${APP_ORIGIN}/reset-password` },
    })
    expect(res.status).toBe(200)
    const [mail] = await listDevMail(h.data, { to: 'ana@x.test' })
    expect(mail?.subject).toMatch(/reset/i)
  })
})

describe('workspaces through Better Auth', () => {
  it('creates a workspace with a 14-day trial and rejects bad time zones', async () => {
    const cookie = await h.signUpVerified('Cy', 'cy@x.test')
    const ws = await h.createWorkspace(cookie, 'Cy Shop', 'Asia/Dubai')
    expect(ws.slug).toMatch(/^cy-shop-/)
    const org = await h.data.system<{ slug: string; timezone: string; trialEndsAt: Date; trialStartedAt: Date }>('organization')
      .findOne({ slug: ws.slug })
    expect(org?.timezone).toBe('Asia/Dubai')
    const days = ((org?.trialEndsAt.getTime() ?? 0) - (org?.trialStartedAt.getTime() ?? 0)) / 86_400_000
    expect(days).toBe(14)
    const bad = await h.request('/api/auth/organization/create', {
      cookie,
      body: { name: 'Bad', slug: 'bad-tz-1', timezone: 'Mars/Base' },
    })
    expect(bad.status).toBe(400)
  })

  it('accepts the modern time zone names browsers send (final review #1)', async () => {
    const cookie = await h.signUpVerified('Raj', 'raj@x.test')
    const ws = await h.createWorkspace(cookie, 'Raj Sweets', 'Asia/Kolkata')
    const res = await h.request(`/v1/w/${ws.slug}`, { method: 'PATCH', cookie, body: { timezone: 'Europe/Kyiv' } })
    expect(res.status).toBe(200)
  })

  it('does not expose organization endpoints AutoDM does not support yet', async () => {
    const cookie = await h.signUpVerified('Di', 'di@x.test')
    const res = await h.request('/api/auth/organization/invite-member', {
      cookie,
      body: { email: 'x@x.test', role: 'member' },
    })
    expect(res.status).toBe(404)
  })
})

describe('auth config and the dev mailbox', () => {
  it('reports optional features', async () => {
    const res = await h.request('/v1/auth-config')
    expect(authConfigSchema.parse(await res.json())).toEqual({ google: false, mockProvider: true, devMailbox: true })
  })

  it('serves the dev mailbox only with the dev mail driver', async () => {
    const res = await h.request('/v1/dev/mailbox?to=ana@x.test')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { messages: { subject: string; links: string[] }[] }
    expect(body.messages.length).toBeGreaterThan(0)
    expect(JSON.stringify(body)).not.toContain('html')

    const smtp = await createHarness({ MAIL_DRIVER: 'smtp', SMTP_HOST: 'smtp.test', SMTP_USER: 'u', SMTP_PASS: 'p' })
    expect((await smtp.request('/v1/dev/mailbox')).status).toBe(404)
  })
})
