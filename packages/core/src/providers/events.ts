import type { ProviderId } from '@autodm/shared'

/** Spec §10.1: every platform's webhook payload becomes these. */
export interface NormalizedEvent {
  provider: ProviderId
  /** The connected account the event is for (Instagram: the professional account id). */
  accountProviderId: string
  kind: 'comment' | 'dm' | 'postback' | 'read'
  actor: { providerUserId: string; username?: string }
  /** Comment id or message id. */
  objectId: string
  postId?: string
  parentId?: string
  text?: string
  /** Button payload: postbacks and quick-reply taps. */
  payload?: string
  occurredAt: Date
  /** The platform echoing a message the account itself sent. */
  isEcho: boolean
}

/** Stable per-event key; the unique index on it makes re-deliveries harmless. */
export function dedupeKeyFor(event: NormalizedEvent): string {
  const prefix = { comment: 'comment', dm: 'message', postback: 'postback', read: 'read' }[event.kind]
  return `${prefix}:${event.objectId}`
}
