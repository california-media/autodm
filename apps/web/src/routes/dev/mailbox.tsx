import { useQuery } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { ExternalLink, Inbox, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Button } from '../../components/ui/button.tsx'
import { apiFetch } from '../../lib/api.ts'
import { formatDateTime } from '../../lib/format.ts'

const mailboxSchema = z.object({
  messages: z.array(z.object({ to: z.string(), subject: z.string(), links: z.array(z.string()), createdAt: z.string() })),
})

/** Local test inbox: emails AutoDM "sent" while running on this computer (dev builds only). */
export const Route = createFileRoute('/dev/mailbox')({
  validateSearch: (search: Record<string, unknown>): { to?: string } =>
    typeof search.to === 'string' ? { to: search.to } : {},
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound()
  },
  component: DevMailboxPage,
})

function DevMailboxPage() {
  const { t } = useTranslation()
  const { to } = Route.useSearch()
  const mail = useQuery({
    queryKey: ['dev-mailbox', to ?? null],
    queryFn: () => apiFetch(`/v1/dev/mailbox${to ? `?to=${encodeURIComponent(to)}` : ''}`, mailboxSchema),
    refetchInterval: 3000,
  })

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('devMailbox.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('devMailbox.subtitle')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void mail.refetch()}>
          <RefreshCw aria-hidden />
          {t('devMailbox.refresh')}
        </Button>
      </div>
      <ul className="mt-8 grid gap-3">
        {mail.data?.messages.length === 0 ? (
          <li className="flex items-center gap-3 rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
            <Inbox className="size-5" aria-hidden />
            {t('devMailbox.empty')}
          </li>
        ) : null}
        {mail.data?.messages.map((m) => (
          <li key={`${m.createdAt}-${m.subject}`} className="rounded-xl border bg-card p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium">{m.subject}</p>
              <time className="text-xs text-muted-foreground" dateTime={m.createdAt}>
                {formatDateTime(m.createdAt)}
              </time>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('devMailbox.to')}: {m.to}
            </p>
            {m.links.map((link) => (
              <a
                key={link}
                href={link}
                className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                {t('devMailbox.open')}
                <ExternalLink className="size-3.5" aria-hidden />
              </a>
            ))}
          </li>
        ))}
      </ul>
    </main>
  )
}
