import type { SocialAccountDoc } from '../accounts/service.ts'
import type { DataAccess } from '../data/access.ts'
import { ObjectId } from '../db/index.ts'
import type { TenantDoc } from '../db/tenant.ts'
import type { Env } from '../env.ts'
import type { Logger } from '../log.ts'
import { getProvider } from '../providers/registry.ts'
import type { SocialProvider } from '../providers/types.ts'
import type { JobQueue } from '../queue/types.ts'
import { ProviderError } from '../errors.ts'
import { decryptSecret } from '../security/crypto.ts'
import type { Keyring } from '../security/crypto.ts'
import { storeEvents } from './ingest.ts'
import type { ContactDoc } from './process.ts'

const LOOKBACK_MS = 24 * 3_600_000
/** Each check re-reads a little before the last one, so a comment can't slip between two checks. */
const OVERLAP_MS = 2 * 60_000
const MEDIA_PER_CHECK = 10
/** Comments arrive as notifications; the comment check is a safety net, so each account is read this often. */
const COMMENT_CHECK_EVERY_MS = 15 * 60_000
/** After Meta says the app is at (or near) its hourly request limit, background checks wait this long. */
const BACKOFF_MS = 20 * 60_000

type BackoffDoc = { _id: string; until: Date; reason: string }

/**
 * Meta's request allowance is per app and shared with everything else using it (VOYCELL's other
 * features), so background checks stop for a while as soon as Meta says it's at the limit. Sends
 * are never paused by this.
 */
async function checksPaused(deps: PollDeps, provider: string, now: Date): Promise<boolean> {
  const doc = await deps.data.system<BackoffDoc>('provider_backoff').findOne({ _id: provider })
  return Boolean(doc && doc.until > now)
}

async function pauseChecksIfLimited(deps: PollDeps, provider: string, err: unknown, now: Date): Promise<boolean> {
  if (!(err instanceof ProviderError) || err.providerCode !== 'rate_limited') return false
  const until = new Date(now.getTime() + BACKOFF_MS)
  await deps.data.system<BackoffDoc>('provider_backoff').updateOne({ _id: provider }, { $set: { until, reason: err.message } }, { upsert: true })
  deps.logger.warn({ provider, until: until.toISOString() }, 'Meta request limit reached: background checks paused')
  return true
}

export interface PollDeps {
  data: DataAccess
  env: Env
  keyring: Keyring
  logger: Logger
  queue: JobQueue
  providerFor?: (id: SocialAccountDoc['provider']) => SocialProvider
}

/**
 * Comment check: for connected accounts with an automation switched on, ask the platform for new
 * comments and feed them into the normal pipeline (deduplicated with webhooks). Used while Meta isn't
 * delivering comment notifications (before App Review) and as a safety net afterwards.
 */
export async function pollComments(deps: PollDeps, now = new Date()): Promise<{ accounts: number; comments: number }> {
  const providerFor = deps.providerFor ?? ((id) => getProvider(deps.env, id))
  const db = await deps.data.db()
  // Maintenance scan across workspaces: ids only; each account is then read through its workspace scope.
  const refs = await db
    .collection<{ _id: ObjectId; orgId: ObjectId }>('social_accounts')
    .find({ status: 'active', provider: { $ne: 'mock' } }, { projection: { _id: 1, orgId: 1 } })
    .toArray()
  const result = { accounts: 0, comments: 0 }
  for (const ref of refs) {
    const scope = deps.data.forOrg(ref.orgId)
    const live = await scope.collection('automations').countDocuments({ status: 'active', 'trigger.accountId': ref._id })
    if (live === 0) continue
    const accounts = scope.collection<SocialAccountDoc>('social_accounts')
    const account = await accounts.findOne({ _id: ref._id })
    if (!account) continue
    if (account.lastCommentPollAt && now.getTime() - account.lastCommentPollAt.getTime() < COMMENT_CHECK_EVERY_MS) continue
    if (await checksPaused(deps, account.provider, now)) continue
    const provider = providerFor(account.provider)
    if (!provider.listRecentComments) continue
    const since = new Date(
      Math.max(account.connectedAt.getTime(), now.getTime() - LOOKBACK_MS, (account.lastCommentPollAt?.getTime() ?? 0) - OVERLAP_MS),
    )
    try {
      const events = await provider.listRecentComments(
        { providerAccountId: account.providerAccountId, accessToken: decryptSecret(account.token, deps.keyring), scope, accountId: account._id },
        { since, mediaLimit: MEDIA_PER_CHECK },
      )
      const { accepted } = await storeEvents(deps, provider.id, events)
      await accounts.updateOne({ _id: account._id }, { $set: { lastCommentPollAt: now } })
      result.accounts++
      result.comments += accepted
      if (accepted > 0) deps.logger.info({ accountId: account._id.toHexString(), accepted }, 'comment check found new comments')
    } catch (err) {
      if (!(await pauseChecksIfLimited(deps, account.provider, err, now))) {
        deps.logger.warn({ err, accountId: account._id.toHexString() }, 'comment check failed; will try again')
      }
    }
  }
  return result
}

/**
 * How often the minute check reads someone who waits for a tap: most taps come within minutes, and each
 * read costs Meta time from the app's shared hourly allowance.
 */
function tapCheckEveryMs(waitingMs: number): number {
  if (waitingMs < 15 * 60_000) return 60_000
  if (waitingMs < 2 * 3_600_000) return 10 * 60_000
  return 60 * 60_000
}

/** A reply counts as a tap only within 24 h of the button (engine rule), so older waits aren't read. */
const TAP_WINDOW_MS = 24 * 3_600_000
/** The button goes out just before the run starts waiting: read a little earlier so a quick tap isn't missed. */
const TAP_SLACK_MS = 60_000
const PEOPLE_PER_CHECK = 50

/**
 * Tap check: for people a run is waiting on, read their conversation and feed new messages (button taps
 * show as their title) into the normal pipeline. Meta keeps taps in the conversation even when it sends
 * no message notification. Same event key as a notification, so each tap is handled once.
 */
export async function pollTaps(deps: PollDeps, now = new Date()): Promise<{ people: number; taps: number }> {
  const db = await deps.data.db()
  // Maintenance scan across workspaces: ids and wait times only; details are read through each workspace scope.
  const waiting = await db
    .collection<{ _id: ObjectId; orgId: ObjectId; accountId: ObjectId; contactId: ObjectId; updatedAt: Date }>('automation_runs')
    .find({ status: 'waiting', updatedAt: { $gte: new Date(now.getTime() - TAP_WINDOW_MS), $lte: now } }, { projection: { orgId: 1, accountId: 1, contactId: 1, updatedAt: 1 } })
    .sort({ updatedAt: -1 })
    .toArray()

  // One read per person: their earliest wait decides how far back to look, their latest how often.
  const people = new Map<string, { orgId: ObjectId; accountId: ObjectId; contactId: ObjectId; since: Date; latest: Date }>()
  for (const run of waiting) {
    if (!run.accountId || !run.contactId) continue
    const key = `${run.accountId.toHexString()}:${run.contactId.toHexString()}`
    const since = new Date(run.updatedAt.getTime() - TAP_SLACK_MS)
    const seen = people.get(key)
    if (seen) {
      seen.since = since < seen.since ? since : seen.since
      seen.latest = run.updatedAt > seen.latest ? run.updatedAt : seen.latest
    } else if (people.size < PEOPLE_PER_CHECK) {
      people.set(key, { orgId: run.orgId, accountId: run.accountId, contactId: run.contactId, since, latest: run.updatedAt })
    }
  }

  const result = { people: 0, taps: 0 }
  for (const person of people.values()) {
    const taps = await checkPersonForTaps(deps, person, now, tapCheckEveryMs(now.getTime() - person.latest.getTime()))
    if (taps === null) continue
    result.people++
    result.taps += taps
  }
  return result
}

/**
 * Reads one person's conversation and feeds their messages since `since` into the pipeline. Returns how
 * many were new, or null when there's nothing to read (account gone, platform keeps no conversations).
 */
async function checkPersonForTaps(
  deps: PollDeps,
  person: { orgId: ObjectId; accountId: ObjectId; contactId: ObjectId; since: Date },
  now: Date,
  minGapMs = 0,
): Promise<number | null> {
  const providerFor = deps.providerFor ?? ((id) => getProvider(deps.env, id))
  const scope = deps.data.forOrg(person.orgId)
  const account = await scope.collection<SocialAccountDoc>('social_accounts').findOne({ _id: person.accountId, status: 'active' })
  if (!account) return null
  const provider = providerFor(account.provider)
  if (!provider.listMessagesFrom) return null
  const contact = await scope.collection<ContactDoc>('contacts').findOne({ _id: person.contactId })
  if (!contact) return null
  // A little slack so a check that ran a few seconds late in the last round still counts.
  if (minGapMs > 0 && contact.lastTapCheckAt && now.getTime() - contact.lastTapCheckAt.getTime() < minGapMs - 5_000) return null
  if (await checksPaused(deps, account.provider, now)) return null
  const who = { providerUserId: contact.providerUserId, ...(contact.username ? { username: contact.username } : {}) }
  try {
    const found = await provider.listMessagesFrom(
      { providerAccountId: account.providerAccountId, accessToken: decryptSecret(account.token, deps.keyring), scope, accountId: account._id },
      {
        userId: contact.providerUserId,
        ...(contact.username ? { username: contact.username } : {}),
        since: person.since,
        ...(contact.conversationId ? { threadId: contact.conversationId } : {}),
      },
    )
    await scope
      .collection<ContactDoc>('contacts')
      .updateOne({ _id: contact._id }, { $set: { lastTapCheckAt: now, ...(found.threadId ? { conversationId: found.threadId } : {}) } })
    // Found in this person's thread, so it's theirs, whatever id the conversation shows for them.
    const events = found.events.filter((e) => !e.isEcho && e.occurredAt >= person.since).map((e) => ({ ...e, actor: who }))
    const { accepted } = await storeEvents(deps, provider.id, events)
    if (accepted > 0) deps.logger.info({ accountId: account._id.toHexString(), accepted }, 'tap check found taps Meta did not send')
    return accepted
  } catch (err) {
    if (!(await pauseChecksIfLimited(deps, account.provider, err, now))) {
      deps.logger.warn({ err, accountId: account._id.toHexString() }, 'tap check failed; will try again')
    }
    return 0
  }
}

export const TAP_CHECK_JOB = 'taps.check'
/**
 * Seconds between quick checks once a button goes out: nine reads over about 100 s, closest together
 * while people usually tap. Each read takes Meta 1–3 s of the app's shared hourly allowance, which 2 s
 * checks used up on 2026-12-04, so keep this short list short.
 */
export const QUICK_TAP_CHECKS = [3, 4, 5, 6, 8, 10, 15, 20, 30]

export interface TapCheckPayload {
  orgId: string
  runId: string
  /** When the run started waiting on this button; a newer wait has its own checks. */
  waitingSince: string
  check: number
}

/** First quick check, 3 seconds after a run starts waiting for a tap. */
export async function scheduleQuickTapChecks(queue: JobQueue, orgId: ObjectId, runId: ObjectId, waitingSince: Date): Promise<void> {
  const payload: TapCheckPayload = { orgId: orgId.toHexString(), runId: runId.toHexString(), waitingSince: waitingSince.toISOString(), check: 0 }
  await queue.enqueue({ type: TAP_CHECK_JOB, payload }, { delaySec: QUICK_TAP_CHECKS[0] as number })
}

/** One quick check: read the conversation, then schedule the next while the run still waits on that button. */
export async function quickTapCheck(deps: PollDeps, payload: TapCheckPayload): Promise<void> {
  const orgId = new ObjectId(payload.orgId)
  const run = await deps.data
    .forOrg(orgId)
    .collection<TenantDoc & { status: string; updatedAt: Date; accountId: ObjectId; contactId: ObjectId }>('automation_runs')
    .findOne({ _id: new ObjectId(payload.runId) }, { projection: { status: 1, updatedAt: 1, accountId: 1, contactId: 1 } })
  // Tapped, finished, or waiting on a newer button (which has its own checks): nothing more to do here.
  if (!run || run.status !== 'waiting' || run.updatedAt.getTime() !== new Date(payload.waitingSince).getTime()) return
  const now = new Date()
  const account = await deps.data.forOrg(orgId).collection<SocialAccountDoc>('social_accounts').findOne({ _id: run.accountId }, { projection: { provider: 1 } })
  // Meta's allowance is used up: stop here; the minute check picks the tap up once checks resume.
  if (!account || (await checksPaused(deps, account.provider, now))) return
  // Schedule the next check first, so a slow read (1–3 s on Instagram) doesn't stretch the gaps. A check
  // that finds the run tapped stops the chain; overlapping reads of the same tap are deduplicated.
  const next = QUICK_TAP_CHECKS[payload.check + 1]
  if (next !== undefined) await deps.queue.enqueue({ type: TAP_CHECK_JOB, payload: { ...payload, check: payload.check + 1 } }, { delaySec: next })
  await checkPersonForTaps(deps, { orgId, accountId: run.accountId, contactId: run.contactId, since: new Date(run.updatedAt.getTime() - TAP_SLACK_MS) }, now)
}
