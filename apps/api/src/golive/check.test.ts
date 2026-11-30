import { describe, expect, it } from 'vitest'
import { runChecks } from './check.ts'

const API = 'https://api.maya.test'
const APP = 'https://app.maya.test'

function fakeFetch(overrides: Record<string, Response> = {}): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const key = `${method} ${url.split('?')[0]}`
    if (overrides[key]) return overrides[key]
    if (key === `GET ${API}/v1/health`) return new Response('{"ok":true}', { status: 200 })
    if (key === `GET ${API}/webhooks/instagram`) {
      const u = new URL(url)
      return u.searchParams.get('hub.verify_token') === 'tok' ? new Response(u.searchParams.get('hub.challenge'), { status: 200 }) : new Response('no', { status: 403 })
    }
    if (key === `OPTIONS ${API}/v1/health`) {
      return new Response(null, { status: 204, headers: { 'access-control-allow-origin': APP, 'access-control-allow-credentials': 'true' } })
    }
    if (method === 'GET' && url.startsWith(APP)) return new Response('<html></html>', { status: 200 })
    return new Response('not found', { status: 404 })
  }) as typeof fetch
}

describe('go-live checks', () => {
  it('passes every check on a correctly deployed stack', async () => {
    const results = await runChecks({ api: API, app: APP, verifyToken: 'tok', fetchImpl: fakeFetch() })
    expect(results.filter((r) => !r.ok)).toEqual([])
    expect(results.map((r) => r.name)).toEqual(['API is up', 'Instagram can verify the webhook', 'The website may call the API', 'Privacy page', 'Terms page', 'Data deletion page'])
  })

  it('names what is wrong when the verify token does not match', async () => {
    const results = await runChecks({ api: API, app: APP, verifyToken: 'wrong', fetchImpl: fakeFetch() })
    expect(results.find((r) => r.name === 'Instagram can verify the webhook')).toMatchObject({ ok: false })
  })

  it('flags the placeholder contact email on the legal pages (go-live final review I5)', async () => {
    const withDefault = fakeFetch({ [`GET ${APP}/privacy`]: new Response('<a href="mailto:privacy@autodm.app">privacy@autodm.app</a>', { status: 200 }) })
    const results = await runChecks({ api: API, app: APP, verifyToken: 'tok', fetchImpl: withDefault })
    expect(results.find((r) => r.name === 'Privacy page')).toMatchObject({ ok: false, detail: expect.stringMatching(/contact email/) })
  })

  it('reports an unreachable API instead of crashing', async () => {
    const failing = (async () => Promise.reject(new Error('ENOTFOUND'))) as typeof fetch
    const results = await runChecks({ api: API, app: APP, verifyToken: 'tok', fetchImpl: failing })
    expect(results.every((r) => !r.ok)).toBe(true)
    expect(results[0]?.detail).toMatch(/ENOTFOUND/)
  })
})
