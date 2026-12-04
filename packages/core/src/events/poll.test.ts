import type { Db } from 'mongodb'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo, ensureIndexes, ObjectId } from '../db/index.ts'
import { loadEnv } from '../env.ts'
import { createLogger } from '../log.ts'
import { createMockProvider } from '../providers/mock.ts'
import type { NormalizedEvent } from '../providers/events.ts'
import type { SocialProvider } from '../providers/types.ts'
import type { QueueJob } from '../queue/types.ts'
import { encryptSecret, parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import { ProviderError } from '../errors.ts'
import { QUICK_TAP_CHECKS, TAP_CHECK_JOB, pollComments, pollTaps, quickTapCheck } from './poll.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
})
const keyring = parseKeyring(env.TOKEN_ENCRYPTION_KEYS)
const logger = createLogger({ level: 'fatal' })
const NOW = new Date('2026-11-30T08:00:00Z')
let db: Db
let data: DataAccess
let jobs: QueueJob[]
const queue = { enqueue: async (job: QueueJob) => void jobs.push(job), enqueueBatch: async () => {} }

const comment = (id: string, accountProviderId: string): NormalizedEvent => ({
  provider: 'instagram',
  accountProviderId,
  kind: 'comment',
  actor: { providerUserId: 'u1', username: 'fan' },
  objectId: id,
  postId: 'm1',
  text: 'PRICE',
  occurredAt: new Date('2026-11-30T07:59:00Z'),
  isEcho: false,
})

async function seed(opts: { automation: boolean; connectedAt?: Date }) {
  const orgId = new ObjectId()
  const scope = data.forOrg(orgId)
  const providerAccountId = `IG-${orgId.toHexString()}`
  const accountId = await scope.collection('social_accounts').insertOne({
    provider: 'instagram', providerAccountId, username: 'shop', displayName: 'Shop', avatarUrl: null, status: 'active',
    scopes: [], token: encryptSecret('BISU', keyring), tokenExpiresAt: null, connectedAt: opts.connectedAt ?? new Date('2026-11-30T07:00:00Z'), connectedBy: 'u', updatedAt: NOW,
  } as never)
  if (opts.automation) {
    await scope.collection('automations').insertOne({ status: 'active', trigger: { accountId, postScope: 'all', keywords: {} } } as never)
  }
  return { orgId, accountId, providerAccountId }
}

beforeAll(async () => {
  db = await getTestDb()
  await ensureIndexes(db)
  data = await createDataAccess(async () => db)
})
beforeEach(() => {
  jobs = []
})
afterAll(closeMongo)

describe('comment check (polling fallback for missing webhooks)', () => {
  it('stores new comments once, queues them like webhooks, and remembers when it last looked', async () => {
    const a = await seed({ automation: true })
    const listRecentComments = vi.fn(async () => [comment(`c-${a.orgId.toHexString()}`, a.providerAccountId)])
    const provider = { ...createMockProvider({ ...env, APP_ORIGIN: env.APP_ORIGIN }), listRecentComments } as SocialProvider
    const deps = { data, env, keyring, logger, queue, providerFor: () => provider }

    await pollComments(deps, NOW)
    expect(await db.collection('webhook_events').countDocuments({ accountProviderId: a.providerAccountId })).toBe(1)
    expect(jobs.filter((j) => j.type === 'event.process')).toHaveLength(1)
    expect((await db.collection('social_accounts').findOne({ _id: a.accountId }))?.lastCommentPollAt).toEqual(NOW)
    // It looks back no further than the connection time.
    const firstCall = listRecentComments.mock.calls[0] as unknown as [unknown, { since: Date }]
    expect(firstCall[1].since).toEqual(new Date('2026-11-30T07:00:00Z'))

    // Comments arrive as notifications; the check is a safety net, so each account is read every 15 minutes.
    await pollComments(deps, new Date(NOW.getTime() + 60_000))
    expect(listRecentComments).toHaveBeenCalledTimes(1)
    await pollComments(deps, new Date(NOW.getTime() + 15 * 60_000))
    expect(await db.collection('webhook_events').countDocuments({ accountProviderId: a.providerAccountId })).toBe(1)
    expect(jobs.filter((j) => j.type === 'event.process')).toHaveLength(1)
    // Next time it starts a little before the last look, so nothing slips between checks.
    const secondCall = listRecentComments.mock.calls[1] as unknown as [unknown, { since: Date }]
    expect(secondCall[1].since.getTime()).toBe(NOW.getTime() - 120_000)
  })

  it('leaves accounts with no automation switched on alone', async () => {
    const quiet = await seed({ automation: false })
    const listRecentComments = vi.fn(async () => [])
    const provider = { ...createMockProvider(env), listRecentComments } as SocialProvider
    await pollComments({ data, env, keyring, logger, queue, providerFor: () => provider }, NOW)
    expect(listRecentComments).not.toHaveBeenCalledWith(expect.objectContaining({ providerAccountId: quiet.providerAccountId }), expect.anything())
  })
})

describe('tap check (Meta keeps taps in the conversation but may send no notification)', () => {
  async function waiting(opts: { waitingSince: Date; status?: string }) {
    const a = await seed({ automation: true })
    const scope = data.forOrg(a.orgId)
    const contactId = await scope.collection('contacts').insertOne({ accountId: a.accountId, providerUserId: `fan-${a.orgId.toHexString()}`, username: 'waqar' } as never)
    await scope.collection('automation_runs').insertOne({
      automationId: new ObjectId(), version: 1, accountId: a.accountId, contactId, status: opts.status ?? 'waiting', cursor: 'wait_tap',
      createdAt: opts.waitingSince, updatedAt: opts.waitingSince,
    } as never)
    return { ...a, contactId, providerUserId: `fan-${a.orgId.toHexString()}` }
  }
  const tap = (accountProviderId: string, id: string, at: Date): NormalizedEvent => ({
    provider: 'instagram', accountProviderId, kind: 'postback', actor: { providerUserId: 'IGSID-other-id', username: 'waqar' },
    objectId: id, text: "I'm following ✅", occurredAt: at, isEcho: false,
  })

  it('feeds a tap Meta never sent into the normal pipeline, as the person the run waits for', async () => {
    const w = await waiting({ waitingSince: new Date(NOW.getTime() - 120_000) })
    const listMessagesFrom = vi.fn(async () => ({ events: [tap(w.providerAccountId, `mid-${w.orgId.toHexString()}`, new Date(NOW.getTime() - 60_000))], threadId: 'T-1' }))
    const provider = { ...createMockProvider(env), listMessagesFrom } as SocialProvider
    await pollTaps({ data, env, keyring, logger, queue, providerFor: () => provider }, NOW)

    const stored = await db.collection('webhook_events').findOne({ dedupeKey: `postback:mid-${w.orgId.toHexString()}` })
    // Same key a webhook for this tap would get, so a late notification is a harmless duplicate.
    expect(stored?.event.actor).toEqual({ providerUserId: w.providerUserId, username: 'waqar' })
    expect(jobs.filter((j) => j.type === 'event.process')).toHaveLength(1)
    const [, opts] = listMessagesFrom.mock.calls[0] as unknown as [unknown, { userId: string; username?: string; since: Date }]
    expect(opts).toMatchObject({ userId: w.providerUserId, username: 'waqar' })
    // Starts a little before the run began waiting (the button goes out just before that).
    expect(opts.since.getTime()).toBeLessThanOrEqual(NOW.getTime() - 120_000)
  })

  it("remembers the person's thread and reads only that one next time", async () => {
    const w = await waiting({ waitingSince: new Date(NOW.getTime() - 120_000) })
    const listMessagesFrom = vi.fn(async () => ({ events: [], threadId: `T-${w.orgId.toHexString()}` }))
    const provider = { ...createMockProvider(env), listMessagesFrom } as SocialProvider
    const deps = { data, env, keyring, logger, queue, providerFor: () => provider }
    await pollTaps(deps, NOW)
    await pollTaps(deps, new Date(NOW.getTime() + 60_000))
    const calls = listMessagesFrom.mock.calls.map((c) => (c as unknown as [unknown, { userId: string; threadId?: string }])[1]).filter((o) => o.userId === w.providerUserId)
    expect(calls[0]?.threadId).toBeUndefined()
    expect(calls[1]?.threadId).toBe(`T-${w.orgId.toHexString()}`)
  })

  it('handles each tap once however many checks see it', async () => {
    const w = await waiting({ waitingSince: new Date(NOW.getTime() - 120_000) })
    const provider = { ...createMockProvider(env), listMessagesFrom: async () => ({ events: [tap(w.providerAccountId, `once-${w.orgId.toHexString()}`, NOW)], threadId: 'T-1' }) } as SocialProvider
    const deps = { data, env, keyring, logger, queue, providerFor: () => provider }
    await pollTaps(deps, NOW)
    await pollTaps(deps, NOW)
    expect(await db.collection('webhook_events').countDocuments({ dedupeKey: `postback:once-${w.orgId.toHexString()}` })).toBe(1)
    expect(jobs.filter((j) => j.type === 'event.process')).toHaveLength(1)
  })

  it("skips runs that aren't waiting, or waited longer than a reply still counts as a tap (24 h)", async () => {
    const stale = await waiting({ waitingSince: new Date(NOW.getTime() - 25 * 3_600_000) })
    const done = await waiting({ waitingSince: new Date(NOW.getTime() - 60_000), status: 'completed' })
    const listMessagesFrom = vi.fn(async () => ({ events: [], threadId: null }))
    const provider = { ...createMockProvider(env), listMessagesFrom } as SocialProvider
    await pollTaps({ data, env, keyring, logger, queue, providerFor: () => provider }, NOW)
    const askedFor = listMessagesFrom.mock.calls.map((c) => (c as unknown as [unknown, { userId: string }])[1].userId)
    expect(askedFor).not.toContain(stale.providerUserId)
    expect(askedFor).not.toContain(done.providerUserId)
  })

  it('ignores messages from before the run started waiting', async () => {
    const w = await waiting({ waitingSince: new Date(NOW.getTime() - 60_000) })
    const old = tap(w.providerAccountId, `old-${w.orgId.toHexString()}`, new Date(NOW.getTime() - 3_600_000))
    const provider = { ...createMockProvider(env), listMessagesFrom: async () => ({ events: [old], threadId: 'T-1' }) } as SocialProvider
    await pollTaps({ data, env, keyring, logger, queue, providerFor: () => provider }, NOW)
    expect(await db.collection('webhook_events').countDocuments({ dedupeKey: `postback:old-${w.orgId.toHexString()}` })).toBe(0)
  })
})

describe('quick tap check (every few seconds just after the button)', () => {
  const delayed: { job: QueueJob; delaySec?: number }[] = []
  const timedQueue = {
    enqueue: async (job: QueueJob, opts?: { delaySec?: number }) => {
      delayed.push({ job, ...(opts?.delaySec !== undefined ? { delaySec: opts.delaySec } : {}) })
      jobs.push(job)
    },
    enqueueBatch: async () => {},
  }
  beforeEach(() => {
    delayed.length = 0
  })

  async function waitingRun(opts: { status?: string } = {}) {
    const a = await seed({ automation: true })
    const scope = data.forOrg(a.orgId)
    const providerUserId = `quick-${a.orgId.toHexString()}`
    const contactId = await scope.collection('contacts').insertOne({ accountId: a.accountId, providerUserId, username: 'waqar' } as never)
    const waitingSince = new Date(NOW.getTime() - 5_000)
    const runId = await scope.collection('automation_runs').insertOne({
      automationId: new ObjectId(), version: 1, accountId: a.accountId, contactId, status: opts.status ?? 'waiting', cursor: 'wait_tap',
      createdAt: waitingSince, updatedAt: waitingSince,
    } as never)
    const payload = { orgId: a.orgId.toHexString(), runId: runId.toHexString(), waitingSince: waitingSince.toISOString(), check: 0 }
    return { ...a, providerUserId, payload }
  }

  it('reads the conversation and checks again shortly while the run still waits on that button', async () => {
    const w = await waitingRun()
    const listMessagesFrom = vi.fn(async () => ({ events: [], threadId: null }))
    const provider = { ...createMockProvider(env), listMessagesFrom } as SocialProvider
    await quickTapCheck({ data, env, keyring, logger, queue: timedQueue, providerFor: () => provider }, w.payload)
    expect(listMessagesFrom).toHaveBeenCalledOnce()
    expect(delayed).toEqual([{ job: { type: TAP_CHECK_JOB, payload: { ...w.payload, check: 1 } }, delaySec: QUICK_TAP_CHECKS[1] }])
  })

  it('stops once the run was tapped, or waits on a newer button (that one has its own checks)', async () => {
    const tapped = await waitingRun({ status: 'running' })
    const listMessagesFrom = vi.fn(async () => ({ events: [], threadId: null }))
    const provider = { ...createMockProvider(env), listMessagesFrom } as SocialProvider
    const deps = { data, env, keyring, logger, queue: timedQueue, providerFor: () => provider }
    await quickTapCheck(deps, tapped.payload)
    const newer = await waitingRun()
    await quickTapCheck(deps, { ...newer.payload, waitingSince: new Date(NOW.getTime() - 60_000).toISOString() })
    expect(listMessagesFrom).not.toHaveBeenCalled()
    expect(delayed).toEqual([])
  })

  it('hands over to the minute check after about two minutes', async () => {
    const w = await waitingRun()
    const provider = { ...createMockProvider(env), listMessagesFrom: async () => ({ events: [], threadId: null }) } as SocialProvider
    await quickTapCheck({ data, env, keyring, logger, queue: timedQueue, providerFor: () => provider }, { ...w.payload, check: QUICK_TAP_CHECKS.length - 1 })
    expect(delayed).toEqual([])
    const total = QUICK_TAP_CHECKS.reduce((a, b) => a + b, 0)
    expect(total).toBeGreaterThanOrEqual(100)
    expect(total).toBeLessThanOrEqual(150)
  })

  it('feeds a tap it finds into the pipeline like the minute check does', async () => {
    const w = await waitingRun()
    const found: NormalizedEvent = {
      provider: 'instagram', accountProviderId: w.providerAccountId, kind: 'postback', actor: { providerUserId: 'other', username: 'waqar' },
      objectId: `quick-mid-${w.orgId.toHexString()}`, text: "I'm following ✅", occurredAt: NOW, isEcho: false,
    }
    const provider = { ...createMockProvider(env), listMessagesFrom: async () => ({ events: [found], threadId: 'T-1' }) } as SocialProvider
    await quickTapCheck({ data, env, keyring, logger, queue: timedQueue, providerFor: () => provider }, w.payload)
    const stored = await db.collection('webhook_events').findOne({ dedupeKey: `postback:quick-mid-${w.orgId.toHexString()}` })
    expect(stored?.event.actor.providerUserId).toBe(w.providerUserId)
  })
})

// Meta caps how much the whole app may ask per hour (shared with VOYCELL's other features). On
// 2026-12-04 the checks used it up ("(#4) Application request limit reached") and sends were refused.
describe('Meta request limit (checks must never use up the app allowance)', () => {
  beforeEach(async () => {
    await db.collection('provider_backoff').deleteMany({})
  })

  it('stops every background check for 20 minutes once Meta says the app is at its limit', async () => {
    const w = await (async () => {
      const a = await seed({ automation: true })
      const scope = data.forOrg(a.orgId)
      const contactId = await scope.collection('contacts').insertOne({ accountId: a.accountId, providerUserId: `lim-${a.orgId.toHexString()}`, username: 'w' } as never)
      await scope.collection('automation_runs').insertOne({ automationId: new ObjectId(), version: 1, accountId: a.accountId, contactId, status: 'waiting', cursor: 'wait_tap', createdAt: NOW, updatedAt: new Date(NOW.getTime() - 30_000) } as never)
      return a
    })()
    const listMessagesFrom = vi.fn(async () => {
      throw new ProviderError('(#4) Application request limit reached', 'rate_limited', true)
    })
    const listRecentComments = vi.fn(async () => [])
    const provider = { ...createMockProvider(env), listMessagesFrom, listRecentComments } as SocialProvider
    const deps = { data, env, keyring, logger, queue, providerFor: () => provider }
    await pollTaps(deps, NOW)
    const triedOnce = listMessagesFrom.mock.calls.length
    expect(triedOnce).toBeGreaterThan(0)

    const later = new Date(NOW.getTime() + 19 * 60_000)
    await pollTaps(deps, later)
    await pollComments(deps, later)
    expect(listMessagesFrom).toHaveBeenCalledTimes(triedOnce)
    expect(listRecentComments).not.toHaveBeenCalled()
    // Quick checks stop too.
    await quickTapCheck(deps, { orgId: w.orgId.toHexString(), runId: new ObjectId().toHexString(), waitingSince: NOW.toISOString(), check: 0 })
    expect(listMessagesFrom).toHaveBeenCalledTimes(triedOnce)

    await pollTaps(deps, new Date(NOW.getTime() + 21 * 60_000))
    expect(listMessagesFrom.mock.calls.length).toBeGreaterThan(triedOnce)
  })

  it('reads a waiting person less and less often the longer they wait', async () => {
    const a = await seed({ automation: true })
    const scope = data.forOrg(a.orgId)
    const providerUserId = `decay-${a.orgId.toHexString()}`
    const contactId = await scope.collection('contacts').insertOne({ accountId: a.accountId, providerUserId, username: 'w' } as never)
    await scope.collection('automation_runs').insertOne({ automationId: new ObjectId(), version: 1, accountId: a.accountId, contactId, status: 'waiting', cursor: 'wait_tap', createdAt: NOW, updatedAt: new Date(NOW.getTime() - 30 * 60_000) } as never)
    const listMessagesFrom = vi.fn(async () => ({ events: [], threadId: null }))
    const provider = { ...createMockProvider(env), listMessagesFrom } as SocialProvider
    const deps = { data, env, keyring, logger, queue, providerFor: () => provider }
    const readsFor = () => listMessagesFrom.mock.calls.filter((c) => (c as unknown as [unknown, { userId: string }])[1].userId === providerUserId).length

    // Waiting 30 minutes: read every 10 minutes.
    await pollTaps(deps, NOW)
    await pollTaps(deps, new Date(NOW.getTime() + 5 * 60_000))
    expect(readsFor()).toBe(1)
    await pollTaps(deps, new Date(NOW.getTime() + 10 * 60_000))
    expect(readsFor()).toBe(2)
  })

  it('makes about ten quick reads after a button, not dozens', () => {
    expect(QUICK_TAP_CHECKS.length).toBeLessThanOrEqual(10)
  })
})
