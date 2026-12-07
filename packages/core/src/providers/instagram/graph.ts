import { ProviderError } from '../../errors.ts'
import { classifyGraphError } from './errors.ts'
import type { GraphError } from './errors.ts'

interface GraphErrorBody {
  error?: GraphError
}

/** Calls the Instagram Graph API and turns error responses into ProviderError (retryable or not). */
/** Latest share (%) of the Meta app's hourly allowance in use, from X-App-Usage, in this process. */
let appUsage = { pct: 0, at: 0 }
const USAGE_FRESH_MS = 10 * 60_000

/** How much of the app's hourly Meta allowance was in use at the last answer (0 when not seen recently). */
export function recentAppUsagePct(now = Date.now()): number {
  return now - appUsage.at < USAGE_FRESH_MS ? appUsage.pct : 0
}

function noteAppUsage(res: Response): void {
  const raw = res.headers?.get?.('x-app-usage')
  if (!raw) return
  try {
    const u = JSON.parse(raw) as { call_count?: number; total_cputime?: number; total_time?: number }
    appUsage = { pct: Math.max(u.call_count ?? 0, u.total_cputime ?? 0, u.total_time ?? 0), at: Date.now() }
  } catch {
    // An unreadable meter changes nothing.
  }
}

export async function graphRequest<T>(fetchImpl: typeof fetch, url: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetchImpl(url, init)
  } catch (err) {
    throw new ProviderError('Instagram could not be reached', 'network', true, { cause: err })
  }
  noteAppUsage(res)
  const body = (await res.json().catch(() => ({}))) as T & GraphErrorBody
  if (res.ok && !body.error) return body
  const message = body.error?.message ?? `Instagram returned ${res.status}`
  const { providerCode, retryable } = classifyGraphError(body.error ?? {}, res.status)
  // Platform failures surface as 502 from our API, never as Instagram's own status (e.g. 401/403).
  // Meta's own error (code, subcode, trace id) rides along as the cause, for diagnosis; never the request.
  throw new ProviderError(message, providerCode, retryable, { httpStatus: 502, ...(body.error ? { cause: body.error } : {}) })
}

export function withQuery(base: string, params: Record<string, string | number | undefined>): string {
  const url = new URL(base)
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v))
  return url.toString()
}
