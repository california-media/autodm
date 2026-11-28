import nodemailer from 'nodemailer'
import type { Env } from '../env.ts'
import type { MailMessage, Mailer } from './types.ts'

export interface MailTransport {
  sendMail(message: { from: string; to: string; subject: string; text: string; html: string }): Promise<unknown>
}

export class SmtpMailer implements Mailer {
  constructor(private readonly opts: { transport: MailTransport; from: string }) {}

  async send(message: MailMessage): Promise<void> {
    await this.opts.transport.sendMail({ from: this.opts.from, ...message })
  }
}

export function createSmtpTransport(env: Env): MailTransport {
  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  })
}
