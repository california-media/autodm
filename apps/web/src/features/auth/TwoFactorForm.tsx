import { useState } from 'react'
import type { FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { authClient } from '../../lib/auth-client.ts'
import { authErrorMessage } from './errors.ts'
import { FormError } from './FormError.tsx'

export function TwoFactorForm({ onVerified }: { onVerified: () => void }) {
  const { t } = useTranslation()
  const [backup, setBackup] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const trimmed = code.replace(/\s+/g, '')
    const { error: err } = backup
      ? await authClient.twoFactor.verifyBackupCode({ code: trimmed })
      : await authClient.twoFactor.verifyTotp({ code: trimmed })
    setBusy(false)
    if (err) return setError(authErrorMessage({ ...err, code: err.code ?? 'INVALID_CODE' }, t))
    onVerified()
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-5">
      <FormField label={backup ? t('auth.fields.backupCode') : t('auth.fields.code')} hint={backup ? undefined : t('auth.hints.code')}>
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="one-time-code"
          inputMode={backup ? 'text' : 'numeric'}
          className="font-medium tracking-[0.3em] tabular-nums"
          maxLength={backup ? 24 : 6}
          autoFocus
        />
      </FormField>
      <FormError message={error} />
      <Button type="submit" size="lg" className="w-full" disabled={busy || code.trim().length < (backup ? 6 : 6)}>
        {t('auth.twoFactor.submit')}
      </Button>
      <Button type="button" variant="link" onClick={() => setBackup((b) => !b)}>
        {backup ? t('auth.twoFactor.useApp') : t('auth.twoFactor.useBackup')}
      </Button>
    </form>
  )
}
