import { createHash } from 'node:crypto'
import {
  compileSimple,
  keywordsOverlap,
  simpleAutomationSchema,
  summarizeTrigger,
  validateGraph,
} from '@autodm/shared'
import type { AutomationStats, AutomationStatus, AutomationSummary, Capability, Graph, KeywordRules, SimpleAutomation } from '@autodm/shared'
import type { SocialAccountDoc } from '../accounts/service.ts'
import { recordAudit } from '../audit/service.ts'
import { ObjectId } from '../db/index.ts'
import type { TenantDoc, TenantScope } from '../db/index.ts'
import { NotFoundError, ValidationError } from '../errors.ts'
import { capabilitiesFor } from '../providers/registry.ts'

/** What the engine matches against; copied from the live version so drafts never affect matching. */
export interface LiveTrigger {
  accountId: ObjectId
  postScope: 'all' | string[]
  keywords: KeywordRules
}

export type AutomationDoc = TenantDoc & {
  accountId: ObjectId
  /** Which social account, by platform id: lets a reconnected account (new _id) pick its automations up again. */
  accountRef?: { provider: string; providerAccountId: string }
  name: string
  status: AutomationStatus
  /** The draft: what the editor shows. Goes live only through activateAutomation. */
  form: SimpleAutomation
  activeVersion: number | null
  /** Fingerprint of the form that went live, to tell whether the draft has unpublished changes. */
  publishedHash: string | null
  trigger: LiveTrigger | null
  stats: AutomationStats
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

export type AutomationVersionDoc = TenantDoc & {
  automationId: ObjectId
  n: number
  form: SimpleAutomation
  graph: Graph
  source: 'manual'
  createdBy: string
  createdAt: Date
}

const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i
const EMPTY_STATS: AutomationStats = { runs: 0, completed: 0, skipped: 0, failed: 0 }

const automationsOf = (scope: TenantScope) => scope.collection<AutomationDoc>('automations')
const versionsOf = (scope: TenantScope) => scope.collection<AutomationVersionDoc>('automation_versions')
const fingerprint = (form: SimpleAutomation) => createHash('sha256').update(JSON.stringify(form)).digest('hex')

async function load(scope: TenantScope, id: string): Promise<AutomationDoc> {
  const doc = OBJECT_ID_HEX.test(id) ? await automationsOf(scope).findOne({ _id: new ObjectId(id), status: { $ne: 'archived' } }) : null
  if (!doc) throw new NotFoundError('Automation not found')
  return doc
}

async function accountFor(scope: TenantScope, accountId: string): Promise<SocialAccountDoc> {
  const account = OBJECT_ID_HEX.test(accountId)
    ? await scope.collection<SocialAccountDoc>('social_accounts').findOne({ _id: new ObjectId(accountId) })
    : null
  if (!account) throw new ValidationError('Choose an account', { field: 'accountId' })
  return account
}

function parseForm(form: SimpleAutomation): SimpleAutomation {
  const parsed = simpleAutomationSchema.safeParse(form)
  if (!parsed.success) throw new ValidationError('Check the highlighted fields', { issues: parsed.error.issues })
  return parsed.data
}

function audit(scope: TenantScope, userId: string, action: Parameters<typeof recordAudit>[1]['action'], doc: Pick<AutomationDoc, '_id' | 'name'>, meta = {}) {
  return recordAudit(scope, {
    actorId: userId,
    actorType: 'user',
    action,
    target: { type: 'automation', id: doc._id.toHexString() },
    meta: { name: doc.name, ...meta },
  })
}

export const hasUnpublishedChanges = (doc: Pick<AutomationDoc, 'activeVersion' | 'publishedHash' | 'form'>) =>
  doc.activeVersion !== null && doc.publishedHash !== fingerprint(doc.form)

export async function createAutomation(scope: TenantScope, userId: string, input: SimpleAutomation): Promise<{ id: string }> {
  const form = parseForm(input)
  const account = await accountFor(scope, form.accountId)
  const now = new Date()
  const doc = {
    accountId: account._id,
    accountRef: { provider: account.provider, providerAccountId: account.providerAccountId },
    name: form.name,
    status: 'draft' as const,
    form,
    activeVersion: null,
    publishedHash: null,
    trigger: null,
    stats: { ...EMPTY_STATS },
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
  }
  const _id = await automationsOf(scope).insertOne(doc)
  await audit(scope, userId, 'automation.created', { _id, name: form.name })
  return { id: _id.toHexString() }
}

/** Edits always go to the draft; a live automation keeps running its active version (spec §10.6). */
export async function updateDraft(scope: TenantScope, id: string, input: SimpleAutomation): Promise<void> {
  const doc = await load(scope, id)
  const form = parseForm(input)
  const account = await accountFor(scope, form.accountId)
  await automationsOf(scope).updateOne(
    { _id: doc._id },
    {
      $set: {
        form,
        name: form.name,
        accountId: account._id,
        accountRef: { provider: account.provider, providerAccountId: account.providerAccountId },
        updatedAt: new Date(),
      },
    },
  )
}

const REQUIRED: { when: (f: SimpleAutomation) => boolean; needs: Capability[] }[] = [
  { when: (f) => f.publicReply.enabled, needs: ['public_comment_reply'] },
  { when: (f) => f.dm.enabled, needs: ['private_reply'] },
  { when: (f) => f.followGate.enabled, needs: ['follow_status', 'dm_in_window'] },
]

/** Validates the draft against the account, then makes it the new live version. */
export async function activateAutomation(scope: TenantScope, id: string, userId: string): Promise<{ version: number }> {
  const doc = await load(scope, id)
  const form = parseForm(doc.form)
  const account = await accountFor(scope, form.accountId)
  if (account.status !== 'active') {
    throw new ValidationError(`Reconnect @${account.username} before turning this on`, { reason: 'account_not_active' })
  }
  const can = new Set(capabilitiesFor(account.provider))
  const missing = REQUIRED.filter((r) => r.when(form)).flatMap((r) => r.needs.filter((c) => !can.has(c)))
  if (missing.length) throw new ValidationError(`@${account.username} can't do everything this automation needs`, { reason: 'capability_missing', missing })

  const graph = compileSimple(form)
  const check = validateGraph(graph)
  if (!check.ok) throw new ValidationError('This automation has a problem', { reason: 'invalid_graph', errors: check.errors })

  const latest = await versionsOf(scope).find({ automationId: doc._id }).sort({ n: -1 }).limit(1).toArray()
  const n = (latest[0]?.n ?? 0) + 1
  const now = new Date()
  await versionsOf(scope).insertOne({ automationId: doc._id, n, form, graph, source: 'manual', createdBy: userId, createdAt: now })
  const trigger: LiveTrigger = {
    accountId: account._id,
    postScope: form.posts.kind === 'all' ? 'all' : form.posts.postIds,
    keywords: form.keywords,
  }
  await automationsOf(scope).updateOne(
    { _id: doc._id },
    { $set: { status: 'active', activeVersion: n, publishedHash: fingerprint(form), trigger, updatedAt: now } },
  )
  await audit(scope, userId, 'automation.activated', doc, { version: n })
  return { version: n }
}

async function transition(scope: TenantScope, id: string, userId: string, from: AutomationStatus, to: AutomationStatus) {
  const doc = await load(scope, id)
  if (doc.status !== from) throw new ValidationError(`Only ${from} automations can be ${to === 'active' ? 'resumed' : to}`, { reason: 'invalid_status' })
  await automationsOf(scope).updateOne({ _id: doc._id, status: from }, { $set: { status: to, updatedAt: new Date() } })
  return doc
}

/** New comments stop starting runs; runs already waiting for a tap still finish (spec §10.6). */
export async function pauseAutomation(scope: TenantScope, id: string, userId: string): Promise<void> {
  await audit(scope, userId, 'automation.paused', await transition(scope, id, userId, 'active', 'paused'))
}

export async function resumeAutomation(scope: TenantScope, id: string, userId: string): Promise<void> {
  await audit(scope, userId, 'automation.resumed', await transition(scope, id, userId, 'paused', 'active'))
}

export async function duplicateAutomation(scope: TenantScope, id: string, userId: string): Promise<{ id: string }> {
  const doc = await load(scope, id)
  const name = `Copy of ${doc.name}`.slice(0, 80)
  return createAutomation(scope, userId, { ...doc.form, name })
}

/** "Delete" in the UI: hidden everywhere and never matched again. Kept for run history. */
export async function archiveAutomation(scope: TenantScope, id: string, userId: string): Promise<void> {
  const doc = await load(scope, id)
  const now = new Date()
  await automationsOf(scope).updateOne({ _id: doc._id }, { $set: { status: 'archived', updatedAt: now } })
  // Deleting stops everything: runs still waiting for a tap end here.
  await scope
    .collection<TenantDoc & { automationId: ObjectId; status: string }>('automation_runs')
    .updateMany({ automationId: doc._id, status: 'waiting' }, { $set: { status: 'cancelled', error: 'automation_deleted', updatedAt: now } })
  await audit(scope, userId, 'automation.archived', doc)
}

export async function listAutomations(scope: TenantScope): Promise<AutomationSummary[]> {
  const [docs, accounts] = await Promise.all([
    automationsOf(scope).find({ status: { $ne: 'archived' } }).sort({ createdAt: 1, _id: 1 }).toArray(),
    scope.collection<SocialAccountDoc>('social_accounts').find({}, { projection: { _id: 1, username: 1, provider: 1 } }).toArray(),
  ])
  const byId = new Map(accounts.map((a) => [a._id.toHexString(), a]))
  return docs.map((d) => {
    const account = byId.get(d.accountId.toHexString())
    return {
      id: d._id.toHexString(),
      name: d.name,
      status: d.status,
      accountId: d.accountId.toHexString(),
      account: account ? { username: account.username, practice: account.provider === 'mock' } : null,
      trigger: summarizeTrigger(d.form),
      hasUnpublishedChanges: hasUnpublishedChanges(d),
      stats: d.stats,
      updatedAt: d.updatedAt.toISOString(),
    }
  })
}

const postsIntersect = (a: 'all' | string[], b: 'all' | string[]) => a === 'all' || b === 'all' || a.some((p) => b.includes(p))

export async function getAutomation(
  scope: TenantScope,
  id: string,
): Promise<{ automation: AutomationDoc; hasUnpublishedChanges: boolean; overlaps: string[] }> {
  const automation = await load(scope, id)
  const live = await automationsOf(scope).find({ status: 'active', 'trigger.accountId': automation.accountId, _id: { $ne: automation._id } }).toArray()
  const posts = automation.form.posts.kind === 'all' ? 'all' : automation.form.posts.postIds
  const overlaps = live
    .filter((o) => o.trigger && postsIntersect(posts, o.trigger.postScope) && keywordsOverlap(automation.form.keywords, o.trigger.keywords))
    .map((o) => o.name)
  return { automation, hasUnpublishedChanges: hasUnpublishedChanges(automation), overlaps }
}
