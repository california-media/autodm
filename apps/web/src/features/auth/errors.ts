import type { TFunction } from 'i18next'

export interface AuthError {
  status?: number
  code?: string | undefined
  message?: string | undefined
}

/** Better Auth error → plain-language message. Unknown errors get the generic message. */
export function authErrorMessage(error: AuthError | null | undefined, t: TFunction): string {
  const code = error?.code ?? ''
  if (error?.status === 429) return t('auth.errors.tooMany')
  if (code === 'INVALID_EMAIL_OR_PASSWORD' || code === 'INVALID_PASSWORD' || code === 'USER_NOT_FOUND') {
    return t('auth.errors.invalidCredentials')
  }
  if (code === 'EMAIL_NOT_VERIFIED') return t('auth.errors.notVerified')
  if (code.startsWith('USER_ALREADY_EXISTS')) return t('auth.errors.emailTaken')
  if (code === 'PASSWORD_TOO_SHORT') return t('auth.errors.passwordTooShort')
  if (code === 'INVALID_TOKEN') return t('auth.errors.resetExpired')
  if (code.includes('CODE') || code.includes('OTP') || code.includes('TOTP')) return t('auth.errors.codeInvalid')
  return t('common.errorGeneric')
}
