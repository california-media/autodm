import type { ConnectedAccount, ProviderId } from '@autodm/shared'
import { recordAudit } from '../audit/service.ts'
import type { DataAccess } from '../data/access.ts'
import { ObjectId } from '../db/index.ts'
import type { TenantDoc, TenantScope } from '../db/index.ts'
import { AppError, NotFoundError } from '../errors.ts'
import type { Logger } from '../log.ts'
import { capabilitiesFor } from '../providers/registry.ts'
import type { ConnectedIdentity, LoginVia, OAuthProvider } from '../providers/types.ts'
import { decryptSecret, encryptSecret } from '../security/crypto.ts'
import type { EncryptedSecret, Keyring } from '../security/crypto.ts'

export type SocialAccountDoc = TenantDoc & {
  provider: ProviderId
  providerAccountId: string
  /** Instagram's other id for the same account (app-scoped `id`); used to recognise the account's own activity. */
  providerScopedId?: string
  /** Who the platform issued the access to (Unified Login system user); matched by Meta's deauthorize/deletion. */
  providerTokenOwnerId?: string
  /** Which login connected the account (Instagram: Unified Login or Instagram Login); unset for older accounts. */
  login?: LoginVia
  username: string
  displayName: string
  avatarUrl: string | null
  status: 'active' | 'expired' | 'revoked' | 'error'
  scopes: string[]
  token: EncryptedSecret
  tokenExpiresAt: Date | null
  connectedAt: Date
  connectedBy: string
  updatedAt: Date
  lastError?: string
  /** Whether the platform accepted our request to send this account's events (false = retried daily). */
  webhookSubscribed?: boolean
  /** When the comment check last asked the platform for new comments. */
  lastCommentPollAt?: Date
  /** Set when the platform refused a message because the account switched messages off; cleared when one goes through. */
  messagesBlockedAt?: Date
}

interface TrialClaimDoc {
  provider: ProviderId
  providerAccountId: string
  orgId: ObjectId
  claimedAt: Date
}

export interface AccountsDeps {
  data: DataAccess
  keyring: Keyring
  logger: Logger
}

const DUPLICATE_KEY = 11000
const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i

const accountsOf = (scope: TenantScope) => scope.collection<SocialAccountDoc>('social_accounts')

const inUse = () =>
  new AppError('This account is already connected to another workspace', { code: 'account_in_use', httpStatus: 409 })

/**
 * Stores a newly authorized account. Rules (spec §8.2, §12.1):
 * - an account belongs to one workspace at a time → `account_in_use`
 * - one free trial per social account → `trial_already_used` (paid workspaces bypass this once billing exists)
 * - reconnecting in the same workspace refreshes the profile and token.
 */
export async function completeConnect(
  deps: AccountsDeps,
  opts: {
    orgId: ObjectId
    userId: string
    provider: ProviderId
    identity: ConnectedIdentity
    /** One free trial per social account; only meaningful once billing exists. */
    enforceTrial?: boolean
  },
): Promise<{ accountId: string; reconnected: boolean }> {
  const { orgId, userId, provider, identity } = opts
  const scope = deps.data.forOrg(orgId)
  const accounts = accountsOf(scope)
  const now = new Date()
  const profile = {
    username: identity.username,
    displayName: identity.displayName,
    avatarUrl: identity.avatarUrl,
    scopes: identity.scopes,
    ...(identity.providerScopedId ? { providerScopedId: identity.providerScopedId } : {}),
    ...(identity.tokenOwnerId ? { providerTokenOwnerId: identity.tokenOwnerId } : {}),
    ...(identity.login ? { login: identity.login } : {}),
    token: encryptSecret(identity.accessToken, deps.keyring),
    tokenExpiresAt: identity.tokenExpiresAt,
    status: 'active' as const,
    updatedAt: now,
  }

  const existing = await accounts.findOne({ provider, providerAccountId: identity.providerAccountId })
  if (existing) {
    // Ids the new login doesn't give are removed: an account moved to the other login must no longer
    // match the old login's ids (Meta's deauthorize / data-deletion requests, own-activity checks).
    // Only when the login changes: a same-login reconnect where Meta didn't return an id keeps the one
    // it had (older accounts have no `login` and were connected with Unified Login).
    const switched = identity.login !== undefined && identity.login !== (existing.login ?? 'unified')
    const stale: Partial<Record<'providerScopedId' | 'providerTokenOwnerId', ''>> = {}
    if (switched && !identity.providerScopedId) stale.providerScopedId = ''
    if (switched && !identity.tokenOwnerId) stale.providerTokenOwnerId = ''
    await accounts.updateOne({ _id: existing._id }, Object.keys(stale).length > 0 ? { $set: profile, $unset: stale } : { $set: profile })
    await audit(scope, userId, existing._id, identity, provider, true)
    return { accountId: existing._id.toHexString(), reconnected: true }
  }

  // Cross-workspace checks read existence only, never another workspace's data.
  const db = await deps.data.db()
  const elsewhere = await db
    .collection('social_accounts')
    .findOne({ provider, providerAccountId: identity.providerAccountId, orgId: { $ne: orgId } }, { projection: { _id: 1 } })
  if (elsewhere) throw inUse()

  const claims = deps.data.system<TrialClaimDoc>('trial_claims')
  const claim = await claims.findOne({ provider, providerAccountId: identity.providerAccountId })
  if (opts.enforceTrial !== false && claim && !claim.orgId.equals(orgId)) {
    throw new AppError('This account already used its free trial', { code: 'trial_already_used', httpStatus: 409 })
  }

  let accountId: ObjectId
  try {
    accountId = await accounts.insertOne({
      provider,
      providerAccountId: identity.providerAccountId,
      ...profile,
      connectedAt: now,
      connectedBy: userId,
    })
  } catch (err) {
    // Two workspaces racing for the same account: the unique index decides.
    if ((err as { code?: number }).code === DUPLICATE_KEY) throw inUse()
    throw err
  }

  await claims.updateOne(
    { provider, providerAccountId: identity.providerAccountId },
    { $setOnInsert: { orgId, claimedAt: now } },
    { upsert: true },
  )
  await relinkAutomations(scope, provider, identity.providerAccountId, accountId)
  await audit(scope, userId, accountId, identity, provider, false)
  return { accountId: accountId.toHexString(), reconnected: false }
}

async function audit(
  scope: TenantScope,
  userId: string,
  accountId: ObjectId,
  identity: ConnectedIdentity,
  provider: ProviderId,
  reconnected: boolean,
): Promise<void> {
  await recordAudit(scope, {
    actorId: userId,
    actorType: 'user',
    action: 'account.connected',
    target: { type: 'social_account', id: accountId.toHexString() },
    meta: { username: identity.username, provider, ...(reconnected ? { reconnected: true } : {}) },
  })
}

export function toConnectedAccount(doc: SocialAccountDoc): ConnectedAccount {
  return {
    id: doc._id.toHexString(),
    provider: doc.provider,
    username: doc.username,
    displayName: doc.displayName,
    avatarUrl: doc.avatarUrl,
    status: doc.status,
    login: doc.login ?? null,
    connectedAt: doc.connectedAt.toISOString(),
    capabilities: capabilitiesFor(doc.provider),
  }
}

export async function listAccounts(scope: TenantScope): Promise<ConnectedAccount[]> {
  const docs = await accountsOf(scope).find({}).sort({ connectedAt: 1 }).toArray()
  return docs.map(toConnectedAccount)
}

export async function disconnectAccount(
  deps: AccountsDeps & { provider: (id: ProviderId) => OAuthProvider | null },
  scope: TenantScope,
  id: string,
  actor: { id: string | null; type: 'user' | 'system' },
  reason?: 'deauthorized' | 'data_deletion',
): Promise<void> {
  if (!OBJECT_ID_HEX.test(id)) throw new NotFoundError('Account not found')
  const accounts = accountsOf(scope)
  const doc = await accounts.findOne({ _id: new ObjectId(id) })
  if (!doc) throw new NotFoundError('Account not found')

  const provider = deps.provider(doc.provider)
  if (provider) {
    try {
      await provider.revoke({ providerAccountId: doc.providerAccountId, accessToken: decryptSecret(doc.token, deps.keyring), scope, accountId: doc._id })
    } catch (err) {
      // Best effort: the account is removed here even if the platform didn't confirm.
      deps.logger.warn({ err, provider: doc.provider }, 'revoke failed; removing account anyway')
    }
  }

  await accounts.deleteOne({ _id: doc._id })
  await recordAudit(scope, {
    actorId: actor.id,
    actorType: actor.type,
    action: 'account.disconnected',
    target: { type: 'social_account', id },
    meta: { username: doc.username, provider: doc.provider, ...(reason ? { reason } : {}) },
  })
}

/**
 * Reconnecting an account creates a new account record. Automations made for it in this workspace
 * point at it again, so they keep working (their draft, live trigger and editor selection).
 */
async function relinkAutomations(scope: TenantScope, provider: ProviderId, providerAccountId: string, accountId: ObjectId): Promise<void> {
  const automations = scope.collection<TenantDoc & { accountId: ObjectId; trigger: { accountId: ObjectId } | null }>('automations')
  const ref = { 'accountRef.provider': provider, 'accountRef.providerAccountId': providerAccountId }
  await automations.updateMany(ref, { $set: { accountId, 'form.accountId': accountId.toHexString() } })
  await automations.updateMany({ ...ref, trigger: { $ne: null } }, { $set: { 'trigger.accountId': accountId } })
}
