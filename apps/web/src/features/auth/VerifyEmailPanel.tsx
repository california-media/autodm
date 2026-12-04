import { MailCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { authClient } from '../../lib/auth-client.ts'

const COOLDOWN = 60

export function VerifyEmailPanel({ email, devInbox }: { email: string | undefined; devInbox: boolean }) {
  const { t } = useTranslation()
  const [cooldown, setCooldown] = useState(COOLDOWN)
  const [resent, setResent] = useState(false)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (cooldown <= 0) return
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(id)
  }, [cooldown])

  const resend = async () => {
    if (!email) return
    setSending(true)
    try {
      await authClient.sendVerificationEmail({ email, callbackURL: `${window.location.origin}/welcome` })
    } finally {
      setSending(false)
    }
    setResent(true)
    setCooldown(COOLDOWN)
  }

  return (
    <div className="grid gap-6">
      <div className="grid size-12 place-items-center rounded-full bg-accent text-primary">
        <MailCheck className="size-6" aria-hidden />
      </div>
      <p className="text-[0.9375rem] leading-relaxed">
        {email ? t('auth.verify.body', { email }) : t('auth.verify.bodyNoEmail')}
      </p>
      {email ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" loading={sending} disabled={cooldown > 0} onClick={() => void resend()}>
            {cooldown > 0 ? t('auth.verify.resendIn', { seconds: cooldown }) : t('auth.verify.resend')}
          </Button>
          {resent ? <span className="text-sm text-muted-foreground">{t('auth.verify.resent')}</span> : null}
        </div>
      ) : null}
      {devInbox ? (
        <div className="rounded-lg border border-dashed p-4 text-sm">
          <p className="text-muted-foreground">{t('auth.verify.devHint')}</p>
          <a
            href={`/dev/mailbox${email ? `?to=${encodeURIComponent(email)}` : ''}`}
            className="mt-2 inline-block font-medium text-primary hover:underline"
          >
            {t('auth.verify.devInbox')}
          </a>
        </div>
      ) : null}
    </div>
  )
}
