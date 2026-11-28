import { z } from 'zod'
import { CAPABILITIES } from '../capabilities.ts'
import { providerIdSchema } from './providers.ts'

export const accountStatusSchema = z.enum(['active', 'expired', 'revoked', 'error'])

/** A connected social account as the browser sees it. Never includes credentials. */
export const connectedAccountSchema = z.object({
  id: z.string(),
  provider: providerIdSchema,
  username: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  status: accountStatusSchema,
  connectedAt: z.iso.datetime(),
  capabilities: z.array(z.enum(CAPABILITIES)),
})

export const accountListSchema = z.object({ accounts: z.array(connectedAccountSchema) })

export const connectStartSchema = z.object({ provider: providerIdSchema })
export const connectStartResponseSchema = z.object({ url: z.url() })

/** Result codes the connect flow sends back to the app in `?connect=`. */
export const CONNECT_RESULTS = [
  'connected',
  'cancelled',
  'account_in_use',
  'trial_already_used',
  'invalid_state',
  'not_found',
  'failed',
] as const
export type ConnectResult = (typeof CONNECT_RESULTS)[number]

export type AccountStatus = z.infer<typeof accountStatusSchema>
export type ConnectedAccount = z.infer<typeof connectedAccountSchema>
export type AccountList = z.infer<typeof accountListSchema>
