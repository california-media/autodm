import type { DataAccess } from '../data/access.ts'
import type { Logger } from '../log.ts'
import type { MailMessage, Mailer } from './types.ts'

/** A stored local email (dev only). */
export interface DevMail {
  to: string
  subject: string
  text: string
  html: string
  links: string[]
  createdAt: Date
}

const LINK = /https?:\/\/[^\s"'<>]+/g

/**
 * Local-development mailer: nothing leaves the machine. Emails go to the `dev_mailbox` collection
 * (shown on the app's /dev/mailbox page) and their links are logged. Env validation refuses
 * MAIL_DRIVER=dev outside STAGE=local.
 */
export class DevMailer implements Mailer {
  constructor(private readonly opts: { data: DataAccess; logger: Logger }) {}

  async send(message: MailMessage): Promise<void> {
    const links = [...new Set(message.text.match(LINK) ?? [])]
    await this.opts.data.system<DevMail>('dev_mailbox').insertOne({ ...message, links, createdAt: new Date() })
    this.opts.logger.info({ to: message.to, subject: message.subject, links }, 'dev mail stored')
  }
}

export async function listDevMail(data: DataAccess, opts: { to?: string; limit?: number } = {}): Promise<DevMail[]> {
  const filter = opts.to ? { to: opts.to } : {}
  const docs = await data
    .system<DevMail>('dev_mailbox')
    .find(filter, { projection: { _id: 0 } })
    .sort({ createdAt: -1, _id: -1 })
    .limit(Math.min(opts.limit ?? 20, 100))
    .toArray()
  return docs
}
