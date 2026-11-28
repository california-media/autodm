import type { Trial } from '@autodm/shared'
import { Clock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '../../components/ui/alert.tsx'
import { trialLabel } from '../../lib/format.ts'

const TRIAL_DAYS = 14

export function TrialPill({ trial }: { trial: Trial }) {
  const { t } = useTranslation()
  const used = Math.min(1, Math.max(0, 1 - trial.daysLeft / TRIAL_DAYS))
  return (
    <div className="rounded-lg border bg-card px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-xs font-medium">
        <Clock className="size-3.5 text-muted-foreground" aria-hidden />
        {trialLabel(trial, t)}
      </p>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className={trial.active ? 'h-full rounded-full bg-primary' : 'h-full rounded-full bg-destructive'}
          style={{ width: `${Math.max(4, used * 100)}%` }}
        />
      </div>
    </div>
  )
}

/** Shown when the trial is about to end (≤ 3 days) or has ended. */
export function TrialBanner({ trial }: { trial: Trial }) {
  const { t } = useTranslation()
  if (trial.active && trial.daysLeft > 3) return null
  const message = !trial.active
    ? t('shell.trialEnded')
    : trial.daysLeft <= 1
      ? t('shell.trialEndingOne')
      : t('shell.trialEnding', { count: trial.daysLeft })
  return (
    <Alert variant={trial.active ? 'info' : 'destructive'} className="mb-6">
      <Clock aria-hidden />
      <AlertDescription className="text-foreground">
        {message} <span className="text-muted-foreground">{t('shell.trialAction')}</span>
      </AlertDescription>
    </Alert>
  )
}
