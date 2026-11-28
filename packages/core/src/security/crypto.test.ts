import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { decryptSecret, encryptSecret, parseKeyring } from './crypto.ts'
import { randomToken } from './random.ts'

const b64 = (n: number) => randomBytes(n).toString('base64')
const flip = (s: string) => {
  const buf = Buffer.from(s, 'base64')
  buf[0] = (buf[0] ?? 0) ^ 1
  return buf.toString('base64')
}

describe('token encryption', () => {
  const ring = parseKeyring(`k2:${b64(32)},k1:${b64(32)}`)

  it('uses the first key as the active key', () => {
    expect(ring.active.id).toBe('k2')
    expect([...ring.byId.keys()]).toEqual(['k2', 'k1'])
  })

  it('round-trips without leaking the plaintext', () => {
    const enc = encryptSecret('IGQV-secret', ring)
    expect(enc.keyId).toBe('k2')
    expect(JSON.stringify(enc)).not.toContain('IGQV-secret')
    expect(decryptSecret(enc, ring)).toBe('IGQV-secret')
  })

  it('uses a fresh IV every time', () => {
    expect(encryptSecret('x', ring).iv).not.toBe(encryptSecret('x', ring).iv)
  })

  it('detects tampering and unknown keys', () => {
    const enc = encryptSecret('IGQV-secret', ring)
    expect(() => decryptSecret({ ...enc, tag: flip(enc.tag) }, ring)).toThrow()
    expect(() => decryptSecret({ ...enc, ciphertext: flip(enc.ciphertext) }, ring)).toThrow()
    expect(() => decryptSecret({ ...enc, keyId: 'gone' }, ring)).toThrow('Unknown encryption key')
  })

  it('still decrypts with a retired key after rotation', () => {
    const k1 = b64(32)
    const old = encryptSecret('legacy', parseKeyring(`k1:${k1}`))
    expect(decryptSecret(old, parseKeyring(`k2:${b64(32)},k1:${k1}`))).toBe('legacy')
  })

  it('rejects short keys', () => {
    expect(() => parseKeyring('k1:c2hvcnQ=')).toThrow()
  })
})

describe('randomToken', () => {
  it('is url-safe and unique', () => {
    const a = randomToken()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(randomToken()).not.toBe(a)
  })
})
