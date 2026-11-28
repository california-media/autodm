import { createHmac, timingSafeEqual } from 'node:crypto'

export interface SignedRequest {
  user_id: string
  algorithm: 'HMAC-SHA256'
  issued_at?: number
}

/**
 * Meta's `signed_request` (deauthorize and data-deletion callbacks): `<sig>.<payload>`, both
 * base64url; `sig` is HMAC-SHA256 of the encoded payload with the app secret. Returns null if anything is off.
 */
export function parseSignedRequest(signedRequest: string, appSecret: string): SignedRequest | null {
  const parts = signedRequest.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  const [encodedSig, encodedPayload] = parts as [string, string]
  const expected = createHmac('sha256', appSecret).update(encodedPayload).digest()
  const given = Buffer.from(encodedSig, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as Record<string, unknown>
    if (payload.algorithm !== 'HMAC-SHA256' || typeof payload.user_id !== 'string' || !payload.user_id) return null
    return {
      user_id: payload.user_id,
      algorithm: 'HMAC-SHA256',
      ...(typeof payload.issued_at === 'number' ? { issued_at: payload.issued_at } : {}),
    }
  } catch {
    return null
  }
}
