import { healthResponseSchema, spikeCookieSchema, spikePingCreatedSchema, spikePingSchema } from '@autodm/shared'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import { Button } from '../components/ui/button.tsx'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card.tsx'
import { API_BASE_URL, ApiError, apiFetch } from '../lib/api.ts'

/** Phase 1 deploy spike. Bundled in every build but only reachable when VITE_ENABLE_SPIKE=true. */
export const Route = createFileRoute('/spike')({
  beforeLoad: () => {
    if (import.meta.env.VITE_ENABLE_SPIKE !== 'true') throw notFound()
  },
  component: SpikePage,
})

type Result = { ok: boolean; text: string } | null

const describeError = (e: unknown) =>
  e instanceof ApiError ? `${e.code} (HTTP ${e.status})${e.requestId ? ` request ${e.requestId}` : ''}` : String(e)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function pingRoundTrip(): Promise<string> {
  const started = performance.now()
  const { id } = await apiFetch('/v1/spike/pings', spikePingCreatedSchema, { method: 'POST' })
  while (performance.now() - started < 10_000) {
    const ping = await apiFetch(`/v1/spike/pings/${id}`, spikePingSchema)
    if (ping.latencyMs !== null) {
      return `queue latency ${ping.latencyMs} ms, browser round trip ${Math.round(performance.now() - started)} ms`
    }
    await sleep(250)
  }
  throw new Error('ping not processed within 10 s')
}

const CHECKS: { label: string; run: () => Promise<string> }[] = [
  {
    label: 'API health',
    run: async () => {
      const h = await apiFetch('/v1/health', healthResponseSchema)
      return `ok, version ${h.version}`
    },
  },
  {
    label: 'Set cookie',
    run: async () => {
      await apiFetch('/v1/spike/cookie', z.undefined(), { method: 'POST' })
      return 'cookie set'
    },
  },
  {
    label: 'Read cookie',
    run: async () => {
      const { present } = await apiFetch('/v1/spike/cookie', spikeCookieSchema)
      if (!present) throw new Error('cookie not sent back: check COOKIE_DOMAIN and that app/api share a domain')
      return 'cookie present across subdomains'
    },
  },
  { label: 'Queue ping', run: pingRoundTrip },
]

function SpikePage() {
  const [results, setResults] = useState<Result[]>(CHECKS.map(() => null))
  const [busy, setBusy] = useState<number | null>(null)

  const run = async (i: number) => {
    setBusy(i)
    try {
      const text = await CHECKS[i]!.run()
      setResults((r) => r.map((v, j) => (j === i ? { ok: true, text } : v)))
    } catch (e) {
      setResults((r) => r.map((v, j) => (j === i ? { ok: false, text: describeError(e) } : v)))
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Deploy spike</CardTitle>
          <p className="text-sm text-muted-foreground">API: {API_BASE_URL || '(VITE_API_URL not set)'}</p>
        </CardHeader>
        <CardContent>
          <ol className="space-y-3">
            {CHECKS.map((check, i) => (
              <li key={check.label} className="flex items-center gap-4">
                <Button size="sm" className="w-32" disabled={busy !== null} onClick={() => void run(i)}>
                  {check.label}
                </Button>
                <span
                  role="status"
                  className={results[i]?.ok === false ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
                >
                  {busy === i ? 'running…' : (results[i]?.text ?? '')}
                </span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </main>
  )
}
