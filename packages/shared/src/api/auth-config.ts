import { z } from 'zod'

/** Which optional sign-in and development features this deployment offers. */
export const authConfigSchema = z.object({
  google: z.boolean(),
  mockProvider: z.boolean(),
  devMailbox: z.boolean(),
})

export type AuthConfig = z.infer<typeof authConfigSchema>
