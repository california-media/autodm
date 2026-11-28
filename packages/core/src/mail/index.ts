import type { DataAccess } from '../data/access.ts'
import type { Env } from '../env.ts'
import type { Logger } from '../log.ts'
import { DevMailer } from './dev.ts'
import { SmtpMailer, createSmtpTransport } from './smtp.ts'
import type { Mailer } from './types.ts'

export type { DevMail } from './dev.ts'
export { DevMailer, listDevMail } from './dev.ts'
export { SmtpMailer } from './smtp.ts'
export { resetPasswordMessage, verifyEmailMessage } from './templates.ts'
export type { MailMessage, Mailer } from './types.ts'

export function createMailer(env: Env, deps: { data: DataAccess; logger: Logger }): Mailer {
  return env.MAIL_DRIVER === 'dev'
    ? new DevMailer(deps)
    : new SmtpMailer({ transport: createSmtpTransport(env), from: env.MAIL_FROM })
}
