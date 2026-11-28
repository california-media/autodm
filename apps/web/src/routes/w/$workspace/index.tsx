import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { AtSign, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { SetupChecklist } from '../../../features/overview/SetupChecklist.tsx'
import { PageHeader } from '../../../features/shell/AppShell.tsx'
import { sessionQuery } from '../../../lib/session.ts'
import { overviewQuery, workspaceQuery } from '../../../lib/workspace.ts'

export const Route = createFileRoute('/w/$workspace/')({
  component: OverviewPage,
})

function greetingKey(hour: number): 'morning' | 'afternoon' | 'evening' {
  if (hour < 12) return 'morning'
  if (hour < 18) return 'afternoon'
  return 'evening'
}

function OverviewPage() {
  const { t } = useTranslation()
  const { workspace: slug } = Route.useParams()
  const { data: workspace } = useSuspenseQuery(workspaceQuery(slug))
  const session = useQuery(sessionQuery)
  const overview = useQuery(overviewQuery(slug))
  const firstName = session.data?.user.name.split(' ')[0] ?? ''

  return (
    <>
      <PageHeader
        title={t(`overview.greeting.${greetingKey(new Date().getHours())}`, { name: firstName })}
        subtitle={t('overview.subtitle', { workspace: workspace.name })}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        {overview.data ? (
          <SetupChecklist slug={slug} checklist={overview.data.checklist} />
        ) : (
          <Skeleton className="h-[26rem] rounded-xl" />
        )}
        <section aria-labelledby="accounts-card" className="rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-lg bg-accent text-primary">
              <AtSign className="size-4" aria-hidden />
            </span>
            <h2 id="accounts-card" className="font-semibold tracking-tight">
              {t('overview.accounts.title')}
            </h2>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            {overview.data
              ? overview.data.accounts > 0
                ? t('overview.accounts.count', { count: overview.data.accounts })
                : t('overview.accounts.none')
              : ' '}
          </p>
          <Link
            to="/w/$workspace/accounts"
            params={{ workspace: slug }}
            className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            {t('overview.accounts.manage')}
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden />
          </Link>
        </section>
      </div>
    </>
  )
}
