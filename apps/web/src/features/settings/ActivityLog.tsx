import type { AuditEntry } from '@autodm/shared'
import { useInfiniteQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { Skeleton } from '../../components/ui/skeleton.tsx'
import { auditPageSchema } from '@autodm/shared'
import { apiFetch } from '../../lib/api.ts'
import { formatDateTime } from '../../lib/format.ts'

function useSentence() {
  const { t } = useTranslation()
  return (e: AuditEntry) => {
    const actor = e.actor.name ?? (e.actor.id ? t('settings.activity.someone') : t('settings.activity.system'))
    const username = typeof e.meta.username === 'string' ? e.meta.username : ''
    const name = typeof e.meta.name === 'string' ? e.meta.name : ''
    return t(`settings.activity.actions.${e.action}`, { actor, username, name })
  }
}

export function ActivityLog({ slug }: { slug: string }) {
  const { t } = useTranslation()
  const sentence = useSentence()
  const log = useInfiniteQuery({
    queryKey: ['workspace', slug, 'audit'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      apiFetch(`/v1/w/${slug}/audit${pageParam ? `?before=${pageParam}` : ''}`, auditPageSchema),
    getNextPageParam: (last) => last.nextBefore,
  })
  const items = log.data?.pages.flatMap((p) => p.items) ?? []

  return (
    <section className="grid gap-5">
      <div>
        <h2 className="font-semibold tracking-tight">{t('settings.activity.title')}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t('settings.activity.body')}</p>
      </div>
      {log.isPending ? <Skeleton className="h-40 rounded-xl" /> : null}
      {log.data && items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <History className="size-4" aria-hidden />
          {t('settings.activity.empty')}
        </p>
      ) : null}
      {items.length > 0 ? (
        <ol className="divide-y rounded-xl border bg-card">
          {items.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3.5">
              <span className="text-sm">{sentence(e)}</span>
              <time className="text-xs text-muted-foreground tabular-nums" dateTime={e.createdAt}>
                {formatDateTime(e.createdAt)}
              </time>
            </li>
          ))}
        </ol>
      ) : null}
      {log.hasNextPage ? (
        <Button variant="outline" className="justify-self-start" disabled={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>
          {t('settings.activity.loadMore')}
        </Button>
      ) : null}
    </section>
  )
}
