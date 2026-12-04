import { ProviderError } from '../../errors.ts'
import type { OutboundMessage, ProviderPost } from '../types.ts'
import { recentAppUsagePct } from './graph.ts'

/** Pieces both Instagram setups (Unified Login and Instagram Login) use the same way. */

export interface CommentItem {
  id: string
  text?: string
  timestamp?: string
  from?: { id?: string; username?: string }
}

export interface ConversationItem {
  id?: string
  participants?: { data?: { id?: string; username?: string }[] }
}

export interface ThreadMessage {
  id: string
  message?: string
  from?: { id?: string; username?: string }
  created_time?: string
}

export interface MediaItem {
  id: string
  caption?: string
  media_product_type?: string
  media_type?: string
  permalink?: string
  thumbnail_url?: string
  media_url?: string
  timestamp?: string
}

export function formEncode(body: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(body)) params.set(k, String(v))
  return params.toString()
}

export function kindOf(item: MediaItem): ProviderPost['kind'] {
  if (item.media_product_type === 'REELS') return 'reel'
  if (item.media_product_type === 'STORY') return 'story'
  if (item.media_type === 'VIDEO') return 'video'
  return 'post'
}

export function messageBody(message: OutboundMessage) {
  // Instagram's button card: text plus up to 3 buttons (a link opens a page; a postback comes back to us).
  if (message.buttons?.length) {
    return {
      attachment: {
        type: 'template',
        payload: {
          template_type: 'button',
          text: message.text,
          buttons: message.buttons.map((b) =>
            b.type === 'url' ? { type: 'web_url', url: b.url, title: b.title } : { type: 'postback', title: b.title, payload: b.payload },
          ),
        },
      },
    }
  }
  return {
    text: message.text,
    ...(message.quickReplies?.length
      ? { quick_replies: message.quickReplies.map((q) => ({ content_type: 'text', title: q.title, payload: q.payload })) }
      : {}),
  }
}

/** The same message without a card: link buttons go in the text, the tap becomes a quick reply. */
export function plainVersion(message: OutboundMessage): OutboundMessage {
  const buttons = message.buttons ?? []
  const links = buttons.flatMap((b) => (b.type === 'url' ? [`${b.title}: ${b.url}`] : []))
  const taps = buttons.flatMap((b) => (b.type === 'postback' ? [{ title: b.title, payload: b.payload }] : []))
  return { text: [message.text, ...links].join('\n\n'), ...(taps.length ? { quickReplies: taps } : {}) }
}

/**
 * Meta's docs show only text in a private reply. If Instagram refuses the button card with a generic
 * error, send the plain version instead of losing the message. Refusals about the person, the account,
 * access or limits are real answers: they're passed on unchanged.
 */
export function cardRefused(err: unknown): boolean {
  return err instanceof ProviderError && !err.retryable && /^(graph|http)_/.test(err.providerCode)
}

/**
 * Background reads (comment and tap checks) stop at this share of the app's hourly Meta allowance, which
 * VOYCELL's other features share; sends keep the rest. Meta refuses everything at 100%.
 */
export const BACKGROUND_USAGE_CEILING = 70

export function assertRoomForBackgroundReads(): void {
  if (recentAppUsagePct() >= BACKGROUND_USAGE_CEILING) {
    throw new ProviderError('The Meta app is near its hourly request limit; background checks wait', 'rate_limited', true)
  }
}
