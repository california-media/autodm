import { inferOrgAdditionalFields, organizationClient, twoFactorClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import { API_BASE_URL } from './api.ts'

/** Better Auth browser client. Cookies are first-party (app.<domain> and api.<domain> share a site). */
export const authClient = createAuthClient({
  baseURL: API_BASE_URL,
  basePath: '/api/auth',
  fetchOptions: { credentials: 'include' },
  plugins: [
    organizationClient({
      schema: inferOrgAdditionalFields({
        organization: { additionalFields: { timezone: { type: 'string', required: false } } },
      }),
    }),
    // Sign-in handles `twoFactorRedirect` itself so it can keep the `next` destination.
    twoFactorClient({ onTwoFactorRedirect: () => {} }),
  ],
})
