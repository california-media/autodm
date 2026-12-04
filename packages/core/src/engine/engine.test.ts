import { sampleForm } from '@autodm/shared/testing'
import type { SimpleAutomation } from '@autodm/shared'
import type { Db } from 'mongodb'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { activateAutomation, archiveAutomation, createAutomation, pauseAutomation } from '../automations/service.ts'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo, ensureIndexes, ObjectId } from '../db/index.ts'
import type { TenantScope } from '../db/index.ts'
import { loadEnv } from '../env.ts'
import { ingestWebhook } from '../events/ingest.ts'
import { processEvent } from '../events/process.ts'
import { createLogger } from '../log.ts'
import type { PracticeOutboxDoc } from '../practice/outbox.ts'
import { buildPracticeCommentWebhook, buildPracticeMessageWebhook } from '../practice/simulate.ts'
import { createInstagram } from '../providers/instagram/dispatch.ts'
import { createMockProvider } from '../providers/mock.ts'
import type { QueueJob } from '../queue/types.ts'
import type { SocialProvider } from '../providers/types.ts'
import { ProviderError } from '../errors.ts'
import { encryptSecret, parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import type { SocialAccountDoc } from '../accounts/service.ts'
import { checkMessagesAccess, executeRun, expireWaitingRuns, handleProcessedEvent, retryRun, runStepJob } from './index.ts'
import type { EngineDeps, RunDoc } from './index.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENABLE_MOCK_PROVIDER: 'true',
})
const billingEnv = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENABLE_MOCK_PROVIDER: 'true',
  BILLING_ENABLED: 'true',
})
let currentEnv = env
const keyring = parseKeyring(env.TOKEN_ENCRYPTION_KEYS)
const logger = createLogger({ level: 'fatal' })
const DAY = 86_400_000

let db: Db
let data: DataAccess
let scope: TenantScope
let orgId: ObjectId
let account: { _id: ObjectId; providerAccountId: string }
let queued: (QueueJob & { delaySec?: number })[]
let limits: Partial<Record<'public_reply' | 'private_reply' | 'dm', number>>
let providerOverride: SocialProvider | undefined

const queue = {
  enqueue: async (job: QueueJob, opts?: { delaySec?: number }) => {
    queued.push({ ...job, ...(opts?.delaySec ? { delaySec: opts.delaySec } : {}) })
  },
  enqueueBatch: async (jobs: QueueJob[]) => {
    queued.push(...jobs)
  },
}
const deps = (): EngineDeps => ({ data, env: currentEnv, keyring, logger, queue, limitsFor: () => limits, ...(providerOverride ? { providerFor: () => providerOverride as SocialProvider } : {}) })

/** Runs queued jobs (events and run steps) until only delayed ones remain. */
async function drain() {
  for (let guard = 0; guard < 200; guard++) {
    const i = queued.findIndex((j) => !j.delaySec)
    if (i < 0) return
    const [job] = queued.splice(i, 1)
    if (job?.type === 'event.process') {
      const result = await processEvent({ data, logger }, (job.payload as { eventId: string }).eventId)
      await handleProcessedEvent(deps(), result)
    } else if (job?.type === 'run.step') {
      const p = job.payload as { orgId: string; runId: string }
      await executeRun(deps(), new ObjectId(p.orgId), new ObjectId(p.runId))
    }
  }
  throw new Error('drain did not settle')
}

async function comment(username: string, text: string, opts: { postId?: string; at?: Date } = {}) {
  const hook = buildPracticeCommentWebhook(env, account, { username, text, postId: opts.postId ?? 'mock_post_1' }, opts.at)
  await ingestWebhook({ data, queue, logger }, createMockProvider(env), hook)
  await drain()
}

async function tap(username: string, payload?: string, opts: { at?: Date; text?: string } = {}) {
  const hook = buildPracticeMessageWebhook(env, account, { username, text: opts.text ?? 'Send it', ...(payload ? { payload } : {}) }, opts.at)
  await ingestWebhook({ data, queue, logger }, createMockProvider(env), hook)
  await drain()
}

async function automation(form: Partial<SimpleAutomation> = {}) {
  const { id } = await createAutomation(scope, 'u1', sampleForm({ accountId: account._id.toHexString(), ...form }))
  await activateAutomation(scope, id, 'u1')
  return id
}

const outbox = () => scope.collection<PracticeOutboxDoc>('practice_outbox').find({}).sort({ _id: 1 }).toArray()
const runs = () => scope.collection<RunDoc>('automation_runs').find({}).sort({ _id: 1 }).toArray()
const gate = (over: Partial<SimpleAutomation['followGate']> = {}) => ({ followGate: { ...sampleForm().followGate, enabled: true, ...over } })
const lastPayload = async () => (await outbox()).at(-1)?.buttons?.find((b) => b.type === 'postback')?.payload

beforeAll(async () => {
  db = await getTestDb()
  await ensureIndexes(db)
  data = await createDataAccess(async () => db)
})
beforeEach(async () => {
  queued = []
  limits = {}
  providerOverride = undefined
  currentEnv = env
  orgId = new ObjectId()
  scope = data.forOrg(orgId)
  await data.system('organization').insertOne({ _id: orgId, name: 'Maya', slug: `maya-${orgId.toHexString()}`, trialEndsAt: new Date(Date.now() + 14 * DAY), createdAt: new Date() })
  const providerAccountId = `mock:maya.bakes.${orgId.toHexString()}`
  const _id = await scope.collection('social_accounts').insertOne({
    provider: 'mock', providerAccountId, username: 'maya.bakes', displayName: 'Maya', avatarUrl: null, status: 'active',
    scopes: [], token: encryptSecret('t', keyring), tokenExpiresAt: null, connectedAt: new Date(), connectedBy: 'u', updatedAt: new Date(),
  } as never)
  account = { _id, providerAccountId }
})
afterAll(closeMongo)

describe('automation engine', () => {
  it('replies publicly and privately to a matching comment', async () => {
    await automation()
    await comment('happy.customer', 'PRICE please')
    const sent = await outbox()
    expect(sent.map((s) => s.kind)).toEqual(['public_reply', 'private_reply'])
    expect(sent[0]?.text).toBe('Sent you a DM 💌')
    expect(sent[1]?.text).toBe('Here is our price list\n\nPrice list: https://example.com/prices')
    const [run] = await runs()
    expect(run).toMatchObject({ status: 'completed', version: 1 })
    expect(run?.log.map((l) => [l.kind, l.status])).toEqual([['public_reply', 'sent'], ['private_reply', 'sent'], ['end', 'done']])
  })

  it('ignores comments that do not match, and the account’s own comments', async () => {
    await automation()
    await comment('happy.customer', 'love this')
    await comment('maya.bakes', 'PRICE is in your DMs')
    expect(await runs()).toEqual([])
    expect(await outbox()).toEqual([])
  })

  it('answers once even if the comment arrives twice or two automations match (review focus 1)', async () => {
    await automation({ name: 'First' })
    await automation({ name: 'Second' })
    const hook = buildPracticeCommentWebhook(env, account, { username: 'twice', text: 'price?', postId: 'mock_post_1' })
    await ingestWebhook({ data, queue, logger }, createMockProvider(env), hook)
    const eventJob = queued[0]
    if (eventJob) queued.push({ ...eventJob }) // the same event processed twice
    await drain()
    expect(await runs()).toHaveLength(1)
    expect((await outbox()).map((s) => s.kind)).toEqual(['public_reply', 'private_reply'])
  })

  it('runs at most once per person per post', async () => {
    await automation()
    await comment('eager', 'PRICE')
    await comment('eager', 'PRICE??')
    await comment('eager', 'PRICE', { postId: 'mock_post_2' })
    expect(await runs()).toHaveLength(2)
  })

  it('skips the private reply for a comment older than 7 days (review focus 2)', async () => {
    await automation()
    await comment('late', 'PRICE', { at: new Date(Date.now() - 8 * DAY) })
    expect((await outbox()).map((s) => s.kind)).toEqual(['public_reply'])
    const [run] = await runs()
    expect(run?.log.find((l) => l.kind === 'private_reply')).toMatchObject({ status: 'skipped_policy', reason: 'comment_too_old' })
    expect(run?.status).toBe('completed')
  })

  it('does not message outside the 24-hour window (review focus 2)', async () => {
    await automation(gate())
    await comment('jane_follower', 'PRICE')
    await tap('jane_follower', await lastPayload(), { at: new Date(Date.now() - 2 * DAY) })
    const [run] = await runs()
    expect(run?.log.find((l) => l.kind === 'send_message')).toMatchObject({ status: 'skipped_policy', reason: 'outside_messaging_window' })
    expect((await outbox()).map((s) => s.kind)).toEqual(['public_reply', 'private_reply'])
  })

  describe('follower check', () => {
    it('sends the content after a follower taps the button', async () => {
      await automation(gate())
      await comment('jane_follower', 'PRICE')
      const prompt = (await outbox()).at(-1)
      // Two real buttons: one opens the account's profile, the other is the tap AutoDM waits for.
      expect(prompt).toMatchObject({
        text: 'Tap below to get the link',
        buttons: [
          { type: 'url', title: 'Visit profile', url: 'https://www.instagram.com/maya.bakes/' },
          { type: 'postback', title: "I'm following ✅" },
        ],
      })
      await tap('jane_follower', await lastPayload())
      const last = (await outbox()).at(-1)
      expect(last).toMatchObject({ kind: 'dm', to: 'practice_jane_follower', text: 'Here is our price list\n\nPrice list: https://example.com/prices' })
      expect((await runs())[0]?.status).toBe('completed')
    })

    it('checks the conversation for the tap 3 seconds after the button, where the platform keeps taps there (live tap check)', async () => {
      providerOverride = { ...createMockProvider(env), listMessagesFrom: async () => ({ events: [], threadId: null }) } as SocialProvider
      await automation(gate())
      await comment('jane_quick', 'PRICE')
      const run = (await runs())[0]
      expect(run?.status).toBe('waiting')
      expect(queued.filter((j) => j.type === 'taps.check')).toEqual([
        {
          type: 'taps.check',
          payload: { orgId: orgId.toHexString(), runId: run?._id.toHexString(), waitingSince: run?.updatedAt.toISOString(), check: 0 },
          delaySec: 3,
        },
      ])
    })

    it('schedules no conversation check where the platform keeps none', async () => {
      await automation(gate())
      await comment('jane_practice', 'PRICE')
      expect((await runs())[0]?.status).toBe('waiting')
      expect(queued.filter((j) => j.type === 'taps.check')).toEqual([])
    })

    it('asks non-followers to follow, then sends once they do', async () => {
      await automation(gate())
      await comment('jane_nonfollower', 'PRICE')
      await tap('jane_nonfollower', await lastPayload())
      expect((await outbox()).at(-1)?.text).toBe('Follow us first, then tap again')
      expect((await runs())[0]?.status).toBe('waiting')
      await scope.collection('contacts').updateOne({ providerUserId: 'practice_jane_nonfollower' }, { $set: { practiceFollowing: true } })
      await tap('jane_nonfollower', await lastPayload())
      expect((await outbox()).at(-1)?.text).toContain('Here is our price list')
      expect((await runs())[0]?.status).toBe('completed')
    })

    it('uses the fallback when Instagram cannot tell, and says so (review focus 3)', async () => {
      await automation(gate())
      await comment('plain.person', 'PRICE')
      await tap('plain.person', undefined, { text: 'yes please' }) // a typed reply counts as a tap
      const [run] = await runs()
      expect(run?.log.find((l) => l.kind === 'follow_check')).toMatchObject({ result: 'unknown', reason: 'follow_status_unavailable' })
      expect((await outbox()).at(-1)?.text).toContain('Here is our price list')
    })

    it('can be set not to send when Instagram cannot tell', async () => {
      await automation(gate({ unknownBehaviour: 'skip' }))
      await comment('plain.person', 'PRICE')
      await tap('plain.person', await lastPayload())
      expect((await outbox()).map((s) => s.kind)).toEqual(['public_reply', 'private_reply'])
      expect((await runs())[0]?.status).toBe('completed')
    })

    it('finishes waiting runs after a pause but starts no new ones (review focus 4)', async () => {
      const id = await automation(gate())
      await comment('jane_follower', 'PRICE')
      await pauseAutomation(scope, id, 'u1')
      await tap('jane_follower', await lastPayload())
      expect((await runs())[0]?.status).toBe('completed')
      await comment('new.person', 'PRICE')
      expect(await runs()).toHaveLength(1)
    })

    it('ignores a tap on someone else’s button', async () => {
      await automation(gate())
      await comment('jane_follower', 'PRICE')
      const payload = await lastPayload()
      await tap('intruder_follower', payload)
      expect((await runs())[0]?.status).toBe('waiting')
    })
  })

  it('waits for the next hour instead of dropping sends over the rate limit', async () => {
    limits = { public_reply: 0 }
    await automation()
    await comment('busy', 'PRICE')
    expect(await outbox()).toEqual([])
    const delayed = queued.find((j) => j.type === 'run.step')
    expect(delayed?.delaySec).toBeGreaterThan(0)
    expect(delayed?.delaySec).toBeLessThanOrEqual(900)
    expect((await runs())[0]?.status).toBe('running')

    limits = {}
    if (delayed) delete delayed.delaySec
    await drain()
    expect((await outbox()).map((s) => s.kind)).toEqual(['public_reply', 'private_reply'])
  })

  it('asks the queue to retry while another worker holds the run, instead of dropping the step', async () => {
    limits = { public_reply: 0 }
    await automation()
    await comment('held', 'PRICE')
    const [run] = await runs()
    await scope.collection<RunDoc>('automation_runs').updateOne({ _id: run?._id }, { $set: { lockedUntil: new Date(Date.now() + 30_000), lockToken: 'other' } })
    await expect(executeRun(deps(), orgId, run?._id ?? new ObjectId())).rejects.toThrow(/busy/)
  })

  describe('final review fixes', () => {
    it('ends the run when the button message could not be sent, so later messages get nothing (final review I1)', async () => {
      await automation(gate())
      await comment('late_nonfollower', 'PRICE', { at: new Date(Date.now() - 8 * DAY) })
      const [run] = await runs()
      expect(run?.status).toBe('completed')
      expect(run?.log.map((l) => l.kind)).not.toContain('wait_for_tap')
      const before = (await outbox()).length
      await tap('late_nonfollower', undefined, { text: 'hey, unrelated question' })
      expect(await outbox()).toHaveLength(before)
    })

    it('only lets a typed reply resume a run within 24 hours of the button (final review I2)', async () => {
      await automation(gate())
      await comment('slow.person', 'PRICE')
      await scope.collection<RunDoc>('automation_runs').updateMany({}, { $set: { updatedAt: new Date(Date.now() - 25 * 3_600_000) } })
      await tap('slow.person', undefined, { text: 'hi again' })
      expect((await runs())[0]?.status).toBe('waiting')
      expect((await outbox()).map((o) => o.kind)).toEqual(['public_reply', 'private_reply'])
      // The button itself still works.
      await tap('slow.person', await lastPayload())
      expect((await runs())[0]?.status).toBe('completed')
    })

    it('stops waiting runs when the automation is deleted (final review I2)', async () => {
      const id = await automation(gate())
      await comment('jane_follower', 'PRICE')
      const payload = await lastPayload()
      await archiveAutomation(scope, id, 'u1')
      expect((await runs())[0]).toMatchObject({ status: 'cancelled', error: 'automation_deleted' })
      await tap('jane_follower', payload)
      expect((await outbox()).map((o) => o.kind)).toEqual(['public_reply', 'private_reply'])
    })

    it('expires runs that waited more than 7 days (final review I2)', async () => {
      await automation(gate())
      await comment('gone.quiet', 'PRICE')
      await scope.collection<RunDoc>('automation_runs').updateMany({}, { $set: { updatedAt: new Date(Date.now() - 8 * DAY) } })
      expect((await expireWaitingRuns(data, new Date())).expired).toBeGreaterThanOrEqual(1)
      expect((await runs())[0]).toMatchObject({ status: 'skipped', error: 'expired' })
    })

    it('still sends after many taps once the person follows (final review I3)', async () => {
      await automation(gate())
      await comment('jane_nonfollower', 'PRICE')
      for (let i = 0; i < 7; i++) await tap('jane_nonfollower', await lastPayload())
      expect((await runs())[0]?.status).toBe('waiting')
      await scope.collection('contacts').updateOne({ providerUserId: 'practice_jane_nonfollower' }, { $set: { practiceFollowing: true } })
      await tap('jane_nonfollower', await lastPayload())
      expect((await runs())[0]?.status).toBe('completed')
      expect((await outbox()).at(-1)?.text).toContain('Here is our price list')
    })

    it('marks the run failed when the queue gives up, instead of leaving it running (final review I4)', async () => {
      await automation()
      providerOverride = { ...createMockProvider(env), sendPublicCommentReply: async () => Promise.reject(new ProviderError('down', 'graph_2', true)) }
      const hook = buildPracticeCommentWebhook(env, account, { username: 'unlucky', text: 'PRICE', postId: 'mock_post_1' })
      await ingestWebhook({ data, queue, logger }, createMockProvider(env), hook)
      const eventJob = queued.shift()
      const result = await processEvent({ data, logger }, (eventJob?.payload as { eventId: string }).eventId)
      await handleProcessedEvent(deps(), result)
      const [run] = await runs()
      const runId = run?._id ?? new ObjectId()
      await expect(runStepJob(deps(), orgId, runId, { finalAttempt: false })).rejects.toBeInstanceOf(ProviderError)
      expect((await runs())[0]?.status).toBe('running')
      await expect(runStepJob(deps(), orgId, runId, { finalAttempt: true })).rejects.toBeInstanceOf(ProviderError)
      expect((await runs())[0]).toMatchObject({ status: 'failed', error: 'gave_up' })
    })

    it("says Meta's request limit stopped the run when that's why the queue gave up (live 2026-12-04)", async () => {
      await automation()
      providerOverride = {
        ...createMockProvider(env),
        sendPublicCommentReply: async () => Promise.reject(new ProviderError('(#4) Application request limit reached', 'rate_limited', true)),
      }
      const hook = buildPracticeCommentWebhook(env, account, { username: 'limited', text: 'PRICE', postId: 'mock_post_1' })
      await ingestWebhook({ data, queue, logger }, createMockProvider(env), hook)
      const eventJob = queued.shift()
      const result = await processEvent({ data, logger }, (eventJob?.payload as { eventId: string }).eventId)
      await handleProcessedEvent(deps(), result)
      const runId = (await runs())[0]?._id ?? new ObjectId()
      await expect(runStepJob(deps(), orgId, runId, { finalAttempt: true })).rejects.toBeInstanceOf(ProviderError)
      expect((await runs())[0]).toMatchObject({ status: 'failed', error: 'meta_limit' })
    })

    it('lets the same person try again after a run that sent nothing (final review M4)', async () => {
      currentEnv = billingEnv
      await automation()
      await data.system('organization').updateOne({ _id: orgId }, { $set: { trialEndsAt: new Date(Date.now() - DAY) } })
      await comment('tester', 'PRICE')
      expect((await runs())[0]?.status).toBe('skipped')
      await data.system('organization').updateOne({ _id: orgId }, { $set: { trialEndsAt: new Date(Date.now() + DAY) } })
      await comment('tester', 'PRICE again')
      expect((await runs()).map((r) => r.status)).toEqual(['skipped', 'completed'])
    })
  })

  it('keeps replying after the trial date while billing is off (go-live)', async () => {
    await automation()
    await data.system('organization').updateOne({ _id: orgId }, { $set: { trialEndsAt: new Date(Date.now() - DAY) } })
    await comment('after.trial', 'PRICE')
    expect((await outbox()).map((o) => o.kind)).toEqual(['public_reply', 'private_reply'])
    currentEnv = billingEnv
    await comment('after.trial2', 'PRICE')
    expect((await runs()).at(-1)?.log[0]).toMatchObject({ status: 'skipped_policy', reason: 'workspace_inactive' })
  })

  describe('Instagram refusals (go-live)', () => {
    const refusing = (method: 'sendPublicCommentReply' | 'sendPrivateReply' | 'sendDirectMessage', code: string) => {
      providerOverride = { ...createMockProvider(env), [method]: async () => Promise.reject(new ProviderError('refused', code, false)) }
    }

    it('explains that Meta has not approved messaging yet, and stops without retrying (review focus 2)', async () => {
      await automation({ publicReply: { enabled: false, variants: [''] } })
      refusing('sendPrivateReply', 'not_approved')
      await comment('not.a.tester', 'PRICE')
      const [run] = await runs()
      expect(run).toMatchObject({ status: 'failed', error: 'not_approved' })
      expect(run?.log.find((l) => l.kind === 'private_reply')).toMatchObject({ status: 'failed', reason: 'not_approved' })
      expect(queued.filter((j) => j.type === 'run.step')).toHaveLength(0)
    })

    it('treats "already replied privately" as done, not as a failure (review focus 3)', async () => {
      await automation()
      refusing('sendPrivateReply', 'already_replied')
      await comment('second.try', 'PRICE')
      const [run] = await runs()
      expect(run?.status).toBe('completed')
      expect(run?.log.find((l) => l.kind === 'private_reply')).toMatchObject({ status: 'skipped_policy', reason: 'already_replied_privately' })
    })

    it('only treats "already replied" as done for private replies (go-live final review M2)', async () => {
      await automation({ dm: { ...sampleForm().dm, enabled: false } })
      refusing('sendPublicCommentReply', 'already_replied')
      await comment('pub.only', 'PRICE')
      expect((await runs())[0]).toMatchObject({ status: 'failed', error: 'already_replied' })
    })

    it('explains a refused private reply outside its window as a comment that is too old (go-live final review M2)', async () => {
      await automation()
      refusing('sendPrivateReply', 'outside_window')
      await comment('old.window', 'PRICE')
      expect((await runs())[0]?.log.find((l) => l.kind === 'private_reply')).toMatchObject({ status: 'skipped_policy', reason: 'comment_too_old' })
    })

    it('skips people Instagram says cannot receive messages', async () => {
      await automation(gate())
      await comment('jane_follower', 'PRICE')
      refusing('sendDirectMessage', 'user_unavailable')
      await tap('jane_follower', await lastPayload())
      const [run] = await runs()
      expect(run?.log.find((l) => l.kind === 'send_message')).toMatchObject({ status: 'skipped_policy', reason: 'user_unavailable' })
    })

    it('marks the account as needing reconnection when Instagram rejects its access', async () => {
      await automation()
      refusing('sendPublicCommentReply', 'token_invalid')
      await comment('anyone', 'PRICE')
      expect(await scope.collection('social_accounts').findOne({ _id: account._id })).toMatchObject({ status: 'expired', lastError: 'token_invalid' })
    })

    it("keeps the account connected when its Instagram login isn't set up any more (a settings problem: the send is retried)", async () => {
      await automation()
      await scope.collection('social_accounts').updateOne({ _id: account._id }, { $set: { token: encryptSecret('IGAA-long', keyring) } })
      const unifiedOnly = loadEnv({
        APP_ORIGIN: 'https://app.example.test',
        API_ORIGIN: 'https://api.example.test',
        MONGODB_URI: 'mongodb://x',
        BETTER_AUTH_SECRET: 's'.repeat(32),
        TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
        META_APP_ID: 'app-1',
        META_APP_SECRET: 'meta-secret',
        META_LOGIN_CONFIG_ID: 'cfg-1',
        META_WEBHOOK_VERIFY_TOKEN: 'verify',
      })
      providerOverride = createInstagram(unifiedOnly, (async () => new Response('{}', { status: 500 })) as typeof fetch)
      await comment('anyone', 'PRICE').catch(() => undefined)
      expect(await scope.collection('social_accounts').findOne({ _id: account._id })).toMatchObject({ status: 'active' })
      expect((await scope.collection<SocialAccountDoc>('social_accounts').findOne({ _id: account._id }))?.lastError).toBeUndefined()
    })

    describe('messages switched off in Instagram (live test 2026-11-30)', () => {
      const accountDoc = () => scope.collection<SocialAccountDoc>('social_accounts').findOne({ _id: account._id })
      const stats = async (id: string) =>
        (await scope.collection<{ stats: Record<string, number> } & { _id: ObjectId; orgId: ObjectId }>('automations').findOne({ _id: new ObjectId(id) }))?.stats

      it('warns on the account instead of failing silently', async () => {
        await automation()
        refusing('sendPrivateReply', 'messages_access_off')
        await comment('waqar', 'PRICE')
        expect((await runs())[0]).toMatchObject({ status: 'failed', error: 'messages_access_off' })
        const doc = await accountDoc()
        expect(doc?.messagesBlockedAt).toBeInstanceOf(Date)
        expect(doc?.status).toBe('active')
      })

      it('sends the missed message once a check shows messages work again, without a second public reply', async () => {
        const id = await automation()
        refusing('sendPrivateReply', 'messages_access_off')
        await comment('waqar', 'PRICE')
        providerOverride = undefined
        expect(await checkMessagesAccess(deps(), orgId, account._id)).toEqual({ messages: 'ok', resent: 1 })
        await drain()
        expect((await outbox()).map((o) => o.kind)).toEqual(['public_reply', 'private_reply'])
        expect((await runs())[0]?.status).toBe('completed')
        expect((await accountDoc())?.messagesBlockedAt).toBeUndefined()
        expect(await stats(id)).toEqual({ runs: 1, completed: 1, skipped: 0, failed: 0 })
      })

      it('keeps the warning and sends nothing while Instagram still refuses', async () => {
        await automation()
        refusing('sendPrivateReply', 'messages_access_off')
        await comment('waqar', 'PRICE')
        providerOverride = { ...(providerOverride as SocialProvider), checkMessagingAccess: async () => false }
        expect(await checkMessagesAccess(deps(), orgId, account._id)).toEqual({ messages: 'blocked', resent: 0 })
        expect(queued.filter((j) => j.type === 'run.step')).toHaveLength(0)
        expect((await accountDoc())?.messagesBlockedAt).toBeInstanceOf(Date)
      })

      it('sends the missed messages by itself when the next message goes through', async () => {
        await automation()
        refusing('sendPrivateReply', 'messages_access_off')
        await comment('waqar', 'PRICE')
        providerOverride = undefined
        await comment('next.person', 'PRICE')
        expect((await runs()).map((r) => r.status)).toEqual(['completed', 'completed'])
        expect((await outbox()).filter((o) => o.kind === 'private_reply')).toHaveLength(2)
        expect((await accountDoc())?.messagesBlockedAt).toBeUndefined()
      })

      it('only resends messages Instagram still allows (comments up to 7 days old)', async () => {
        await automation()
        refusing('sendPrivateReply', 'messages_access_off')
        await comment('waqar', 'PRICE')
        providerOverride = undefined
        const later = new Date(Date.now() + 8 * DAY)
        expect(await checkMessagesAccess({ ...deps(), now: () => later }, orgId, account._id)).toEqual({ messages: 'ok', resent: 0 })
        expect((await runs())[0]?.status).toBe('failed')
      })
    })

    describe('sending a failed run again (live test 2026-11-30)', () => {
      it('picks up at the step that failed', async () => {
        await automation()
        refusing('sendPrivateReply', 'temporary_outage')
        await comment('waqar', 'PRICE')
        const [failed] = await runs()
        providerOverride = undefined
        expect(await retryRun(deps(), orgId, failed?._id as ObjectId)).toBe(true)
        await drain()
        const [run] = await runs()
        expect(run?.status).toBe('completed')
        expect(run?.log.map((l) => [l.kind, l.status])).toEqual([
          ['public_reply', 'sent'],
          ['private_reply', 'failed'],
          ['private_reply', 'sent'],
          ['end', 'done'],
        ])
      })

      it('refuses runs that did not fail', async () => {
        await automation()
        await comment('happy', 'PRICE')
        const [run] = await runs()
        expect(await retryRun(deps(), orgId, run?._id as ObjectId)).toBe(false)
        expect(queued.filter((j) => j.type === 'run.step')).toHaveLength(0)
      })
    })
  })

  it('counts runs on the automation', async () => {
    const id = await automation()
    await comment('a1', 'PRICE')
    await comment('a2', 'PRICE', { at: new Date(Date.now() - 8 * DAY) })
    const doc = await scope.collection<{ stats: Record<string, number> } & { _id: ObjectId; orgId: ObjectId }>('automations').findOne({ _id: new ObjectId(id) })
    expect(doc?.stats).toEqual({ runs: 2, completed: 2, skipped: 0, failed: 0 })
  })
})
