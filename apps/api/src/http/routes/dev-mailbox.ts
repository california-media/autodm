import { listDevMail } from '@autodm/core/mail'
import { Hono } from 'hono'
import type { AppDeps, AppEnv } from '../types.ts'

/** Local test inbox (only with MAIL_DRIVER=dev, which env validation limits to STAGE=local). */
export function devMailboxRoutes(deps: AppDeps) {
  return new Hono<AppEnv>().get('/mailbox', async (c) => {
    const to = c.req.query('to')
    const mails = await listDevMail(deps.data, { ...(to ? { to } : {}), limit: 20 })
    return c.json({
      messages: mails.map((m) => ({ to: m.to, subject: m.subject, links: m.links, createdAt: m.createdAt.toISOString() })),
    })
  })
}
