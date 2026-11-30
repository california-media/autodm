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
      const { provider: id } = await parseBody(c, connectStartSchema)
      const provider = getProvider(deps.env, id)
      const state = await createOAuthState(deps.data, { orgId: c.get('tenant').orgId, userId: c.get('user').id, provider: id })
      return c.json({ url: provider.authorizationUrl({ state, redirectUri: callbackUrl(id) }) })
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

      try {
        const provider = getProvider(deps.env, state.provider)
        const identity = await provider.exchangeCode({ code: c.req.query('code') ?? '', redirectUri: callbackUrl(state.provider) })
        const { accountId } = await completeConnect(
          { data: deps.data, keyring, logger: c.get('logger') },
          { orgId: org._id, userId: session.user.id, provider: state.provider, identity, enforceTrial: deps.env.BILLING_ENABLED },
        )
        await deps.queue
          .enqueue({ type: 'account.setup', payload: { orgId: org._id.toHexString(), accountId } })
          .catch((err: unknown) => c.get('logger').warn({ err }, 'could not queue account setup'))
        return toAccounts('connected')
      } catch (err) {
        if (isAppError(err) && (err.code === 'account_in_use' || err.code === 'trial_already_used')) return toAccounts(err.code)
        c.get('logger').error({ err, provider: state.provider }, 'account connection failed')
        return toAccounts('failed')
      }
    })
}
