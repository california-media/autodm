import { createHmac, timingSafeEqual } from 'node:crypto'

/** `sha256=<hex HMAC-SHA256(key, rawBody)>`, the format Meta uses in X-Hub-Signature-256. */
export function hubSignature(key: string | Buffer, rawBody: string): string {
  return `sha256=${createHmac('sha256', key).update(rawBody, 'utf8').digest('hex')}`
}

export function verifyHubSignature(key: string | Buffer, rawBody: string, header: string | null): boolean {
  if (!header) return false
  const expected = Buffer.from(hubSignature(key, rawBody))
  const given = Buffer.from(header)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
