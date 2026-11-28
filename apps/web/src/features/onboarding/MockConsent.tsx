import { Check, FlaskConical } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '../../components/ui/alert.tsx'
import { Button } from '../../components/ui/button.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { API_BASE_URL } from '../../lib/api.ts'
import { goTo } from '../../lib/navigate.ts'

const USERNAME = /^[a-z0-9._]{3,30}$/

/** Only AutoDM's own callback may receive the code (no open redirects through this page). */
function isOwnCallback(redirectUri: string): boolean {
  return redirectUri === `${API_BASE_URL}/v1/oauth/mock/callback`
}

function withParams(base: string, params: Record<string, string>): string {
  return `${base}?${new URLSearchParams(params).toString()}`
}

/** Stand-in for Instagram's consent screen, used with the practice account. */
export function MockConsent({ state, redirectUri }: { state: string; redirectUri: string }) {
  const { t } = useTranslation()
  const [username, setUsername] = useState('demo.creator')
  const [error, setError] = useState<string | null>(null)
  const permissions = t('mockConsent.permissions', { returnObjects: true }) as string[]

  if (!state || !isOwnCallback(redirectUri)) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="text-foreground">{t('mockConsent.invalidLink')}</AlertDescription>
      </Alert>
    )
  }

  const allow = (e: FormEvent) => {
    e.preventDefault()
    if (!USERNAME.test(username)) return setError(t('mockConsent.usernameInvalid'))
    goTo(withParams(redirectUri, { code: `mock_${username}`, state }))
  }

  return (
    <form onSubmit={allow} noValidate className="grid gap-6">
      <Alert variant="info">
        <FlaskConical aria-hidden />
        <AlertDescription className="text-foreground">{t('mockConsent.banner')}</AlertDescription>
      </Alert>
      <FormField label={t('mockConsent.username')} hint={t('mockConsent.usernameHint')} error={error ?? undefined}>
        <Input value={username} onChange={(e) => setUsername(e.target.value.trim())} autoCapitalize="none" spellCheck={false} />
      </FormField>
      <div>
        <p className="text-sm font-medium">{t('mockConsent.permissionsTitle')}</p>
        <ul className="mt-3 grid gap-2">
          {permissions.map((p) => (
            <li key={p} className="flex items-start gap-2 text-sm text-muted-foreground">
              <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              {p}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex gap-3">
        <Button type="button" variant="outline" className="flex-1" onClick={() => goTo(withParams(redirectUri, { error: 'access_denied', state }))}>
          {t('mockConsent.cancel')}
        </Button>
        <Button type="submit" className="flex-1">
          {t('mockConsent.allow')}
        </Button>
      </div>
    </form>
  )
}
