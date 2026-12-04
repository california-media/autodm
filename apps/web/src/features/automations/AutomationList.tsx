import type { AutomationSummary } from '@autodm/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { MessageSquareReply, MoreHorizontal, Pause, Play, Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Button, buttonVariants } from '../../components/ui/button.tsx'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog.tsx'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu.tsx'
import { Skeleton } from '../../components/ui/skeleton.tsx'
import { apiFetch } from '../../lib/api.ts'
import { automationListQuery, automationsKey } from './queries.ts'
import { triggerSentence } from './sentences.ts'
import { StatusBadge } from './StatusBadge.tsx'

const noContent = z.undefined()

function useAction(slug: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'pause' | 'resume' | 'duplicate' | 'delete' }) =>
      action === 'delete'
        ? apiFetch(`/v1/w/${slug}/automations/${id}`, noContent, { method: 'DELETE' })
        : apiFetch(`/v1/w/${slug}/automations/${id}/${action}`, z.unknown(), { method: 'POST' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: automationsKey(slug) }),
  })
}

function Row({ slug, item, canManage, onDelete }: { slug: string; item: AutomationSummary; canManage: boolean; onDelete: () => void }) {
  const { t } = useTranslation()
  const act = useAction(slug)
  const busy = act.isPending
  return (
    <li className="group relative flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4 transition-colors hover:bg-muted/40">
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/w/$workspace/automations/$automationId"
            params={{ workspace: slug, automationId: item.id }}
            className="truncate font-semibold after:absolute after:inset-0 focus-visible:outline-none"
          >
            {item.name}
          </Link>
          <StatusBadge status={item.status} />
          {item.hasUnpublishedChanges ? <span className="text-xs text-muted-foreground">{t('automations.unpublished')}</span> : null}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{triggerSentence(t, item.trigger)}</p>
      </div>
      <p className="text-sm text-muted-foreground">{item.account ? `@${item.account.username}` : t('automations.accountMissing')}</p>
      <p className="w-20 text-sm tabular-nums text-muted-foreground">{t('automations.runCount', { count: item.stats.runs })}</p>
      {canManage ? (
        <div className="relative z-10 flex items-center gap-1">
          {item.status === 'active' ? (
            <Button variant="ghost" size="sm" loading={busy && act.variables?.id === item.id && act.variables.action === 'pause'} disabled={busy} onClick={() => act.mutate({ id: item.id, action: 'pause' })}>
              <Pause aria-hidden />
              {t('automations.actions.pause')}
            </Button>
          ) : item.status === 'paused' ? (
            <Button variant="ghost" size="sm" loading={busy && act.variables?.id === item.id && act.variables.action === 'resume'} disabled={busy} onClick={() => act.mutate({ id: item.id, action: 'resume' })}>
              <Play aria-hidden />
              {t('automations.actions.resume')}
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={t('automations.actions.more', { name: item.name })}>
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => act.mutate({ id: item.id, action: 'duplicate' })}>{t('automations.actions.duplicate')}</DropdownMenuItem>
              <DropdownMenuItem className="text-destructive" onSelect={onDelete}>
                {t('automations.actions.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}
    </li>
  )
}

export function AutomationList({ slug, canManage }: { slug: string; canManage: boolean }) {
  const { t } = useTranslation()
  const list = useQuery(automationListQuery(slug))
  const act = useAction(slug)
  const [deleting, setDeleting] = useState<AutomationSummary | null>(null)

  if (!list.data) return <Skeleton className="h-48 rounded-xl" />
  const items = list.data.automations

  if (items.length === 0) {
    return (
      <div className="grid justify-items-start gap-4 rounded-xl border border-dashed p-8 sm:p-10">
        <span className="grid size-11 place-items-center rounded-xl bg-accent text-primary">
          <MessageSquareReply className="size-5" aria-hidden />
        </span>
        <div className="max-w-md">
          <h2 className="text-lg font-semibold tracking-tight">{t('automations.empty.title')}</h2>
          <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-muted-foreground">{t('automations.empty.body')}</p>
        </div>
        {canManage ? (
          <Link to="/w/$workspace/automations/new" params={{ workspace: slug }} className={buttonVariants()}>
            <Plus aria-hidden />
            {t('automations.empty.cta')}
          </Link>
        ) : null}
      </div>
    )
  }

  return (
    <>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {items.map((item) => (
          <Row key={item.id} slug={slug} item={item} canManage={canManage} onDelete={() => setDeleting(item)} />
        ))}
      </ul>
      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent closeLabel={t('common.close')}>
          <DialogHeader>
            <DialogTitle>{t('automations.deleteDialog.title', { name: deleting?.name ?? '' })}</DialogTitle>
            <DialogDescription>{t('automations.deleteDialog.body')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t('common.cancel')}</Button>
            </DialogClose>
            <Button
              variant="destructive"
              loading={act.isPending && act.variables?.action === 'delete'}
              disabled={act.isPending}
              onClick={() => {
                if (deleting) act.mutate({ id: deleting.id, action: 'delete' }, { onSuccess: () => setDeleting(null) })
              }}
            >
              {t('automations.deleteDialog.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
