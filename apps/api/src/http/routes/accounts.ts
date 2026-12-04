import { completeConnect, consumeOAuthState, createOAuthState, disconnectAccount, listAccounts } from '@autodm/core/accounts'
import type { ObjectId } from '@autodm/core/db'
import { isAppError } from '@autodm/core/errors'
import { getProvider, providerCatalog } from '@autodm/core/providers'
import { parseKeyring } from '@autodm/core/security'
import { findMembership } from '@autodm/core/workspaces'
import { canManageWorkspace, connectStartSchema, providerIdSchema } from '@autodm/shared'
import type { AccountList, ConnectResult, ProviderCatalog, ProviderId } from '@autodm/shared'
import { Hono } from 'hono'
import { requireUser } from '../middleware/session.ts'
import { requireMember } from '../middleware/tenant.ts'
import type { AppDeps, AppEnv } from '../types.ts'
import { parseBody } from '../validate.ts'

/** What the owner is told when connecting fails. */
export function connectResultFor(err: unknown): ConnectResult {
  if (isAppError(err) && (err.code === 'account_in_use' || err.code === 'trial_already_used')) return err.code
  const reason = isAppError(err) ? (err.details as { reason?: string } | undefined)?.reason : undefined
  if (reason === 'instagram_no_account') return 'no_account'
  // Instagram Login refuses personal accounts; the person can switch to Business or Creator and retry.
  if (reason === 'instagram_account_type') return 'not_professional'
  return 'failed'
}

export function accountRoutes(deps: AppDeps) {
  const keyring = parseKeyring(deps.env.TOKEN_ENCRYPTION_KEYS)
  const user = requireUser(deps.auth)
  const member = requireMember(deps)
  const manager = requireMember(deps, { manage: true })
  const callbackUrl = (provider: ProviderId) => `${deps.env.API_ORIGIN}/v1/oauth/${provider}/callback`
  const providerOrNull = (id: ProviderId) => {
    try {
      return getProvider(deps.env, id)
    } catch {
      return null
    }
  }

  return new Hono<AppEnv>()
    .get('/w/:workspace/providers', user, member, (c) => {
      const body: ProviderCatalog = providerCatalog(deps.env)
      return c.json(body)
    })
    .get('/w/:workspace/accounts', user, member, async (c) => {
      const body: AccountList = { accounts: await listAccounts(c.get('tenant').scope) }
      return c.json(body)
    })
    .post('/w/:workspace/accounts/connect', user, manager, async (c) => {
      const { provider: id, via: asked } = await parseBody(c, connectStartSchema)
      const provider = getProvider(deps.env, id)
      // Instagram: settle the login now, so a deploy that changes INSTAGRAM_LOGIN mid-connection can't
      // make the callback finish with the other one.
      const via = id === 'instagram' ? (asked ?? deps.env.INSTAGRAM_LOGIN) : asked
      const urlFor = (state: string) => provider.authorizationUrl({ state, redirectUri: callbackUrl(id), ...(via ? { via } : {}) })
      // Throws (404) when that login isn't set up, before a connection attempt is stored.
      urlFor('')
      const state = await createOAuthState(deps.data, {
        orgId: c.get('tenant').orgId,
        userId: c.get('user').id,
        provider: id,
        ...(via ? { via } : {}),
      })
      return c.json({ url: urlFor(state) })
    })
    .delete('/w/:workspace/accounts/:id', user, manager, async (c) => {
      await disconnectAccount(
        { data: deps.data, keyring, logger: c.get('logger'), provider: providerOrNull },
        c.get('tenant').scope,
        c.req.param('id'),
        { id: c.get('user').id, type: 'user' },
      )
      return c.body(null, 204)
    })
    .get('/oauth/:provider/callback', async (c) => {
      // The browser arrives here by navigation, so every outcome is a redirect back into the app.
      const app = deps.env.APP_ORIGIN
      const session = await deps.auth.api.getSession({ headers: c.req.raw.headers })
      if (!session) return c.redirect(`${app}/sign-in`, 302)

      const toApp = (result: ConnectResult) => c.redirect(`${app}/app?connect=${result}`, 302)
      const parsedProvider = providerIdSchema.safeParse(c.req.param('provider'))
      if (!parsedProvider.success) return toApp('failed')

      const state = await consumeOAuthState(deps.data, c.req.query('state') ?? '', session.user.id)
      if (!state || state.provider !== parsedProvider.data) return toApp('invalid_state')

      const org = await deps.data.system<{ _id: ObjectId; slug: string }>('organization').findOne({ _id: state.orgId })
      const membership = org ? await findMembership(deps.data, org.slug, session.user.id) : null
      if (!org || !membership || !canManageWorkspace(membership.role)) return toApp('not_found')

      const toAccounts = (result: ConnectResult) => c.redirect(`${app}/w/${org.slug}/accounts?connect=${result}`, 302)
      if (c.req.query('error')) return toAccounts('cancelled')

      let identities
      try {
        const provider = getProvider(deps.env, state.provider)
        // Finish with the login the connection started with (Instagram has two).
        identities = await provider.exchangeCode({
          code: c.req.query('code') ?? '',
          redirectUri: callbackUrl(state.provider),
          ...(state.via ? { via: state.via } : {}),
        })
      } catch (err) {
        const result = connectResultFor(err)
        if (result === 'failed') c.get('logger').error({ err, provider: state.provider }, 'account connection failed')
        return toAccounts(result)
      }
      // Connect every account the person shared; one that belongs elsewhere doesn't block the others.
      let connected = 0
      let firstRefusal: ConnectResult | null = null
      for (const identity of identities) {
        try {
          const { accountId } = await completeConnect(
            { data: deps.data, keyring, logger: c.get('logger') },
            { orgId: org._id, userId: session.user.id, provider: state.provider, identity, enforceTrial: deps.env.BILLING_ENABLED },
          )
          connected++
          await deps.queue
            .enqueue({ type: 'account.setup', payload: { orgId: org._id.toHexString(), accountId } })
            .catch((err: unknown) => c.get('logger').warn({ err }, 'could not queue account setup'))
        } catch (err) {
          const result = connectResultFor(err)
          if (result === 'failed') c.get('logger').error({ err, provider: state.provider }, 'account connection failed')
          firstRefusal ??= result
        }
      }
      return toAccounts(connected > 0 ? 'connected' : (firstRefusal ?? 'failed'))
    })
}
