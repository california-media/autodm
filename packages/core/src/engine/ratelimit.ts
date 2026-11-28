import type { DataAccess } from '../data/access.ts'
import type { ProviderId } from '@autodm/shared'
import type { SendKind } from './policy.ts'

interface RateLimitDoc {
  _id: string
  count: number
  expiresAt: Date
}

/** Sends per hour per account (spec §9.2 notes). The practice account has no limit. */
export const HOURLY_LIMITS: Partial<Record<ProviderId, Partial<Record<SendKind, number>>>> = {
  instagram: { public_reply: 200, private_reply: 750, dm: 750 },
  mock: {},
}

export const hourlyLimitsFor = (provider: ProviderId): Partial<Record<SendKind, number>> => HOURLY_LIMITS[provider] ?? {}
export const RATE_WINDOW_SEC = 3600

/**
 * Fixed-window counter: one document per key and window, removed by a TTL index after the window.
 * Over the limit returns how long until the window resets; callers re-queue, never drop.
 */
export async function takeSlot(
  data: DataAccess,
  key: string,
  limit: number,
  windowSec: number,
  now = new Date(),
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  const windowMs = windowSec * 1000
  const start = Math.floor(now.getTime() / windowMs) * windowMs
  const end = start + windowMs
  const doc = await data
    .system<RateLimitDoc>('rate_limits')
    .findOneAndUpdate(
      { _id: `${key}:${start}` },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(end + 60_000) } },
      { upsert: true, returnDocument: 'after' },
    )
  if ((doc?.count ?? 1) <= limit) return { ok: true }
  return { ok: false, retryAfterSec: Math.max(1, Math.ceil((end - now.getTime()) / 1000)) }
}
