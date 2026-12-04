import { z } from 'zod'
import { CAPABILITIES } from '../capabilities.ts'
import { providerIdSchema } from './providers.ts'

export const accountStatusSchema = z.enum(['active', 'expired', 'revoked', 'error'])

/** For Instagram: `unified` = Facebook Login for Business, `instagram` = Instagram Login (no Facebook Page). */
export const loginViaSchema = z.enum(['unified', 'instagram'])

/** A connected social account as the browser sees it. Never includes credentials. */
export const connectedAccountSchema = z.object({
  id: z.string(),
  provider: providerIdSchema,
  username: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  status: accountStatusSchema,
  /** Which login connected the account; null when not known (accounts connected before it was remembered). */
  login: loginViaSchema.nullable().optional(),
  connectedAt: z.iso.datetime(),
  capabilities: z.array(z.enum(CAPABILITIES)),
})

export const accountListSchema = z.object({ accounts: z.array(connectedAccountSchema) })

/** `via`: for Instagram, which login to use for this connection (`instagram` = Instagram Login, no Facebook Page). */
export const connectStartSchema = z.object({ provider: providerIdSchema, via: loginViaSchema.optional() })
export const connectStartResponseSchema = z.object({ url: z.url() })

/** Result codes the connect flow sends back to the app in `?connect=`. */
export const CONNECT_RESULTS = [
  'connected',
  'cancelled',
  'no_account',
  'account_in_use',
  'trial_already_used',
  /** Instagram Login: a personal Instagram account (only Business or Creator accounts can connect). */
  'not_professional',
  'invalid_state',
  'not_found',
  'failed',
] as const
export type ConnectResult = (typeof CONNECT_RESULTS)[number]

export type AccountStatus = z.infer<typeof accountStatusSchema>
export type ConnectedAccount = z.infer<typeof connectedAccountSchema>
export type AccountList = z.infer<typeof accountListSchema>

export const postSchema = z.object({
  id: z.string(),
  providerPostId: z.string(),
  kind: z.enum(['reel', 'post', 'video', 'story']),
  caption: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  permalink: z.string().nullable(),
  postedAt: z.iso.datetime(),
})

export const commentSchema = z.object({
  id: z.string(),
  postId: z.string().nullable(),
  author: z.object({ username: z.string().nullable() }),
  text: z.string(),
  isOwn: z.boolean(),
  createdAt: z.iso.datetime(),
})

export const outboxItemSchema = z.object({
  id: z.string(),
  kind: z.enum(['public_reply', 'private_reply', 'dm']),
  to: z.string(),
  /** The practice person's username, when known (for "tap as them"). */
  recipient: z.string().nullable(),
  text: z.string(),
  quickReplies: z.array(z.object({ title: z.string(), payload: z.string() })).nullable(),
  /** Button card: a link, or a tap that comes back to AutoDM. */
  buttons: z
    .array(
      z.discriminatedUnion('type', [
        z.object({ type: z.literal('url'), title: z.string(), url: z.string() }),
        z.object({ type: z.literal('postback'), title: z.string(), payload: z.string() }),
      ]),
    )
    .nullable(),
  createdAt: z.iso.datetime(),
})

/** Whether comments are actually arriving for this account, and what's wrong if not. */
export const accountHealthSchema = z.object({
  receiving: z.enum(['yes', 'not_yet', 'problem']),
  signup: z.enum(['ok', 'failed', 'unknown']),
  /** Plain reason code (access_expired, not_approved, …), or null. */
  problem: z.string().nullable(),
  lastCommentAt: z.iso.datetime().nullable(),
  accessExpiresAt: z.iso.datetime().nullable(),
  /** Instagram refused a message because the account switched messages off. */
  messagesBlocked: z.boolean(),
  /** People whose message failed that way and who AutoDM still can message (comments up to 7 days old). */
  missedMessages: z.number().int().nonnegative(),
})
export type AccountHealth = z.infer<typeof accountHealthSchema>

export const resubscribeResultSchema = z.object({ signup: z.enum(['ok', 'failed']), problem: z.string().nullable() })

/** "Check again": are messages allowed now, and how many missed messages AutoDM sent because of it. */
export const messagesCheckResultSchema = z.object({ messages: z.enum(['ok', 'blocked']), resent: z.number().int().nonnegative() })
export type MessagesCheckResult = z.infer<typeof messagesCheckResultSchema>

export const accountDetailSchema = z.object({
  account: connectedAccountSchema,
  /** The practice account: test tools are available and sends go to the outbox. */
  practice: z.boolean(),
  posts: z.array(postSchema),
  comments: z.array(commentSchema),
  outbox: z.array(outboxItemSchema),
  health: accountHealthSchema,
})

export const practiceCommentSchema = z.object({
  accountId: z.string().regex(/^[0-9a-f]{24}$/i, 'Unknown account'),
  postId: z.string().min(1).max(100),
  username: z.string().regex(/^[a-z0-9._]{3,30}$/, 'Use 3–30 lowercase letters, numbers, dots or underscores'),
  text: z.string().trim().min(1, 'Write a comment').max(2200),
})

export type Post = z.infer<typeof postSchema>
export type Comment = z.infer<typeof commentSchema>
export type OutboxItem = z.infer<typeof outboxItemSchema>
export type AccountDetail = z.infer<typeof accountDetailSchema>
export type PracticeComment = z.infer<typeof practiceCommentSchema>

/** A practice person messaging the account, or tapping a button AutoDM sent them. */
export const practiceMessageSchema = z.object({
  accountId: z.string().regex(/^[0-9a-f]{24}$/i, 'Unknown account'),
  username: z.string().regex(/^[a-z0-9._]{3,30}$/, 'Use 3–30 lowercase letters, numbers, dots or underscores'),
  text: z.string().trim().min(1, 'Write a message').max(1000),
  payload: z.string().max(200).optional(),
  /** Practice only: the person follows the account before tapping. */
  follow: z.boolean().optional(),
})
export type PracticeMessage = z.infer<typeof practiceMessageSchema>
