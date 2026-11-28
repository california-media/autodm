import { apiErrorSchema } from '@autodm/shared'
import type { z } from 'zod'

export const API_BASE_URL: string = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '')

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** Calls the AutoDM API with the session cookie and validates the response against a shared contract. */
export async function apiFetch<S extends z.ZodType>(path: string, schema: S, init: RequestInit = {}): Promise<z.infer<S>> {
  const headers = new Headers(init.headers)
  if (init.body !== undefined && init.body !== null && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }

  let res: Response
  try {
    res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers, credentials: 'include' })
  } catch {
    throw new ApiError('Could not reach AutoDM. Check your connection and try again.', 0, 'network_error')
  }

  const body: unknown = res.status === 204 ? undefined : await res.json().catch(() => undefined)

  if (!res.ok) {
    const parsed = apiErrorSchema.safeParse(body)
    if (parsed.success) {
      const { code, message, requestId } = parsed.data.error
      throw new ApiError(message, res.status, code, requestId)
    }
    throw new ApiError('Something went wrong. Try again in a moment.', res.status, 'unknown_error')
  }

  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new ApiError('Received an unexpected response.', res.status, 'invalid_response')
  }
  return parsed.data
}
