import { resubscribeResultSchema } from '@autodm/shared'
import type { AccountHealth as Health } from '@autodm/shared'
import { useMutation } from '@tanstack/react-query'
import { CircleAlert, CircleCheck, CircleDashed, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { apiFetch } from '../../lib/api.ts'
import { formatDate, formatDateTime } from '../../lib/format.ts'

const KNOWN_PROBLEMS = new Set(['access_expired', 'not_approved', 'token_invalid', 'rate_limited', 'signup_failed'])

/** Are comments actually arriving? Never a bare tick: either evidence, or what to check. */
export function AccountHealth({
  slug,
  accountId,
  health,
  practice,
  canManage,
  onChanged,
}: {
  slug: string
  accountId: string
  health: Health
  practice: boolean
  canManage: boolean
  onChanged: () => void
}) {
  const { t } = useTranslation()
  const retry = useMutation({
    mutationFn: () => apiFetch(`/v1/w/${slug}/accounts/${accountId}/resubscribe`, resubscribeResultSchema, { method: 'POST' }),
    onSuccess: onChanged,
  })
  const problemText = health.problem
    ? KNOWN_PROBLEMS.has(health.problem)
      ? t(`accountDetail.health.problems.${health.problem as 'not_approved'}`)
      : t('accountDetail.health.problems.other', { code: health.problem })
    : null

  return (
    <section aria-labelledby="health-title" className="grid gap-3 rounded-xl border bg-card p-5">
      <h2 id="health-title" className="sr-only">
        {t('accountDetail.health.title')}
      </h2>
      {health.receiving === 'yes' ? (
        <div className="flex items-start gap-3">
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
          <div>
            <p className="font-medium">{t('accountDetail.health.yes')}</p>
            {health.lastCommentAt ? (
              <p className="mt-0.5 text-sm text-muted-foreground">{t('accountDetail.health.lastComment', { time: formatDateTime(health.lastCommentAt) })}</p>
            ) : null}
          </div>
        </div>
      ) : health.receiving === 'not_yet' ? (
        <div className="flex items-start gap-3">
          <CircleDashed className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="grid gap-2">
            <p className="font-medium">{t('accountDetail.health.notYet.title')}</p>
            {practice ? (
              <p className="text-sm text-muted-foreground">{t('accountDetail.health.notYet.practice')}</p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">{t('accountDetail.health.notYet.body')}</p>
                <ul className="grid list-disc gap-1 ps-5 text-sm text-muted-foreground">
                  <li>{t('accountDetail.health.notYet.checks.live')}</li>
                  <li>{t('accountDetail.health.notYet.checks.field')}</li>
                  <li>{t('accountDetail.health.notYet.checks.public')}</li>
                  <li>{t('accountDetail.health.notYet.checks.tester')}</li>
                </ul>
                {/* AutoDM never managed to ask Instagram for comments: let the owner ask again. */}
                {canManage && health.signup === 'unknown' ? (
                  <Button variant="outline" size="sm" className="justify-self-start" disabled={retry.isPending} onClick={() => retry.mutate()}>
                    <RefreshCw aria-hidden />
                    {t('accountDetail.health.retry')}
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3">
          <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
          <div className="grid gap-2">
            <p className="font-medium">{t('accountDetail.health.problem')}</p>
            {problemText ? <p className="text-sm text-muted-foreground">{problemText}</p> : null}
            {canManage && health.signup === 'failed' ? (
              <Button variant="outline" size="sm" className="justify-self-start" disabled={retry.isPending} onClick={() => retry.mutate()}>
                <RefreshCw aria-hidden />
                {t('accountDetail.health.retry')}
              </Button>
            ) : null}
            {retry.data?.signup === 'ok' ? <p className="text-sm text-success">{t('accountDetail.health.retried')}</p> : null}
          </div>
        </div>
      )}
      {health.accessExpiresAt && !practice ? (
        <p className="border-t pt-3 text-xs text-muted-foreground">{t('accountDetail.health.accessUntil', { date: formatDate(health.accessExpiresAt) })}</p>
      ) : null}
    </section>
  )
}
