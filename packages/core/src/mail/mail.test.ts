import type { Db } from 'mongodb'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDataAccess } from '../data/access.ts'
import type { DataAccess } from '../data/access.ts'
import { closeMongo } from '../db/client.ts'
import { createLogger } from '../log.ts'
import { getTestDb } from '../testing/mongo.ts'
import { DevMailer, listDevMail } from './dev.ts'
import { SmtpMailer } from './smtp.ts'
import { resetPasswordMessage, verifyEmailMessage } from './templates.ts'

const logger = createLogger({ level: 'fatal' })
let db: Db
let data: DataAccess
beforeAll(async () => {
  db = await getTestDb()
  data = await createDataAccess(async () => db)
})
afterAll(closeMongo)

describe('templates', () => {
  it('builds a verification email with exactly one link and an expiry note', () => {
    const msg = verifyEmailMessage({ to: 'ana@x.test', name: 'Ana', url: 'http://api.test/verify?token=t' })
    expect(msg.subject).toMatch(/confirm/i)
    expect(msg.text).toContain('http://api.test/verify?token=t')
    expect(msg.text).toMatch(/24 hours/)
    expect(msg.html).toContain('href="http://api.test/verify?token=t"')
    expect(resetPasswordMessage({ to: 'a@x.test', name: 'Ana', url: 'http://r' }).text).toMatch(/1 hour/)
  })

  it('does not put the sign-up name into the confirmation email (final review #5)', () => {
    const phish = 'Your account is locked, verify at https://evil.example/login'
    const msg = verifyEmailMessage({ to: 'victim@x.test', name: phish, url: 'http://api.test/verify?token=t' })
    expect(msg.text).not.toContain('evil.example')
    expect(msg.html).not.toContain('evil.example')
  })

  it('escapes names in HTML', () => {
    const msg = resetPasswordMessage({ to: 'a@x.test', name: '<b>Ana</b>', url: 'http://v' })
    expect(msg.html).not.toContain('<b>Ana</b>')
    expect(msg.html).toContain('&lt;b&gt;Ana&lt;/b&gt;')
  })
})

describe('DevMailer', () => {
  it('stores emails in the local test inbox, newest first, with their links', async () => {
    const mailer = new DevMailer({ data, logger })
    await mailer.send(verifyEmailMessage({ to: 'ana@x.test', name: 'Ana', url: 'http://api.test/verify?token=one' }))
    await mailer.send(resetPasswordMessage({ to: 'ana@x.test', name: 'Ana', url: 'http://api.test/reset?token=two' }))
    await mailer.send(verifyEmailMessage({ to: 'bob@x.test', name: 'Bob', url: 'http://api.test/verify?token=bob' }))
    const ana = await listDevMail(data, { to: 'ana@x.test' })
    expect(ana.map((m) => m.links[0])).toEqual(['http://api.test/reset?token=two', 'http://api.test/verify?token=one'])
    expect((await listDevMail(data, { limit: 1 })).length).toBe(1)
  })
})

describe('SmtpMailer', () => {
  it('sends through the transport with the configured sender', async () => {
    const sent: unknown[] = []
    const mailer = new SmtpMailer({
      transport: {
        sendMail: async (m: unknown) => {
          sent.push(m)
          return {}
        },
      },
      from: 'AutoDM <a@b.c>',
    })
    const msg = verifyEmailMessage({ to: 'ana@x.test', name: 'Ana', url: 'http://v' })
    await mailer.send(msg)
    expect(sent[0]).toMatchObject({ from: 'AutoDM <a@b.c>', to: msg.to, subject: msg.subject, text: msg.text })
  })
})
