/**
 * Meta error → stable, plain reason code. Sources: Messenger/Instagram "Common Error Codes"
 * (developers.facebook.com/docs/messenger-platform/error-codes) and the Graph API error docs.
 * Verify during the live test: "already replied" has no documented code, so it is matched by message.
 */
export interface GraphError {
  code?: number
  error_subcode?: number
  message?: string
  type?: string
  /** Meta's request id: quote it to Meta support. */
  fbtrace_id?: string
}

export interface Classified {
  providerCode: string
  retryable: boolean
}

// 80002 / 80006: Instagram / messaging business-use-case limits.
const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80002, 80006])
// 1200: "Temporary send message failure".
const TEMPORARY_CODES = new Set([1, 2, 341, 1200])
const PERMISSION_CODES = new Set([3, 10, 200])
const OUTSIDE_WINDOW_SUBCODE = 2534022
const NO_USER_SUBCODES = new Set([2534014, 1545041, 2001545041])
const ALREADY_REPLIED = /already\b.*\b(replied|sent|reply)/i

export function classifyGraphError(error: GraphError, httpStatus: number): Classified {
  const { code, error_subcode: subcode, message = '' } = error
  if (code === 190) return { providerCode: 'token_invalid', retryable: false }
  if (code !== undefined && RATE_LIMIT_CODES.has(code)) return { providerCode: 'rate_limited', retryable: true }
  if (subcode === OUTSIDE_WINDOW_SUBCODE) return { providerCode: 'outside_window', retryable: false }
  if (code === 551 || (subcode !== undefined && NO_USER_SUBCODES.has(subcode))) return { providerCode: 'user_unavailable', retryable: false }
  if (code === 368) return { providerCode: 'policy_block', retryable: false }
  // Documented codes first; the message match only decides among what's left.
  if (ALREADY_REPLIED.test(message)) return { providerCode: 'already_replied', retryable: false }
  // The account itself switched off "Allow access to messages" in Instagram's settings.
  if (/disabled access to Instagram Direct Messaging/i.test(message)) return { providerCode: 'messages_access_off', retryable: false }
  if (code !== undefined && PERMISSION_CODES.has(code)) return { providerCode: 'not_approved', retryable: false }
  if ((code !== undefined && TEMPORARY_CODES.has(code)) || httpStatus === 429 || httpStatus >= 500) {
    return { providerCode: httpStatus === 429 ? 'rate_limited' : 'temporary', retryable: true }
  }
  return { providerCode: code !== undefined ? `graph_${code}` : `http_${httpStatus}`, retryable: false }
}
