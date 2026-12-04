import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo, ObjectId } from '../db/index.ts'
import { createLogger } from '../log.ts'
import type { ConnectedIdentity } from '../providers/types.ts'
import { parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import { completeConnect, listAccounts } from './service.ts'
import type { SocialAccountDoc } from './service.ts'

const keyring = parseKeyring(`k1:${Buffer.alloc(32, 1).toString('base64')}`)
const logger = createLogger({ level: 'fatal' })
let db: Db
let data: DataAccess
beforeAll(async () => {
  db = await getTestDb()
  data = await createDataAccess(async () => db)
})
afterAll(closeMongo)

const identity = (over: Partial<ConnectedIdentity>): ConnectedIdentity => ({
  providerAccountId: `IG-${new ObjectId().toHexString()}`,
  username: 'maya.bakes',
  displayName: 'Maya',
  avatarUrl: null,
  accessToken: 'EAAB-system-user',
  tokenExpiresAt: null,
  scopes: [],
  ...over,
})

describe('connecting an Instagram account', () => {
  it('remembers which login connected the account and shows it in the account list', async () => {
    const orgId = new ObjectId()
    const scope = data.forOrg(orgId)
    await completeConnect({ data, keyring, logger }, { orgId, userId: 'u', provider: 'instagram', identity: identity({ accessToken: 'IGAA-long', login: 'instagram' }) })
    // Accounts connected before logins were remembered show no login.
    await scope.collection('social_accounts').insertOne({
      provider: 'mock', providerAccountId: 'mock:old', username: 'old', displayName: 'Old', avatarUrl: null, status: 'active',
      scopes: [], token: { v: 1 }, tokenExpiresAt: null, connectedAt: new Date(Date.now() + 1000), connectedBy: 'u', updatedAt: new Date(),
    } as never)
    expect((await scope.collection<SocialAccountDoc>('social_accounts').findOne({ provider: 'instagram' }))?.login).toBe('instagram')
    expect((await listAccounts(scope)).map((a) => a.login)).toEqual(['instagram', null])
  })

  it('forgets the other ids of the old login when an account is reconnected with a different one', async () => {
    const orgId = new ObjectId()
    const scope = data.forOrg(orgId)
    const deps = { data, keyring, logger }
    const providerAccountId = `IG-${new ObjectId().toHexString()}`
    const doc = () => scope.collection('social_accounts').findOne({ providerAccountId })

    await completeConnect(deps, { orgId, userId: 'u', provider: 'instagram', identity: identity({ providerAccountId, tokenOwnerId: 'system-user-1', login: 'unified' }) })
    expect(await doc()).toMatchObject({ providerTokenOwnerId: 'system-user-1', login: 'unified' })

    // Unified → Instagram Login: Meta's deauthorize/deletion for the old system user must not match it any more.
    await completeConnect(deps, {
      orgId, userId: 'u', provider: 'instagram', identity: identity({ providerAccountId, accessToken: 'IGAA-long', providerScopedId: '9001', login: 'instagram' }),
    })
    expect(await doc()).toMatchObject({ providerScopedId: '9001', login: 'instagram' })
    expect(await doc()).not.toHaveProperty('providerTokenOwnerId')

    // And back: the Instagram Login id goes too.
    await completeConnect(deps, { orgId, userId: 'u', provider: 'instagram', identity: identity({ providerAccountId, tokenOwnerId: 'system-user-2', login: 'unified' }) })
    expect(await doc()).toMatchObject({ providerTokenOwnerId: 'system-user-2', login: 'unified' })
    expect(await doc()).not.toHaveProperty('providerScopedId')
  })

  it("keeps the login owner on a same-login reconnect where Meta didn't name it (unchanged behaviour)", async () => {
    const orgId = new ObjectId()
    const scope = data.forOrg(orgId)
    const deps = { data, keyring, logger }
    const providerAccountId = `IG-${new ObjectId().toHexString()}`
    const doc = () => scope.collection('social_accounts').findOne({ providerAccountId })
    // An account connected before logins were recorded: Unified, with its system-user id.
    await completeConnect(deps, { orgId, userId: 'u', provider: 'instagram', identity: identity({ providerAccountId, tokenOwnerId: 'system-user-1' }) })
    // Reconnected with Unified Login, but Meta's /me lookup failed so no owner came back.
    await completeConnect(deps, { orgId, userId: 'u', provider: 'instagram', identity: identity({ providerAccountId, login: 'unified' }) })
    expect(await doc()).toMatchObject({ providerTokenOwnerId: 'system-user-1', login: 'unified' })
  })
})
