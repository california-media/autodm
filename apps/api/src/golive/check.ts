export interface CheckResult {
  name: string
  ok: boolean
  detail: string
}

async function attempt(name: string, run: () => Promise<{ ok: boolean; detail: string }>): Promise<CheckResult> {
  try {
    return { name, ...(await run()) }
  } catch (err) {
    return { name, ok: false, detail: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * After deploying: is everything Instagram and the website need reachable and configured?
 * Read-only requests only.
 */
export async function runChecks(opts: { api: string; app: string; verifyToken: string; fetchImpl?: typeof fetch }): Promise<CheckResult[]> {
  const f = opts.fetchImpl ?? fetch
  const api = opts.api.replace(/\/+$/, '')
  const app = opts.app.replace(/\/+$/, '')
  const challenge = String(Math.floor(Math.random() * 1e9))
  const page = (name: string, path: string) =>
    attempt(name, async () => {
      const res = await f(`${app}${path}`)
      return { ok: res.ok, detail: `${app}${path} → ${res.status}` }
    })

  return Promise.all([
    attempt('API is up', async () => {
      const res = await f(`${api}/v1/health`)
      return { ok: res.ok, detail: `${api}/v1/health → ${res.status}` }
    }),
    attempt('Instagram can verify the webhook', async () => {
      const url = new URL(`${api}/webhooks/instagram`)
      url.searchParams.set('hub.mode', 'subscribe')
      url.searchParams.set('hub.verify_token', opts.verifyToken)
      url.searchParams.set('hub.challenge', challenge)
      const res = await f(url.toString())
      const body = await res.text()
      return {
        ok: res.ok && body === challenge,
        detail: res.ok && body === challenge ? 'challenge echoed' : `→ ${res.status}: check META_WEBHOOK_VERIFY_TOKEN and that the Meta values are in SSM`,
      }
    }),
    attempt('The website may call the API', async () => {
      const res = await f(`${api}/v1/health`, {
        method: 'OPTIONS',
        headers: { origin: app, 'access-control-request-method': 'GET' },
      })
      const allowed = res.headers.get('access-control-allow-origin') === app && res.headers.get('access-control-allow-credentials') === 'true'
      return { ok: allowed, detail: allowed ? `CORS allows ${app}` : `CORS does not allow ${app}: check APP_ORIGIN` }
    }),
    page('Privacy page', '/privacy'),
    page('Terms page', '/terms'),
    page('Data deletion page', '/data-deletion'),
  ])
}
