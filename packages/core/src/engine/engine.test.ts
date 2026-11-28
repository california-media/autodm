import { sampleForm } from '@autodm/shared/testing'
import type { SimpleAutomation } from '@autodm/shared'
import type { Db } from 'mongodb'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { activateAutomation, createAutomation, pauseAutomation } from '../automations/service.ts'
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
import { createMockProvider } from '../providers/mock.ts'
import type { QueueJob } from '../queue/types.ts'
import { encryptSecret, parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import { executeRun, handleProcessedEvent } from './index.ts'
import type { EngineDeps, RunDoc } from './index.ts'

const env = loadEnv({
  APP_ORIGIN: 'https://app.example.test',
  API_ORIGIN: 'https://api.example.test',
  MONGODB_URI: 'mongodb://x',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  TOKEN_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString('base64')}`,
  ENABLE_MOCK_PROVIDER: 'true',
})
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

const queue = {
  enqueue: async (job: QueueJob, opts?: { delaySec?: number }) => {
    queued.push({ ...job, ...(opts?.delaySec ? { delaySec: opts.delaySec } : {}) })
  },
  enqueueBatch: async (jobs: QueueJob[]) => {
    queued.push(...jobs)
  },
}
const deps = (): EngineDeps => ({ data, env, keyring, logger, queue, limitsFor: () => limits })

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
const lastPayload = async () => (await outbox()).at(-1)?.quickReplies?.[0]?.payload

beforeAll(async () => {
  db = await getTestDb()
  await ensureIndexes(db)
  data = await createDataAccess(async () => db)
})
beforeEach(async () => {
  queued = []
  limits = {}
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
      expect(prompt).toMatchObject({ text: 'Tap below to get the link', quickReplies: [{ title: 'Send it' }] })
      await tap('jane_follower', await lastPayload())
      const last = (await outbox()).at(-1)
      expect(last).toMatchObject({ kind: 'dm', to: 'practice_jane_follower', text: 'Here is our price list\n\nPrice list: https://example.com/prices' })
      expect((await runs())[0]?.status).toBe('completed')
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

  it('counts runs on the automation', async () => {
    const id = await automation()
    await comment('a1', 'PRICE')
    await comment('a2', 'PRICE', { at: new Date(Date.now() - 8 * DAY) })
    const doc = await scope.collection<{ stats: Record<string, number> } & { _id: ObjectId; orgId: ObjectId }>('automations').findOne({ _id: new ObjectId(id) })
    expect(doc?.stats).toEqual({ runs: 2, completed: 2, skipped: 0, failed: 0 })
  })
})
