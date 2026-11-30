import type { Overview } from '@autodm/shared'
import { Link } from '@tanstack/react-router'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { buttonVariants } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'

type Checklist = Overview['checklist']

const STEPS = [
  { key: 'connect', done: (c: Checklist) => c.accountConnected, to: '/w/$workspace/accounts' },
  { key: 'create', done: (c: Checklist) => c.automationCreated, to: '/w/$workspace/automations/new' },
  { key: 'test', done: (c: Checklist) => c.automationTested, to: '/w/$workspace/automations' },
  { key: 'activate', done: (c: Checklist) => c.automationActive, to: '/w/$workspace/automations' },
] as const

/** The four steps from the spec's overview: connect → create → test → activate. */
export function SetupChecklist({ slug, checklist }: { slug: string; checklist: Checklist }) {
  const { t } = useTranslation()
  const doneCount = STEPS.filter((s) => s.done(checklist)).length

  return (
    <section aria-labelledby="setup-title" className="rounded-xl border bg-card">
      <div className="flex items-center justify-between gap-4 border-b px-6 py-5">
        <h2 id="setup-title" className="font-semibold tracking-tight">
          {t('overview.setup.title')}
        </h2>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground">
            {t('overview.setup.progress', { done: doneCount, total: STEPS.length })}
          </span>
          <span className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-muted sm:block" aria-hidden>
            <span className="block h-full rounded-full bg-success" style={{ width: `${(doneCount / STEPS.length) * 100}%` }} />
          </span>
        </div>
      </div>
      <ol className="divide-y">
        {STEPS.map((step, i) => {
          const done = step.done(checklist)
          // A step is ready once the one before it is done; later steps wait quietly.
          const ready = !done && (i === 0 || STEPS[i - 1]?.done(checklist) === true)
          return (
            <li key={step.key} className="flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-5 sm:flex-nowrap sm:px-6">
              <span
                aria-hidden
                className={cn(
                  'mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-[0.8125rem] font-semibold',
                  done ? 'bg-success text-white' : ready ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                {done ? <Check className="size-4" strokeWidth={3} /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className={cn('font-medium', !ready && !done && 'text-muted-foreground')}>
                  {t(`overview.setup.steps.${step.key}.title`)}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t(`overview.setup.steps.${step.key}.body`)}</p>
              </div>
              <div className="shrink-0 basis-full ps-11 sm:basis-auto sm:self-center sm:ps-0">
                {done ? (
                  <span className="text-sm font-medium text-success">{t('overview.setup.done')}</span>
                ) : ready ? (
                  <Link to={step.to} params={{ workspace: slug }} className={buttonVariants({ size: 'sm' })}>
                    {t(`overview.setup.steps.${step.key}.action`)}
                  </Link>
                ) : null}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
