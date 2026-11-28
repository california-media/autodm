import { z } from 'zod'

/** Deploy-spike contracts (Phase 1 only). */
export const spikePingCreatedSchema = z.object({ id: z.string() })

export const spikePingSchema = z.object({
  id: z.string(),
  sentAt: z.iso.datetime(),
  processedAt: z.iso.datetime().nullable(),
  latencyMs: z.number().nonnegative().nullable(),
})

export const spikeCookieSchema = z.object({ present: z.boolean() })

export type SpikePingCreated = z.infer<typeof spikePingCreatedSchema>
export type SpikePing = z.infer<typeof spikePingSchema>
export type SpikeCookie = z.infer<typeof spikeCookieSchema>
