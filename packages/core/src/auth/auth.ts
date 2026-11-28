import { isValidTimeZone } from '@autodm/shared'
import { betterAuth } from 'better-auth'
import { mongodbAdapter } from 'better-auth/adapters/mongodb'
import { APIError } from 'better-auth/api'
import { organization, twoFactor } from 'better-auth/plugins'
import type { Db, MongoClient } from 'mongodb'
import type { Env } from '../env.ts'
import { resetPasswordMessage, verifyEmailMessage } from '../mail/templates.ts'
import type { Mailer } from '../mail/types.ts'

export const TRIAL_DAYS = 14
const DAY_MS = 86_400_000
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/
const MAX_NAME = 80

/** Names appear in the app and in emails; keep them short and non-empty. */
function checkedName(name: unknown): string {
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (trimmed.length < 1 || trimmed.length > MAX_NAME) {
    throw new APIError('BAD_REQUEST', { message: `Name must be 1–${MAX_NAME} characters` })
  }
  return trimmed
}

/** Lifecycle callbacks the API wires to audit logging. */
export interface OrganizationLifecycleHooks {
  onCreated(org: { id: string; slug: string; name: string }, userId: string): Promise<void>
}

/**
 * Organization endpoints that AutoDM does not offer yet (team management is Phase 6, deletion goes
 * through the data-deletion flow). Disabled so nothing bypasses audit logging or product rules.
 */
const DISABLED_PATHS = [
  '/organization/update',
  '/organization/delete',
  '/organization/leave',
  '/organization/invite-member',
  '/organization/cancel-invitation',
  '/organization/accept-invitation',
  '/organization/reject-invitation',
  '/organization/get-invitation',
  '/organization/list-invitations',
  '/organization/list-user-invitations',
  '/organization/remove-member',
  '/organization/update-member-role',
  '/organization/list-members',
  '/organization/create-role',
  '/organization/update-role',
  '/organization/delete-role',
  '/organization/list-roles',
  '/organization/get-role',
  '/organization/create-team',
  '/organization/update-team',
  '/organization/remove-team',
  '/organization/list-teams',
  '/organization/set-active-team',
  '/organization/add-team-member',
  '/organization/remove-team-member',
  '/organization/list-team-members',
  '/organization/list-user-teams',
]

export function createAuth(opts: {
  db: Db
  client: MongoClient
  env: Env
  mailer: Mailer
  hooks?: OrganizationLifecycleHooks
}) {
  const { env, mailer } = opts

  return betterAuth({
    appName: 'AutoDM',
    basePath: '/api/auth',
    baseURL: env.API_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.APP_ORIGIN],
    database: mongodbAdapter(opts.db, { client: opts.client }),
    disabledPaths: DISABLED_PATHS,
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: { ...user, name: checkedName(user.name) } }) },
        update: {
          before: async (user) => ('name' in user && user.name !== undefined ? { data: { ...user, name: checkedName(user.name) } } : { data: user }),
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 3600,
      sendResetPassword: async ({ user, url }) => {
        await mailer.send(resetPasswordMessage({ to: user.email, name: user.name, url }))
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 24 * 3600,
      sendVerificationEmail: async ({ user, url }) => {
        await mailer.send(verifyEmailMessage({ to: user.email, name: user.name, url }))
      },
    },
    ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? { socialProviders: { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } } }
      : {}),
    advanced: {
      cookiePrefix: 'autodm',
      ...(env.COOKIE_DOMAIN ? { crossSubDomainCookies: { enabled: true, domain: env.COOKIE_DOMAIN } } : {}),
    },
    rateLimit: { enabled: env.STAGE !== 'local', storage: 'database' },
    plugins: [
      organization({
        creatorRole: 'owner',
        disableOrganizationDeletion: true,
        schema: {
          organization: {
            additionalFields: {
              timezone: { type: 'string', required: false, defaultValue: 'UTC', input: true },
              trialStartedAt: { type: 'date', required: false, input: false },
              trialEndsAt: { type: 'date', required: false, input: false },
            },
          },
        },
        organizationHooks: {
          beforeCreateOrganization: async ({ organization: org }) => {
            const timezone = typeof org.timezone === 'string' ? org.timezone : 'UTC'
            if (!isValidTimeZone(timezone)) {
              throw new APIError('BAD_REQUEST', { message: 'Choose a time zone from the list' })
            }
            if (typeof org.slug !== 'string' || !SLUG.test(org.slug)) {
              throw new APIError('BAD_REQUEST', { message: 'Workspace address must be 3–40 lowercase letters, numbers or dashes' })
            }
            const name = typeof org.name === 'string' ? org.name.trim() : ''
            if (name.length < 1 || name.length > 60) {
              throw new APIError('BAD_REQUEST', { message: 'Workspace name must be 1–60 characters' })
            }
            const now = new Date()
            return {
              data: { ...org, name, timezone, trialStartedAt: now, trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * DAY_MS) },
            }
          },
          afterCreateOrganization: async ({ organization: org, user }) => {
            await opts.hooks?.onCreated({ id: org.id, slug: org.slug, name: org.name }, user.id)
          },
        },
      }),
      twoFactor({ issuer: 'AutoDM' }),
    ],
  })
}

export type Auth = ReturnType<typeof createAuth>
