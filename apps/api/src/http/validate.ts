import { ValidationError } from '@autodm/core/errors'
import type { Context } from 'hono'
import type { z } from 'zod'

/** Parses the JSON body with a shared contract; failures become 400 validation_failed. */
export async function parseBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  const raw: unknown = await c.req.json().catch(() => {
    throw new ValidationError('Send a valid JSON body')
  })
  const result = schema.safeParse(raw)
  if (!result.success) {
    throw new ValidationError(result.error.issues[0]?.message ?? 'Invalid request', result.error.issues)
  }
  return result.data
}
