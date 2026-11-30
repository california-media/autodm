import { closeMongo } from '@autodm/core/db'
import { signMockPayload } from '@autodm/core/providers'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness } from '../testing/harness.ts'
import type { Harness } from '../testing/harness.ts'

let h: Harness
beforeAll(async () => {
  h = await createHarness({ META_APP_ID: '1', META_APP_SECRET: 'meta-secret', META_WEBHOOK_VERIFY_TOKEN: 'verify-me', META_LOGIN_CONFIG_ID: 'cfg' })
})
afterAll(closeMongo)

const body = JSON.stringify({
  object: 'instagram',
  entry: [{ id: 'mock:maya', time: 1, changes: [{ field: 'comments', value: { from: { id: 'u' }, media: { id: 'p' }, id: 'c9', text: 'hi' } }] }],
})

describe('webhook endpoints', () => {
  it('answers Meta’s subscription check with the challenge only for the right token', async () => {
    const ok = await h.app.request('/webhooks/instagram?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345')
    expect(ok.status).toBe(200)
    expect(await ok.text()).toBe('12345')
    expect((await h.app.request('/webhooks/instagram?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1')).status).toBe(403)
  })

  it('accepts signed events without needing the app Origin or JSON checks', async () => {
    const res = await h.app.request('/webhooks/mock', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': signMockPayload(body, h.env) },
      body,
    })
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('EVENT_RECEIVED')
  })

  it('rejects unsigned events', async () => {
    const res = await h.app.request('/webhooks/mock', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    expect(res.status).toBe(401)
  })

  it('does not accept events for platforms that are not set up', async () => {
    const plain = await createHarness({ ENABLE_MOCK_PROVIDER: 'false' })
    expect((await plain.app.request('/webhooks/instagram', { method: 'POST', body: '{}' })).status).toBe(404)
    expect((await plain.app.request('/webhooks/mock', { method: 'POST', body: '{}' })).status).toBe(404)
  })
})
