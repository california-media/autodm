import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo, ObjectId } from '../db/index.ts'
import { createLogger } from '../log.ts'
import type { OAuthProvider, ProviderContext } from '../providers/types.ts'
import { encryptSecret, parseKeyring } from '../security/crypto.ts'
import { getTestDb } from '../testing/mongo.ts'
import { disconnectAccount } from './service.ts'

const keyring = parseKeyring(`k1:${Buffer.alloc(32, 1).toString('base64')}`)
let db: Db
let data: DataAccess
beforeAll(async () => {
  db = await getTestDb()
  data = await createDataAccess(async () => db)
})
afterAll(closeMongo)

describe('disconnecting (unified review I3)', () => {
  it('tells the platform which account to stop, with its access', async () => {
    const scope = data.forOrg(new ObjectId())
    const id = await scope.collection('social_accounts').insertOne({
      provider: 'instagram', providerAccountId: 'IG-1', username: 'maya', displayName: 'Maya', avatarUrl: null, status: 'active',
      scopes: [], token: encryptSecret('BISU', keyring), tokenExpiresAt: null, connectedAt: new Date(), connectedBy: 'u', updatedAt: new Date(),
    } as never)
    let seen: ProviderContext | null = null
    const provider = { revoke: async (ctx: ProviderContext) => void (seen = ctx) } as unknown as OAuthProvider
    await disconnectAccount({ data, keyring, logger: createLogger({ level: 'fatal' }), provider: () => provider }, scope, id.toHexString(), { id: 'u', type: 'user' })
    expect(seen).toMatchObject({ providerAccountId: 'IG-1', accessToken: 'BISU' })
  })
})
