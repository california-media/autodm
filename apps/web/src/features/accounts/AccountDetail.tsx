import { accountDetailSchema } from '@autodm/shared'
import type { AccountDetail as Detail } from '@autodm/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronLeft, MessageCircle, RefreshCw, Send } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Avatar } from '../../components/ui/avatar.tsx'
import { Badge } from '../../components/ui/badge.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Skeleton } from '../../components/ui/skeleton.tsx'
import { apiFetch } from '../../lib/api.ts'
import { formatDateTime } from '../../lib/format.ts'
import { PostTile } from './PostTile.tsx'
import { PracticeComposer } from './PracticeComposer.tsx'

export const accountDetailQuery = (slug: string, accountId: string) => ({
  queryKey: ['workspace', slug, 'account', accountId],
  queryFn: () => apiFetch(`/v1/w/${slug}/accounts/${accountId}`, accountDetailSchema),
})

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold tracking-tight">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Comments({ detail }: { detail: Detail }) {
  const { t } = useTranslation()
  const captionOf = (postId: string | null) => detail.posts.find((p) => p.providerPostId === postId)?.caption ?? postId ?? ''
  if (detail.comments.length === 0) {
    return <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">{t('accountDetail.comments.empty')}</p>
  }
  return (
    <ol className="divide-y rounded-xl border bg-card">
      {detail.comments.map((c) => (
        <li key={c.id} className="flex gap-3 px-4 py-3.5">
          <Avatar name={c.author.username ?? '?'} className="size-8" />
          <div className="min-w-0 flex-1">
            <p className="text-sm">
              <span className="font-semibold">@{c.author.username ?? '—'}</span>{' '}
              {c.isOwn ? <Badge variant="outline" className="ms-1 align-middle">{t('accountDetail.comments.you')}</Badge> : null}
            </p>
            <p className="mt-0.5 text-[0.9375rem] leading-snug break-words">{c.text}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatDateTime(c.createdAt)} · {t('accountDetail.comments.on', { post: captionOf(c.postId) })}
            </p>
          </div>
        </li>
      ))}
    </ol>
  )
}

function Outbox({ detail }: { detail: Detail }) {
  const { t } = useTranslation()
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-5">
      <div className="flex items-center gap-2">
        <Send className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="font-semibold tracking-tight">{t('accountDetail.outbox.title')}</h2>
      </div>
      <p className="text-sm text-muted-foreground">{t('accountDetail.outbox.body')}</p>
      {detail.outbox.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('accountDetail.outbox.empty')}</p>
      ) : (
        <ol className="grid gap-2">
          {detail.outbox.map((o) => (
            <li key={o.id} className="rounded-lg bg-muted px-3 py-2.5 text-sm">
              <span className="text-xs font-medium text-muted-foreground">{t(`accountDetail.outbox.kinds.${o.kind}`)}</span>
              <p className="mt-0.5 leading-snug">{o.text}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export function AccountDetail({ slug, accountId, canManage }: { slug: string; accountId: string; canManage: boolean }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const detail = useQuery({ ...accountDetailQuery(slug, accountId), refetchInterval: 4000, refetchIntervalInBackground: false })
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['workspace', slug, 'account', accountId] })
  const sync = useMutation({
    mutationFn: () => apiFetch(`/v1/w/${slug}/accounts/${accountId}/posts/sync`, z.object({ synced: z.number() }), { method: 'POST' }),
    onSuccess: refresh,
  })

  if (!detail.data) return <Skeleton className="h-96 rounded-xl" />
  const d = detail.data

  return (
    <div className="grid gap-8">
      <div>
        <Link
          to="/w/$workspace/accounts"
          params={{ workspace: slug }}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t('accountDetail.back')}
        </Link>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Avatar name={d.account.username} src={d.account.avatarUrl} className="size-14 text-lg" />
          <div>
            <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.025em]">@{d.account.username}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{d.practice ? 'Test Instagram' : 'Instagram'}</p>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-8">
          <Section
            title={t('accountDetail.posts.title')}
            aside={
              canManage ? (
                <Button variant="ghost" size="sm" disabled={sync.isPending} onClick={() => sync.mutate()}>
                  <RefreshCw aria-hidden />
                  {t('accountDetail.refreshPosts')}
                </Button>
              ) : null
            }
          >
            {d.posts.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('accountDetail.posts.empty')}</p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {d.posts.map((p) => (
                  <PostTile key={p.id} post={p} />
                ))}
              </ul>
            )}
          </Section>
          <Section title={t('accountDetail.comments.title')} aside={<MessageCircle className="size-4 text-muted-foreground" aria-hidden />}>
            <Comments detail={d} />
          </Section>
        </div>
        {d.practice ? (
          <div className="grid gap-6">
            <PracticeComposer slug={slug} accountId={accountId} posts={d.posts} onSent={refresh} />
            <Outbox detail={d} />
          </div>
        ) : null}
      </div>
    </div>
  )
}
