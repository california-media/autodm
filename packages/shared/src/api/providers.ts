import { z } from 'zod'

export const PROVIDER_IDS = ['instagram', 'facebook', 'whatsapp', 'youtube', 'tiktok', 'linkedin', 'x', 'mock'] as const

export const providerIdSchema = z.enum(PROVIDER_IDS)

export const providerCatalogSchema = z.object({
  providers: z.array(
    z.object({
      id: providerIdSchema,
      name: z.string(),
      available: z.boolean(),
      reason: z.string().nullable(),
      /** Instagram: the ways to log in, the default first. Listed only when there's more than one. */
      logins: z.array(z.enum(['unified', 'instagram'])).optional(),
    }),
  ),
})

export type ProviderId = z.infer<typeof providerIdSchema>
export type ProviderCatalog = z.infer<typeof providerCatalogSchema>
