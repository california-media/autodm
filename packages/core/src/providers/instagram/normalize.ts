import type { ProviderId } from '@autodm/shared'
import type { NormalizedEvent } from '../events.ts'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/**
 * Instagram webhook payload → normalized events. Shared by the real Instagram provider and the
 * practice account (which sends the same shape). Unknown fields are skipped, never thrown.
 */
export function normalizeInstagramPayload(provider: ProviderId, payload: unknown): NormalizedEvent[] {
  if (!isObj(payload) || !Array.isArray(payload.entry)) return []
  const events: NormalizedEvent[] = []
  for (const entry of payload.entry) {
    if (!isObj(entry)) continue
    const accountProviderId = str(entry.id)
    if (!accountProviderId) continue
    const entryTime = num(entry.time)

    for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
      if (!isObj(change) || (change.field !== 'comments' && change.field !== 'live_comments') || !isObj(change.value)) continue
      const v = change.value
      const from = isObj(v.from) ? v.from : {}
      const actorId = str(from.id)
      // Instagram-login payloads use `id`; Unified Login (Facebook Login for Business) ones may use `comment_id`.
      const commentId = str(v.id) ?? str(v.comment_id)
      if (!actorId || !commentId) continue
      const postId = isObj(v.media) ? str(v.media.id) : undefined
      const parentId = str(v.parent_id)
      const username = str(from.username)
      const text = typeof v.text === 'string' ? v.text : undefined
      events.push({
        provider,
        accountProviderId,
        kind: 'comment',
        actor: { providerUserId: actorId, ...(username ? { username } : {}) },
        objectId: commentId,
        ...(postId ? { postId } : {}),
        ...(parentId ? { parentId } : {}),
        ...(text !== undefined ? { text } : {}),
        occurredAt: new Date((entryTime ?? Date.now() / 1000) * 1000),
        isEcho: false,
      })
    }

    for (const m of Array.isArray(entry.messaging) ? entry.messaging : []) {
      if (!isObj(m)) continue
      const sender = isObj(m.sender) ? str(m.sender.id) : undefined
      if (!sender) continue
      const occurredAt = new Date(num(m.timestamp) ?? (entryTime ?? Date.now() / 1000) * 1000)
      if (isObj(m.message)) {
        const mid = str(m.message.mid)
        if (!mid) continue
        const text = typeof m.message.text === 'string' ? m.message.text : undefined
        // A tap on a quick reply arrives as a message carrying the button's payload.
        const quickReply = isObj(m.message.quick_reply) ? str(m.message.quick_reply.payload) : undefined
        events.push({
          provider,
          accountProviderId,
          kind: 'dm',
          actor: { providerUserId: sender },
          objectId: mid,
          ...(text !== undefined ? { text } : {}),
          ...(quickReply ? { payload: quickReply } : {}),
          occurredAt,
          isEcho: m.message.is_echo === true,
        })
      } else if (isObj(m.postback)) {
        const mid = str(m.postback.mid)
        if (!mid) continue
        const payloadValue = str(m.postback.payload)
        const title = str(m.postback.title)
        events.push({
          provider,
          accountProviderId,
          kind: 'postback',
          actor: { providerUserId: sender },
          objectId: mid,
          ...(payloadValue ? { payload: payloadValue } : {}),
          ...(title ? { text: title } : {}),
          occurredAt,
          isEcho: false,
        })
      } else if (isObj(m.read)) {
        const mid = str(m.read.mid)
        if (!mid) continue
        events.push({ provider, accountProviderId, kind: 'read', actor: { providerUserId: sender }, objectId: mid, occurredAt, isEcho: false })
      }
    }
  }
  return events
}
