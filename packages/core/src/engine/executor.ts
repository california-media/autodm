import { createHash } from 'node:crypto'
import { MAX_RUN_STEPS, messageWithLink, nextNodeId, tapPayload } from '@autodm/shared'
import type { Graph, GraphNode } from '@autodm/shared'
import type { SocialAccountDoc } from '../accounts/service.ts'
import type { AutomationDoc } from '../automations/service.ts'
import type { ObjectId, TenantScope } from '../db/index.ts'
import { ProviderError } from '../errors.ts'
import type { CommentDoc, ContactDoc } from '../events/process.ts'
import { scheduleQuickTapChecks } from '../events/poll.ts'
import { getProvider } from '../providers/registry.ts'
import type { OutboundMessage, ProviderContext, SocialProvider } from '../providers/types.ts'
import { decryptSecret } from '../security/crypto.ts'
import { randomToken } from '../security/random.ts'
import { checkPolicy, workspaceCanSend } from './policy.ts'
import type { SendKind } from './policy.ts'
import { hourlyLimitsFor, RATE_WINDOW_SEC, takeSlot } from './ratelimit.ts'
import { resendMissedMessages } from './retry.ts'
import { enqueueStep, loadVersion, runsOf } from './runs.ts'
import type { EngineDeps, RunDoc, RunLogEntry, RunStatus, RunStepDoc } from './types.ts'
import { MAX_DELAY_SEC } from '../queue/types.ts'

const LEASE_MS = 60_000

/** Platform refusals that skip one step (with this policy reason) instead of failing the run. */
function skipReason(providerCode: string, kind: SendKind): string | null {
  if (providerCode === 'user_unavailable') return 'user_unavailable'
  // A private reply's window is the comment's 7 days; a message's is the person's last 24 hours.
  if (providerCode === 'outside_window') return kind === 'private_reply' ? 'comment_too_old' : 'outside_messaging_window'
  if (providerCode === 'already_replied' && kind === 'private_reply') return 'already_replied_privately'
  return null
}

type Contact = ContactDoc & { optedOut?: boolean }
type Comment = CommentDoc & { privateReplySentAt?: Date; privateReplyRunId?: ObjectId }

/** What running one node decided. */
type Outcome =
  | { kind: 'next'; next: string | null; log?: Omit<RunLogEntry, 'at' | 'nodeId' | 'kind'> }
  | { kind: 'wait'; log: Omit<RunLogEntry, 'at' | 'nodeId' | 'kind'> }
  | { kind: 'end' }
  /** The run can't usefully go on (e.g. the button message was refused): stop here. */
  | { kind: 'stop'; log: Omit<RunLogEntry, 'at' | 'nodeId' | 'kind'> }
  | { kind: 'fail'; reason: string; log?: Omit<RunLogEntry, 'at' | 'nodeId' | 'kind'> }
  | { kind: 'retry_later'; delaySec: number }

interface RunContext {
  deps: EngineDeps
  scope: TenantScope
  run: RunDoc
  graph: Graph
  account: SocialAccountDoc
  contact: Contact
  comment: Comment | null
  provider: SocialProvider
  providerCtx: ProviderContext
  workspaceActive: boolean
  now: Date
}

/** The account's Instagram profile, opened by the "Visit profile" button. */
export function profileUrl(username: string): string {
  return `https://www.instagram.com/${encodeURIComponent(username)}/`
}

/** Public reply variants rotate by comment, so repeat comments don't get identical replies. */
export function pickVariant(variants: string[], commentId: string): string {
  const n = createHash('sha256').update(commentId).digest().readUInt32BE(0)
  return variants[n % variants.length] ?? variants[0] ?? ''
}

/**
 * Walks a run's graph from its cursor until it ends, waits for a tap, fails, or must wait for the
 * rate limit (spec §10.3). Safe to call repeatedly: a lease keeps one worker per run, every node's
 * position is saved as it completes, and each send is recorded in run_steps before and after the call.
 */
export async function executeRun(deps: EngineDeps, orgId: ObjectId, runId: ObjectId): Promise<void> {
  const scope = deps.data.forOrg(orgId)
  const runs = runsOf(scope)
  const now = deps.now?.() ?? new Date()
  const lockToken = randomToken(9)
  const claimed = await runs.updateOne(
    { _id: runId, status: 'running', $or: [{ lockedUntil: null }, { lockedUntil: { $exists: false } }, { lockedUntil: { $lt: now } }] },
    { $set: { lockedUntil: new Date(now.getTime() + LEASE_MS), lockToken } },
  )
  if (claimed.modifiedCount === 0) {
    // Finished or waiting: nothing to do. Still running under someone else's lease: that worker may
    // have died, so fail this delivery and let the queue retry after the lease runs out.
    const current = await runs.findOne({ _id: runId }, { projection: { status: 1, lockedUntil: 1 } })
    if (current?.status === 'running') throw new Error(`Run ${runId.toHexString()} is busy; retrying later`)
    return
  }
  const release = { lockedUntil: null, lockToken: null }

  try {
    const run = await runs.findOne({ _id: runId, lockToken })
    if (!run) return
    const ctx = await loadContext(deps, scope, run, now)
    if (typeof ctx === 'string') {
      await finish(scope, run, 'failed', ctx, { sentSomething: run.log.some((l) => l.status === 'sent') })
      return
    }
    let { cursor, steps } = run
    let sentSomething = run.log.some((l) => l.status === 'sent')
    let skippedSomething = run.log.some((l) => l.status === 'skipped_policy')

    for (;;) {
      const node = ctx.graph.nodes.find((n) => n.id === cursor)
      if (!node) return await finish(scope, run, 'failed', 'missing_step', { sentSomething })
      if (steps >= MAX_RUN_STEPS) return await finish(scope, run, 'failed', 'too_many_steps', { sentSomething })
      const attempt = run.visits[node.id] ?? 0
      const outcome = await runNode(ctx, node, attempt)

      if (outcome.kind === 'retry_later') {
        await runs.updateOne({ _id: run._id, lockToken }, { $set: { ...release, updatedAt: now } })
        await enqueueStep(deps, orgId, run._id, Math.min(outcome.delaySec, MAX_DELAY_SEC))
        return
      }
      const entry = 'log' in outcome && outcome.log ? { nodeId: node.id, kind: node.type, ...outcome.log, at: now } : null
      if (entry?.status === 'sent') sentSomething = true
      if (entry?.status === 'skipped_policy') skippedSomething = true
      const advance = {
        $inc: { steps: 1, [`visits.${node.id}`]: 1 },
        ...(entry ? { $push: { log: entry } } : {}),
      }
      steps++
      run.visits[node.id] = attempt + 1

      if (outcome.kind === 'next' && outcome.next) {
        cursor = outcome.next
        await runs.updateOne({ _id: run._id, lockToken }, { ...advance, $set: { cursor, updatedAt: now } })
        continue
      }
      if (outcome.kind === 'wait') {
        await runs.updateOne({ _id: run._id, lockToken }, { ...advance, $set: { status: 'waiting', ...release, updatedAt: now } })
        // Where taps can be read from the conversation, look for this one in a few seconds (the minute
        // check covers it if scheduling fails).
        if (ctx.provider.listMessagesFrom) {
          await scheduleQuickTapChecks(deps.queue, orgId, run._id, now).catch((err: unknown) =>
            deps.logger.warn({ err, runId: run._id.toHexString() }, 'quick tap check not scheduled; the minute check covers it'),
          )
        }
        return
      }
      if (outcome.kind === 'fail') {
        await runs.updateOne({ _id: run._id, lockToken }, advance)
        return await finish(scope, run, 'failed', outcome.reason, { sentSomething })
      }
      if (outcome.kind === 'stop') {
        await runs.updateOne({ _id: run._id, lockToken }, advance)
        return await finish(scope, run, sentSomething ? 'completed' : 'skipped', undefined, { sentSomething })
      }
      // `end`, or a node with nowhere to go: the run is over.
      const endEntry = outcome.kind === 'end' ? { $push: { log: { nodeId: node.id, kind: node.type, status: 'done' as const, at: now } } } : {}
      await runs.updateOne({ _id: run._id, lockToken }, { ...advance, ...endEntry })
      return await finish(scope, run, !sentSomething && skippedSomething ? 'skipped' : 'completed', undefined, { sentSomething })
    }
  } finally {
    await runs.updateOne({ _id: runId, lockToken }, { $set: release })
  }
}

async function loadContext(deps: EngineDeps, scope: TenantScope, run: RunDoc, now: Date): Promise<RunContext | string> {
  const [version, account, contact, comment, workspaceActive] = await Promise.all([
    loadVersion(scope, run.automationId, run.version),
    scope.collection<SocialAccountDoc>('social_accounts').findOne({ _id: run.accountId }),
    scope.collection<Contact>('contacts').findOne({ _id: run.contactId }),
    scope.collection<Comment>('comments').findOne({ _id: run.commentDocId }),
    workspaceCanSend(deps.data, scope.orgId, now, { billing: deps.env.BILLING_ENABLED }),
  ])
  if (!version) return 'missing_version'
  if (!account) return 'account_disconnected'
  if (!contact) return 'missing_contact'
  const provider = deps.providerFor?.(account.provider) ?? getProvider(deps.env, account.provider)
  const providerCtx: ProviderContext = {
    providerAccountId: account.providerAccountId,
    accessToken: decryptSecret(account.token, deps.keyring),
    scope,
    accountId: account._id,
  }
  return { deps, scope, run, graph: version.graph, account, contact, comment, provider, providerCtx, workspaceActive, now }
}

async function finish(
  scope: TenantScope,
  run: Pick<RunDoc, '_id' | 'automationId'>,
  status: Extract<RunStatus, 'completed' | 'failed' | 'skipped'>,
  error: string | undefined,
  opts: { sentSomething: boolean; extraFilter?: Record<string, unknown> },
) {
  const now = new Date()
  const done = await runsOf(scope).updateOne(
    { _id: run._id, status: 'running', ...opts.extraFilter },
    {
      $set: { status, ...(error ? { error } : {}), lockedUntil: null, lockToken: null, updatedAt: now },
      // Nothing reached the person: let them trigger this automation on this post again later.
      ...(opts.sentSomething ? {} : { $unset: { cooldownKey: '' } }),
    },
  )
  if (done.modifiedCount === 1) {
    await scope.collection<AutomationDoc>('automations').updateOne({ _id: run.automationId }, { $inc: { [`stats.${status}`]: 1 } })
  }
}

async function runNode(ctx: RunContext, node: GraphNode, attempt: number): Promise<Outcome> {
  const next = nextNodeId(ctx.graph, node.id)
  // The tap AutoDM waits for, plus (optionally) a button that opens the account's own profile.
  const buttonsFor = (tap: string | undefined, profile: string | undefined): OutboundMessage['buttons'] => {
    if (!tap || !next) return undefined
    const profileButton = profile && ctx.account.username ? [{ type: 'url' as const, title: profile, url: profileUrl(ctx.account.username) }] : []
    return [...profileButton, { type: 'postback' as const, title: tap, payload: tapPayload(ctx.run._id.toHexString(), next) }]
  }

  switch (node.type) {
    case 'trigger':
      return { kind: 'next', next }
    case 'public_reply': {
      const text = pickVariant(node.config.variants, ctx.run.commentId)
      return sendStep(ctx, node, attempt, 'public_reply', { text }, next)
    }
    case 'private_reply':
    case 'send_message': {
      const buttons = buttonsFor(node.config.button?.title, node.config.profileButton?.title)
      const message = { text: messageWithLink(node.config.text, node.config.link), ...(buttons ? { buttons } : {}) }
      const out = await sendStep(ctx, node, attempt, node.type === 'private_reply' ? 'private_reply' : 'dm', message, next)
      // A message with a button that never arrived: waiting for its tap would let any later
      // message from this person resume the run. End it here instead.
      if (buttons && out.kind === 'next' && out.log && out.log.status !== 'sent') return { kind: 'stop', log: out.log }
      return out
    }
    case 'wait_for_tap':
      return { kind: 'wait', log: { status: 'waiting' } }
    case 'follow_check': {
      const result = await checkFollow(ctx)
      await ctx.scope
        .collection<Contact>('contacts')
        .updateOne({ _id: ctx.contact._id }, { $set: { followStatus: { value: result, checkedAt: ctx.now } } })
      const log = { status: 'done' as const, result, ...(result === 'unknown' ? { reason: 'follow_status_unavailable' } : {}) }
      return { kind: 'next', next: nextNodeId(ctx.graph, node.id, result), log }
    }
    case 'end':
      return { kind: 'end' }
  }
}

/** Spec §10.4: asked once per tap; "can't tell" (including platform errors) takes the fallback branch. */
async function checkFollow(ctx: RunContext): Promise<'following' | 'not_following' | 'unknown'> {
  try {
    return await ctx.provider.checkFollowStatus(ctx.providerCtx, ctx.contact.providerUserId)
  } catch (err) {
    if (err instanceof ProviderError && err.retryable) throw err
    ctx.deps.logger.warn({ err }, 'follow status unavailable')
    return 'unknown'
  }
}

/** Policy → rate limit → claim → platform call → record. Never sends the same visit twice. */
async function sendStep(
  ctx: RunContext,
  node: GraphNode,
  attempt: number,
  kind: SendKind,
  message: OutboundMessage,
  next: string | null,
): Promise<Outcome> {
  const stepsCol = ctx.scope.collection<RunStepDoc>('run_steps')
  const key = { runId: ctx.run._id, nodeId: node.id, attempt }
  const text = message.text
  const existing = await stepsCol.findOne(key)
  if (existing?.status === 'sent') return { kind: 'next', next, log: { status: 'sent', text } }
  if (existing?.status === 'skipped_policy') return { kind: 'next', next, log: { status: 'skipped_policy', reason: existing.reason ?? '', text } }
  if (existing?.status === 'failed') return { kind: 'fail', reason: existing.reason ?? 'send_failed', log: { status: 'failed', reason: existing.reason ?? '', text } }

  const record = (status: RunStepDoc['status'], extra: Partial<RunStepDoc> = {}) =>
    stepsCol.updateOne(key, { $set: { kind, status, ...extra, updatedAt: ctx.now }, $setOnInsert: { createdAt: ctx.now } }, { upsert: true })

  const policy = checkPolicy({
    kind,
    now: ctx.now,
    accountStatus: ctx.account.status,
    workspaceActive: ctx.workspaceActive,
    contact: ctx.contact,
    comment: ctx.comment && ctx.comment.privateReplyRunId?.equals(ctx.run._id) ? { ...ctx.comment, privateReplySentAt: null } : ctx.comment,
  })
  if (!policy.ok) {
    await record('skipped_policy', { reason: policy.reason })
    return { kind: 'next', next, log: { status: 'skipped_policy', reason: policy.reason, text } }
  }

  const limit = (ctx.deps.limitsFor ?? hourlyLimitsFor)(ctx.account.provider)[kind]
  if (limit !== undefined) {
    const slot = await takeSlot(ctx.deps.data, `send:${ctx.account._id.toHexString()}:${kind}`, limit, RATE_WINDOW_SEC, ctx.now)
    if (!slot.ok) return { kind: 'retry_later', delaySec: slot.retryAfterSec }
  }

  if (kind === 'private_reply' && ctx.comment) {
    // One private reply per comment, across every automation: claim it atomically (spec §10.3).
    const claim = await ctx.scope.collection<Comment>('comments').updateOne(
      { _id: ctx.comment._id, $or: [{ privateReplySentAt: { $exists: false } }, { privateReplyRunId: ctx.run._id }] },
      { $set: { privateReplySentAt: ctx.now, privateReplyRunId: ctx.run._id } },
    )
    if (claim.matchedCount === 0) {
      await record('skipped_policy', { reason: 'already_replied_privately' })
      return { kind: 'next', next, log: { status: 'skipped_policy', reason: 'already_replied_privately', text } }
    }
  }

  await record('sending')
  try {
    const sent =
      kind === 'public_reply'
        ? await ctx.provider.sendPublicCommentReply(ctx.providerCtx, ctx.run.commentId, message.text)
        : kind === 'private_reply'
          ? await ctx.provider.sendPrivateReply(ctx.providerCtx, ctx.run.commentId, message)
          : await ctx.provider.sendDirectMessage(ctx.providerCtx, ctx.contact.providerUserId, message)
    await record('sent', { providerRef: sent.id })
    if (kind !== 'public_reply' && ctx.account.messagesBlockedAt) await messagesWorkAgain(ctx)
    return { kind: 'next', next, log: { status: 'sent', text } }
  } catch (err) {
    if (!(err instanceof ProviderError) || err.retryable) throw err // the queue retries with backoff
    // Refusals that mean "not for this person, right now": skip the step and carry on.
    const skip = skipReason(err.providerCode, kind)
    if (skip) {
      await record('skipped_policy', { reason: skip })
      return { kind: 'next', next, log: { status: 'skipped_policy', reason: skip, text } }
    }
    if (err.providerCode === 'messages_access_off') {
      // Not this person's fault: the account switched messages off. The account page says how to fix it,
      // and the message is sent again once messages work (resendMissedMessages).
      await ctx.scope
        .collection<SocialAccountDoc>('social_accounts')
        .updateOne({ _id: ctx.account._id, messagesBlockedAt: { $exists: false } }, { $set: { messagesBlockedAt: ctx.now, updatedAt: ctx.now } })
    }
    if (err.providerCode === 'token_invalid') {
      // Instagram no longer accepts this access: the account page asks the owner to reconnect.
      await ctx.scope
        .collection<SocialAccountDoc>('social_accounts')
        .updateOne({ _id: ctx.account._id, status: 'active' }, { $set: { status: 'expired', lastError: 'token_invalid', updatedAt: ctx.now } })
    }
    await record('failed', { reason: err.providerCode })
    return { kind: 'fail', reason: err.providerCode, log: { status: 'failed', reason: err.providerCode, text } }
  }
}

/** A message went through, so Instagram allows messages again: clear the warning and send what was missed. */
async function messagesWorkAgain(ctx: RunContext): Promise<void> {
  const cleared = await ctx.scope
    .collection<SocialAccountDoc>('social_accounts')
    .updateOne({ _id: ctx.account._id, messagesBlockedAt: { $exists: true } }, { $unset: { messagesBlockedAt: '' } })
  if (cleared.modifiedCount === 1) await resendMissedMessages(ctx.deps, ctx.scope.orgId, ctx.account._id)
}

/**
 * The `run.step` job. On the queue's last attempt, a run whose step still fails is marked failed
 * ("gave_up") so it never stays "Running" forever, unless another worker is actively holding it.
 */
export async function runStepJob(deps: EngineDeps, orgId: ObjectId, runId: ObjectId, opts: { finalAttempt: boolean }): Promise<void> {
  try {
    await executeRun(deps, orgId, runId)
  } catch (err) {
    if (opts.finalAttempt) {
      const scope = deps.data.forOrg(orgId)
      const run = await runsOf(scope).findOne({ _id: runId }, { projection: { automationId: 1, log: 1 } })
      const now = deps.now?.() ?? new Date()
      if (run) {
        // Meta's app-wide request limit (shared allowance) is worth naming: "Send again" works once it clears.
        const reason = err instanceof ProviderError && err.providerCode === 'rate_limited' ? 'meta_limit' : 'gave_up'
        await finish(scope, run, 'failed', reason, {
          sentSomething: run.log.some((l) => l.status === 'sent'),
          extraFilter: { $or: [{ lockedUntil: null }, { lockedUntil: { $exists: false } }, { lockedUntil: { $lt: now } }] },
        })
      }
    }
    throw err
  }
}
