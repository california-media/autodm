import { ProviderError } from '../../errors.ts'

const RETRYABLE_CODES = new Set([1, 2, 4, 17, 32, 341, 613])

interface GraphErrorBody {
  error?: { message?: string; code?: number; error_subcode?: number }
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
  const code = body.error?.code
  const message = body.error?.message ?? `Instagram returned ${res.status}`
  if (code === 190) throw new ProviderError(message, 'token_invalid', false, { httpStatus: 401 })
  const retryable = res.status === 429 || res.status >= 500 || (code !== undefined && RETRYABLE_CODES.has(code))
  throw new ProviderError(message, code !== undefined ? `graph_${code}` : `http_${res.status}`, retryable, { httpStatus: res.status })
}

export function withQuery(base: string, params: Record<string, string | number | undefined>): string {
  const url = new URL(base)
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v))
  return url.toString()
}
