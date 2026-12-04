import type { Capability, ProviderCatalog, ProviderId } from '@autodm/shared'
import type { Env } from '../env.ts'
import { NotFoundError } from '../errors.ts'
import { createInstagram, instagramLoginReady, unifiedLoginReady } from './instagram/dispatch.ts'
import { INSTAGRAM_CAPABILITIES, createMockProvider } from './mock.ts'
import type { SocialProvider } from './types.ts'

type Catalog = ProviderCatalog['providers']

/** Real platforms are listed honestly as not available until their integration ships. */
const PLANNED: Catalog = [
  { id: 'facebook', name: 'Facebook Page', available: false, reason: 'Available soon' },
  { id: 'whatsapp', name: 'WhatsApp Business', available: false, reason: 'Coming later' },
  { id: 'youtube', name: 'YouTube', available: false, reason: 'Coming later' },
  { id: 'tiktok', name: 'TikTok', available: false, reason: 'Coming later' },
  { id: 'linkedin', name: 'LinkedIn', available: false, reason: 'Coming later' },
  { id: 'x', name: 'X', available: false, reason: 'Coming later' },
]

type ProviderEnv = Pick<
  Env,
  | 'APP_ORIGIN'
  | 'ENABLE_MOCK_PROVIDER'
  | 'BETTER_AUTH_SECRET'
  | 'META_APP_ID'
  | 'META_APP_SECRET'
  | 'META_GRAPH_VERSION'
  | 'META_LOGIN_CONFIG_ID'
  | 'INSTAGRAM_APP_ID'
  | 'INSTAGRAM_APP_SECRET'
  | 'INSTAGRAM_LOGIN'
>

/** New connections can start: the login chosen for them is set up. */
const instagramReady = (env: ProviderEnv) => (env.INSTAGRAM_LOGIN === 'instagram' ? instagramLoginReady(env) : unifiedLoginReady(env))
/** Connected accounts keep working with whichever login they used, as long as it's set up. */
const instagramUsable = (env: ProviderEnv) => unifiedLoginReady(env) || instagramLoginReady(env)

export function providerCatalog(env: ProviderEnv): ProviderCatalog {
  const mock: Catalog = env.ENABLE_MOCK_PROVIDER
    ? [{ id: 'mock', name: 'Test Instagram (practice account)', available: true, reason: null }]
    : []
  // Both logins set up: people choose (Instagram Login needs no Facebook Page). The default comes first.
  const ready = (['unified', 'instagram'] as const).filter((l) => (l === 'instagram' ? instagramLoginReady(env) : unifiedLoginReady(env)))
  const logins = ready.length > 1 ? [env.INSTAGRAM_LOGIN, ...ready.filter((l) => l !== env.INSTAGRAM_LOGIN)] : null
  const instagram: Catalog = [
    instagramReady(env)
      ? { id: 'instagram', name: 'Instagram', available: true, reason: null, ...(logins ? { logins } : {}) }
      : { id: 'instagram', name: 'Instagram', available: false, reason: 'Available soon' },
  ]
  return { providers: [...mock, ...instagram, ...PLANNED] }
}

export function getProvider(env: ProviderEnv, id: ProviderId): SocialProvider {
  if (id === 'mock' && env.ENABLE_MOCK_PROVIDER) return createMockProvider(env)
  if (id === 'instagram' && instagramUsable(env)) return createInstagram(env)
  throw new NotFoundError('That platform is not available yet')
}

/** Capabilities shown for a stored account, even if its provider can't start new connections. */
export function capabilitiesFor(id: ProviderId): Capability[] {
  return id === 'mock' || id === 'instagram' ? [...INSTAGRAM_CAPABILITIES] : []
}
