import type { ProviderId } from '@autodm/shared'
import type { LoginVia } from '../providers/types.ts'
import type { DataAccess } from '../data/access.ts'
import type { ObjectId } from '../db/index.ts'
import { randomToken } from '../security/random.ts'

const TTL_MS = 10 * 60_000

interface OAuthStateDoc {
  _id: string
  orgId: ObjectId
  userId: string
  provider: ProviderId
  /** The login this connection started with, when the platform has more than one. */
  via?: LoginVia
  expiresAt: Date
}

/** One-time, 10-minute state bound to the user and workspace that started the connection. */
export async function createOAuthState(
  data: DataAccess,
  opts: { orgId: ObjectId; userId: string; provider: ProviderId; via?: LoginVia },
  now = new Date(),
): Promise<string> {
  const token = randomToken()
  await data.system<OAuthStateDoc>('oauth_states').insertOne({ _id: token, ...opts, expiresAt: new Date(now.getTime() + TTL_MS) })
  return token
}

/** Consumes the state if it exists, belongs to `userId` and hasn't expired; otherwise null. */
export async function consumeOAuthState(
  data: DataAccess,
  token: string,
  userId: string,
  now = new Date(),
): Promise<{ orgId: ObjectId; provider: ProviderId; via?: LoginVia } | null> {
  if (!token) return null
  const doc = await data
    .system<OAuthStateDoc>('oauth_states')
    .findOneAndDelete({ _id: token, userId, expiresAt: { $gt: now } })
  return doc ? { orgId: doc.orgId, provider: doc.provider, ...(doc.via ? { via: doc.via } : {}) } : null
}
