import { runRetriedSchema } from '@autodm/shared'
import type { AutomationRun } from '@autodm/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Check, CircleSlash, Clock, Hand, RotateCw, UserCheck, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../components/ui/badge.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Skeleton } from '../../components/ui/skeleton.tsx'
import { apiFetch } from '../../lib/api.ts'
import { formatDateTime } from '../../lib/format.ts'
import { automationRunsQuery } from './queries.ts'
import { reasonText, runHeadline, stepSentence } from './sentences.ts'

const STATUS_VARIANT = { completed: 'success', running: 'default', waiting: 'outline', failed: 'destructive', skipped: 'warning', cancelled: 'outline' } as const

function StepIcon({ step }: { step: AutomationRun['log'][number] }) {
  const cls = 'mt-0.5 size-3.5 shrink-0'
  if (step.status === 'sent') return <Check className={`${cls} text-success`} aria-hidden />
  if (step.status === 'skipped_policy') return <CircleSlash className={`${cls} text-muted-foreground`} aria-hidden />
  if (step.status === 'failed') return <X className={`${cls} text-destructive`} aria-hidden />
  if (step.status === 'waiting') return <Clock className={`${cls} text-muted-foreground`} aria-hidden />
  if (step.status === 'tapped') return <Hand className={`${cls} text-primary`} aria-hidden />
  if (step.kind === 'follow_check') return <UserCheck className={`${cls} text-primary`} aria-hidden />
  return <Check className={`${cls} text-muted-foreground`} aria-hidden />
}

/** The newest runs, each told as a short story: who commented, then one plain sentence per step. */
export function RunLog({
  slug,
  automationId,
  practiceAccountId,
  titleHidden,
  canManage = false,
}: {
  slug: string
  automationId: string
  practiceAccountId?: string | undefined
  /** Managers can send a failed run again (for example after switching Instagram messages back on). */
  canManage?: boolean
  /** When a tab already names the section. */
  titleHidden?: boolean
}) {
  const { t } = useTranslation()
  const runsQuery = automationRunsQuery(slug, automationId)
  const runs = useQuery({ ...runsQuery, refetchInterval: 4000, refetchIntervalInBackground: false })
  const queryClient = useQueryClient()
  const retry = useMutation({
    mutationFn: (runId: string) => apiFetch(`/v1/w/${slug}/automations/${automationId}/runs/${runId}/retry`, runRetriedSchema, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: runsQuery.queryKey }),
  })
  return (
    <section aria-labelledby="runs-title" className="grid gap-4">
      <h2 id="runs-title" className={titleHidden ? 'sr-only' : 'font-semibold tracking-tight'}>
        {t('automations.runs.title')}
      </h2>
      {!runs.data ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : runs.data.runs.length === 0 ? (
        <div className="grid justify-items-start gap-3 rounded-xl border border-dashed p-6">
          <p className="text-sm text-muted-foreground">{t('automations.runs.empty')}</p>
          {practiceAccountId ? (
            <Link
              to="/w/$workspace/accounts/$accountId"
              params={{ workspace: slug, accountId: practiceAccountId }}
              className="text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {t('automations.runs.practice')}
            </Link>
          ) : null}
        </div>
      ) : (
        <ol className="divide-y rounded-xl border bg-card">
          {runs.data.runs.map((run) => (
            <li key={run.id} className="grid gap-2.5 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 text-[0.9375rem] font-medium break-words">{runHeadline(t, run)}</p>
                <div className="flex items-center gap-2">
                  {canManage && run.canRetry ? (
                    <Button variant="outline" size="sm" loading={retry.isPending && retry.variables === run.id} disabled={retry.isPending} onClick={() => retry.mutate(run.id)}>
                      <RotateCw aria-hidden />
                      {t('automations.runs.retry')}
                    </Button>
                  ) : null}
                  <Badge variant={STATUS_VARIANT[run.status]}>{t(`automations.runs.status.${run.status}`)}</Badge>
                  <time className="text-xs text-muted-foreground" dateTime={run.createdAt}>
                    {formatDateTime(run.createdAt)}
                  </time>
                </div>
              </div>
              <ol className="grid gap-1.5 border-s ps-4">
                {run.log.map((step, i) => (
                  // Steps are an append-only list; position is their identity.
                  <li key={`${step.nodeId}-${i}`} className="flex gap-2 text-sm leading-snug text-muted-foreground">
                    <StepIcon step={step} />
                    <span className="min-w-0 break-words">{stepSentence(t, step)}</span>
                  </li>
                ))}
                {run.error ? (
                  <li className="flex gap-2 text-sm leading-snug text-foreground">
                    <X className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden />
                    <span className="min-w-0 break-words">{t('automations.runs.steps.stopped', { reason: reasonText(t, run.error) })}</span>
                  </li>
                ) : null}
              </ol>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
