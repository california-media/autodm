import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { parseSignedRequest } from './signed-request.ts'

const SECRET = 'app-secret-123'
const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

function sign(payload: Record<string, unknown>, secret = SECRET): string {
  const body = b64url(JSON.stringify(payload))
  const sig = b64url(createHmac('sha256', secret).update(body).digest())
  return `${sig}.${body}`
}

describe('parseSignedRequest', () => {
  it('accepts a request signed with the app secret', () => {
    const parsed = parseSignedRequest(sign({ algorithm: 'HMAC-SHA256', user_id: '17841400000000001', issued_at: 1 }), SECRET)
    expect(parsed).toMatchObject({ user_id: '17841400000000001', algorithm: 'HMAC-SHA256' })
  })

  it('rejects a tampered payload, a wrong secret, a wrong algorithm and garbage', () => {
    const good = sign({ algorithm: 'HMAC-SHA256', user_id: '1' })
    const [sig] = good.split('.')
    expect(parseSignedRequest(`${sig}.${b64url(JSON.stringify({ algorithm: 'HMAC-SHA256', user_id: '2' }))}`, SECRET)).toBeNull()
    expect(parseSignedRequest(sign({ algorithm: 'HMAC-SHA256', user_id: '1' }, 'other'), SECRET)).toBeNull()
    expect(parseSignedRequest(sign({ algorithm: 'MD5', user_id: '1' }), SECRET)).toBeNull()
    expect(parseSignedRequest(sign({ algorithm: 'HMAC-SHA256' }), SECRET)).toBeNull()
    for (const junk of ['', 'abc', 'a.b.c', '.', 'x.'] ) expect(parseSignedRequest(junk, SECRET)).toBeNull()
  })
})
