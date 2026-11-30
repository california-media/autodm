import { ProviderError } from '../../errors.ts'
import { classifyGraphError } from './errors.ts'
import type { GraphError } from './errors.ts'

interface GraphErrorBody {
  error?: GraphError
}

/** Calls the Instagram Graph API and turns error responses into ProviderError (retryable or not). */
export async function graphRequest<T>(fetchImpl: typeof fetch, url: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetchImpl(url, init)
  } catch (err) {
    throw new ProviderError('Instagram could not be reached', 'network', true, { cause: err })
  }
  const body = (await res.json().catch(() => ({}))) as T & GraphErrorBody
  if (res.ok && !body.error) return body
  const message = body.error?.message ?? `Instagram returned ${res.status}`
  const { providerCode, retryable } = classifyGraphError(body.error ?? {}, res.status)
  // Platform failures surface as 502 from our API, never as Instagram's own status (e.g. 401/403).
  throw new ProviderError(message, providerCode, retryable, { httpStatus: 502 })
}

export function withQuery(base: string, params: Record<string, string | number | undefined>): string {
  const url = new URL(base)
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v))
  return url.toString()
}
