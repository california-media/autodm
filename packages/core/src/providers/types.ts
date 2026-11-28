import type { Capability, ProviderId } from '@autodm/shared'

/** What a provider returns after a successful OAuth code exchange. */
export interface ConnectedIdentity {
  providerAccountId: string
  username: string
  displayName: string
  avatarUrl: string | null
  accessToken: string
  tokenExpiresAt: Date | null
  scopes: string[]
}

/**
 * Phase 2 subset of the spec §9.1 SocialProvider: connect/disconnect only.
 * Messaging, comments and webhooks join in Phase 3.
 */
export interface OAuthProvider {
  id: ProviderId
  name: string
  capabilities(): Capability[]
  authorizationUrl(opts: { state: string; redirectUri: string }): string
  exchangeCode(opts: { code: string; redirectUri: string }): Promise<ConnectedIdentity>
  revoke(accessToken: string): Promise<void>
}
