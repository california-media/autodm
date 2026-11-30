import { matchesKeywords, nextNodeId, parseTapPayload } from '@autodm/shared'
import type { AutomationDoc, AutomationVersionDoc } from '../automations/service.ts'
import { ObjectId } from '../db/index.ts'
import type { TenantScope } from '../db/index.ts'
import type { CommentDoc } from '../events/process.ts'
import type { NormalizedEvent } from '../providers/events.ts'
import { RUN_STEP_JOB } from './types.ts'
import type { EngineDeps, RunDoc } from './types.ts'

const DUPLICATE_KEY = 11000
const HOUR_MS = 3_600_000
/** How long a run waits for a tap before it expires. */
export const WAIT_LIMIT_MS = 7 * 24 * HOUR_MS
/** How long after the button a typed reply still counts as the tap. */
export const TYPED_REPLY_WINDOW_MS = 24 * HOUR_MS
export const runsOf = (scope: TenantScope) => scope.collection<RunDoc>('automation_runs')

export async function loadVersion(scope: TenantScope, automationId: ObjectId, n: number): Promise<AutomationVersionDoc | null> {
  return scope.collection<AutomationVersionDoc>('automation_versions').findOne({ automationId, n })
}

export function enqueueStep(deps: EngineDeps, orgId: ObjectId, runId: ObjectId, delaySec?: number): Promise<void> {
  return deps.queue.enqueue(
    { type: RUN_STEP_JOB, payload: { orgId: orgId.toHexString(), runId: runId.toHexString() }, orgId: orgId.toHexString() },
    delaySec ? { delaySec } : {},
  )
}

/**
 * Spec §10.2 steps 4–7: the oldest live automation on this account whose posts and keywords match
 * starts a run; the others are skipped. One run per automation and comment, and per person and post.
 */
export async function startRunsForComment(
  deps: EngineDeps,
  ctx: { orgId: ObjectId; accountId: ObjectId; commentId: ObjectId; contactId: ObjectId },
): Promise<ObjectId | null> {
  const scope = deps.data.forOrg(ctx.orgId)
  const comment = await scope.collection<CommentDoc>('comments').findOne({ _id: ctx.commentId })
  if (!comment || comment.isOwn) return null

  const live = await scope
    .collection<AutomationDoc>('automations')
    .find({ status: 'active', 'trigger.accountId': ctx.accountId })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()
  const match = live.find((a) => {
    const t = a.trigger
    if (!t || a.activeVersion === null) return false
    const onPost = t.postScope === 'all' || (comment.postId !== null && t.postScope.includes(comment.postId))
    return onPost && matchesKeywords(comment.text, t.keywords)
  })
  if (!match || match.activeVersion === null) return null

  const version = await loadVersion(scope, match._id, match.activeVersion)
  const trigger = version?.graph.nodes.find((n) => n.type === 'trigger')
  if (!version || !trigger) {
    deps.logger.error({ automationId: match._id.toHexString() }, 'live automation has no version graph')
    return null
  }

  const now = deps.now?.() ?? new Date()
  let runId: ObjectId
  try {
    runId = await runsOf(scope).insertOne({
      automationId: match._id,
      version: version.n,
      accountId: ctx.accountId,
      contactId: ctx.contactId,
      commentId: comment.providerCommentId,
      commentDocId: comment._id,
      postId: comment.postId,
      cooldownKey: `${ctx.contactId.toHexString()}:${comment.postId ?? ''}`,
      status: 'running',
      cursor: trigger.id,
      visits: {},
      steps: 0,
      log: [],
      lockedUntil: null,
      createdAt: now,
      updatedAt: now,
    })
  } catch (err) {
    if ((err as { code?: number }).code !== DUPLICATE_KEY) throw err
    // Already handled (redelivery) or this person already got this automation on this post.
    // If it was this very comment and its first step never got queued, queue it again (steps are idempotent).
    const existing = await runsOf(scope).findOne({ automationId: match._id, commentId: comment.providerCommentId, status: 'running' })
    if (existing) await enqueueStep(deps, ctx.orgId, existing._id)
    return null
  }
  await scope.collection<AutomationDoc>('automations').updateOne({ _id: match._id }, { $inc: { 'stats.runs': 1 } })
  await enqueueStep(deps, ctx.orgId, runId)
  return runId
}

/**
 * Spec §10.4 step 2: a button tap (or a typed reply) resumes the run waiting for it. Runs finish on
 * their own version even if the automation was paused or edited since.
 */
export async function resumeRunsForInbound(
  deps: EngineDeps,
  ctx: { orgId: ObjectId; accountId: ObjectId; contactId: ObjectId; event: NormalizedEvent },
): Promise<ObjectId | null> {
  const scope = deps.data.forOrg(ctx.orgId)
  const runs = runsOf(scope)
  const now = deps.now?.() ?? new Date()
  const tap = parseTapPayload(ctx.event.payload)
  const mine = { accountId: ctx.accountId, contactId: ctx.contactId, status: 'waiting' as const }
  // A tap on our button works for as long as the run waits (≤ 7 days, then it expires). A typed reply
  // only counts as a tap within 24 hours of the button, so later unrelated messages never resume it.
  const run = tap
    ? await runs.findOne({ ...mine, _id: new ObjectId(tap.runId), cursor: tap.nodeId, updatedAt: { $gte: new Date(now.getTime() - WAIT_LIMIT_MS) } })
    : ((await runs.find({ ...mine, updatedAt: { $gte: new Date(now.getTime() - TYPED_REPLY_WINDOW_MS) } }).sort({ updatedAt: -1 }).limit(1).toArray())[0] ?? null)
  if (!run) return null

  const version = await loadVersion(scope, run.automationId, run.version)
  const next = version ? (nextNodeId(version.graph, run.cursor, 'tapped') ?? nextNodeId(version.graph, run.cursor)) : null
  if (!next) {
    await runs.updateOne({ _id: run._id, status: 'waiting' }, { $set: { status: 'failed', error: 'missing_step', updatedAt: now } })
    return null
  }
  const resumed = await runs.updateOne(
    { _id: run._id, status: 'waiting', cursor: run.cursor },
    {
      $set: { status: 'running', cursor: next, steps: 0, updatedAt: now },
      $inc: { [`visits.${run.cursor}`]: 1 },
      $push: { log: { nodeId: run.cursor, kind: 'wait_for_tap', status: 'tapped', at: now } },
    },
  )
  if (resumed.modifiedCount === 0) return null // another delivery of the same tap got there first
  await enqueueStep(deps, ctx.orgId, run._id)
  return run._id
}

/** Daily: runs that waited longer than 7 days for a tap end as skipped ("they didn't tap"). */
export async function expireWaitingRuns(data: EngineDeps['data'], now = new Date()): Promise<{ expired: number }> {
  const db = await data.db()
  // Maintenance scan across workspaces: ids only; each update goes through its workspace scope.
  const stale = await db
    .collection<{ _id: ObjectId; orgId: ObjectId; automationId: ObjectId }>('automation_runs')
    .find({ status: 'waiting', updatedAt: { $lt: new Date(now.getTime() - WAIT_LIMIT_MS) } }, { projection: { _id: 1, orgId: 1, automationId: 1 } })
    .toArray()
  let expired = 0
  for (const ref of stale) {
    const scope = data.forOrg(ref.orgId)
    const done = await runsOf(scope).updateOne({ _id: ref._id, status: 'waiting' }, { $set: { status: 'skipped', error: 'expired', updatedAt: now } })
    if (done.modifiedCount === 1) {
      expired++
      await scope.collection<AutomationDoc>('automations').updateOne({ _id: ref.automationId }, { $inc: { 'stats.skipped': 1 } })
    }
  }
  return { expired }
}
