import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Copy, Download, ShieldCheck } from 'lucide-react'
import QRCode from 'qrcode'
import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../components/ui/badge.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/ui/dialog.tsx'
import { FormField } from '../../components/ui/form-field.tsx'
import { Input } from '../../components/ui/input.tsx'
import { PasswordInput } from '../../components/ui/password-input.tsx'
import { authClient } from '../../lib/auth-client.ts'
import { sessionQuery } from '../../lib/session.ts'
import { authErrorMessage } from '../auth/errors.ts'
import { FormError } from '../auth/FormError.tsx'

function Section({ title, body, aside, children }: { title: string; body: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-5 rounded-xl border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold tracking-tight">{title}</h2>
          <p className="mt-1 max-w-lg text-sm text-muted-foreground">{body}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

function ChangePassword() {
  const { t } = useTranslation()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setDone(false)
    if (next.length < 10) return setError(t('auth.errors.passwordTooShort'))
    setBusy(true)
    const { error: err } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true })
    setBusy(false)
    if (err) return setError(authErrorMessage(err, t))
    setCurrent('')
    setNext('')
    setDone(true)
  }

  return (
    <Section title={t('settings.security.password.title')} body={t('settings.security.password.body')}>
      <form onSubmit={(e) => void submit(e)} noValidate className="grid max-w-md gap-4">
        <FormField label={t('settings.security.password.current')}>
          <PasswordInput autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </FormField>
        <FormField label={t('settings.security.password.new')} hint={t('auth.hints.password')}>
          <PasswordInput autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </FormField>
        <FormError message={error} />
        <div className="flex items-center gap-4">
          <Button type="submit" loading={busy} disabled={!current || !next}>
            {t('settings.security.password.submit')}
          </Button>
          {done ? (
            <span role="status" className="flex items-center gap-1.5 text-sm text-success">
              <CheckCircle2 className="size-4" aria-hidden />
              {t('settings.security.password.done')}
            </span>
          ) : null}
        </div>
      </form>
    </Section>
  )
}

type Step = { kind: 'password' } | { kind: 'scan'; qr: string; secret: string; backupCodes: string[] } | { kind: 'backup'; codes: string[] }

/** Turn two-step sign-in (TOTP) on or off. Both directions require the current password. */
export function TwoFactorSettings({ enabled, onChanged }: { enabled: boolean; onChanged: () => void }) {
  const { t } = useTranslation()
  const [step, setStep] = useState<Step | null>(null)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const reset = () => {
    setStep(null)
    setPassword('')
    setCode('')
    setError(null)
    setCopied(false)
  }

  const confirmPassword = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    if (enabled) {
      const { error: err } = await authClient.twoFactor.disable({ password })
      setBusy(false)
      if (err) return setError(authErrorMessage(err, t))
      reset()
      return onChanged()
    }
    const { data, error: err } = await authClient.twoFactor.enable({ password })
    setBusy(false)
    // AutoDM only uses authenticator-app (TOTP) codes, never the email-code method.
    if (err || !data || !('totpURI' in data)) return setError(authErrorMessage(err, t))
    const secret = new URL(data.totpURI).searchParams.get('secret') ?? ''
    setStep({ kind: 'scan', qr: await QRCode.toDataURL(data.totpURI, { margin: 1, width: 192 }), secret, backupCodes: data.backupCodes })
  }

  const verify = async (e: FormEvent) => {
    e.preventDefault()
    if (step?.kind !== 'scan') return
    setError(null)
    setBusy(true)
    const { error: err } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s+/g, '') })
    setBusy(false)
    if (err) return setError(authErrorMessage({ ...err, code: err.code ?? 'INVALID_CODE' }, t))
    setStep({ kind: 'backup', codes: step.backupCodes })
  }

  const codesText = step?.kind === 'backup' ? step.codes.join('\n') : ''

  return (
    <Section
      title={t('settings.security.twoFactor.title')}
      body={t('settings.security.twoFactor.body')}
      aside={<Badge variant={enabled ? 'success' : 'outline'}>{enabled ? t('settings.security.twoFactor.on') : t('settings.security.twoFactor.off')}</Badge>}
    >
      <div>
        <Button variant={enabled ? 'outline' : 'default'} onClick={() => setStep({ kind: 'password' })}>
          <ShieldCheck aria-hidden />
          {enabled ? t('settings.security.twoFactor.disable') : t('settings.security.twoFactor.enable')}
        </Button>
      </div>

      <Dialog open={step !== null} onOpenChange={(o) => !o && step?.kind !== 'backup' && reset()}>
        <DialogContent closeLabel={t('common.close')}>
          <DialogHeader>
            <DialogTitle>{step?.kind === 'backup' ? t('settings.security.twoFactor.backupTitle') : t('settings.security.twoFactor.title')}</DialogTitle>
            {step?.kind === 'backup' ? <DialogDescription>{t('settings.security.twoFactor.backupBody')}</DialogDescription> : null}
            {step?.kind === 'scan' ? <DialogDescription>{t('settings.security.twoFactor.scan')}</DialogDescription> : null}
          </DialogHeader>

          {step?.kind === 'password' ? (
            <form onSubmit={(e) => void confirmPassword(e)} className="grid gap-4">
              <FormField label={t('settings.security.twoFactor.password')}>
                <PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
              </FormField>
              <FormError message={error} />
              <Button type="submit" loading={busy} disabled={!password}>
                {t('settings.security.twoFactor.continue')}
              </Button>
            </form>
          ) : null}

          {step?.kind === 'scan' ? (
            <form onSubmit={(e) => void verify(e)} className="grid gap-4">
              <img src={step.qr} alt={t('settings.security.twoFactor.scan')} className="size-48 justify-self-center rounded-lg border bg-white p-2" />
              <p className="text-xs text-muted-foreground">
                {t('settings.security.twoFactor.manual')}{' '}
                <code className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground select-all">{step.secret}</code>
              </p>
              <FormField label={t('auth.fields.code')}>
                <Input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="tracking-[0.3em] tabular-nums" />
              </FormField>
              <FormError message={error} />
              <Button type="submit" loading={busy} disabled={code.trim().length < 6}>
                {t('settings.security.twoFactor.verify')}
              </Button>
            </form>
          ) : null}

          {step?.kind === 'backup' ? (
            <div className="grid gap-4">
              <ul className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-4 font-medium tabular-nums">
                {step.codes.map((c) => (
                  <li key={c} className="text-sm">
                    {c}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void navigator.clipboard?.writeText(codesText).then(() => setCopied(true))}
                >
                  <Copy aria-hidden />
                  {copied ? t('settings.security.twoFactor.copied') : t('settings.security.twoFactor.copy')}
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(codesText)}`} download="autodm-backup-codes.txt">
                    <Download aria-hidden />
                    {t('settings.security.twoFactor.download')}
                  </a>
                </Button>
              </div>
              <Button
                onClick={() => {
                  reset()
                  onChanged()
                }}
              >
                {t('settings.security.twoFactor.done')}
              </Button>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </Section>
  )
}

export function SecuritySettings() {
  const queryClient = useQueryClient()
  const session = useQuery(sessionQuery)
  return (
    <div className="grid gap-6">
      <ChangePassword />
      <TwoFactorSettings
        enabled={session.data?.user.twoFactorEnabled ?? false}
        onChanged={() => void queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey })}
      />
    </div>
  )
}
