import type { ConnectResult, ConnectedAccount } from '@autodm/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AtSign, CheckCircle2, CircleAlert, Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Alert, AlertDescription } from '../../components/ui/alert.tsx'
import { Button } from '../../components/ui/button.tsx'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog.tsx'
import { Skeleton } from '../../components/ui/skeleton.tsx'
import { apiFetch } from '../../lib/api.ts'
import { goTo } from '../../lib/navigate.ts'
import { connectStartResponseSchema } from '@autodm/shared'
import { accountsQuery, providersQuery } from '../../lib/workspace.ts'
import { ProviderList } from '../onboarding/ConnectStep.tsx'
import { AccountCard } from './AccountCard.tsx'
import { connectRequestBody } from './connect-request.ts'

export function ConnectResultAlert({ result }: { result: ConnectResult | undefined }) {
  const { t } = useTranslation()
  if (!result) return null
  const ok = result === 'connected'
  return (
    <Alert variant={ok ? 'success' : result === 'cancelled' ? 'default' : 'destructive'} className="mb-6">
      {ok ? <CheckCircle2 aria-hidden /> : <CircleAlert aria-hidden />}
      <AlertDescription className="text-foreground">{t(`accounts.result.${result}`)}</AlertDescription>
    </Alert>
  )
}

function AddAccountDialog({ slug, open, onOpenChange }: { slug: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation()
  const providers = useQuery({ ...providersQuery(slug), enabled: open })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('accounts.addTitle')}</DialogTitle>
          <DialogDescription>{t('accounts.addBody')}</DialogDescription>
        </DialogHeader>
        {providers.data ? <ProviderList slug={slug} providers={providers.data.providers} /> : <Skeleton className="h-40 rounded-lg" />}
      </DialogContent>
    </Dialog>
  )
}

export function AccountsPanel({ slug, canManage }: { slug: string; canManage: boolean }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const accounts = useQuery(accountsQuery(slug))
  const [adding, setAdding] = useState(false)
  const [target, setTarget] = useState<ConnectedAccount | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const reconnect = useMutation({
    mutationFn: (account: ConnectedAccount) =>
      apiFetch(`/v1/w/${slug}/accounts/connect`, connectStartResponseSchema, {
        method: 'POST',
        // Reconnect with the login the account was connected with (Instagram has two).
        body: connectRequestBody(account.provider, window.location.search, account.login ?? undefined),
      }),
    onSuccess: ({ url }) => goTo(url),
  })

  const disconnect = useMutation({
    mutationFn: (account: ConnectedAccount) =>
      apiFetch(`/v1/w/${slug}/accounts/${account.id}`, z.undefined(), { method: 'DELETE' }),
    onSuccess: async (_data, account) => {
      setTarget(null)
      setNotice(t('accounts.disconnected', { username: account.username }))
      await queryClient.invalidateQueries({ queryKey: ['workspace', slug] })
    },
  })

  return (
    <div className="grid gap-6">
      {canManage ? (
        <div className="flex justify-end">
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            {t('accounts.add')}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('accounts.readOnly')}</p>
      )}

      {notice ? (
        <Alert role="status">
          <CheckCircle2 aria-hidden />
          <AlertDescription className="text-foreground">{notice}</AlertDescription>
        </Alert>
      ) : null}

      {accounts.isPending ? <Skeleton className="h-28 rounded-xl" /> : null}
      {accounts.isError ? (
        <Alert variant="destructive">
          <AlertDescription className="text-foreground">{t('accounts.loadError')}</AlertDescription>
        </Alert>
      ) : null}

      {accounts.data?.accounts.length === 0 ? (
        <div className="grid justify-items-center gap-3 rounded-xl border border-dashed px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-accent text-primary">
            <AtSign className="size-5" aria-hidden />
          </span>
          <h2 className="font-semibold">{t('accounts.emptyTitle')}</h2>
          <p className="max-w-sm text-sm text-muted-foreground">{t('accounts.empty')}</p>
          {canManage ? (
            <Button className="mt-2" onClick={() => setAdding(true)}>
              {t('accounts.add')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {accounts.data && accounts.data.accounts.length > 0 ? (
        <ul className="grid gap-3">
          {accounts.data.accounts.map((a) => (
            <AccountCard
              key={a.id}
              slug={slug}
              account={a}
              canManage={canManage}
              onDisconnect={() => setTarget(a)}
              onReconnect={() => reconnect.mutate(a)}
            />
          ))}
        </ul>
      ) : null}

      {canManage ? <AddAccountDialog slug={slug} open={adding} onOpenChange={setAdding} /> : null}

      <Dialog open={target !== null} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent closeLabel={t('common.close')}>
          <DialogHeader>
            <DialogTitle>{t('accounts.disconnectTitle', { username: target?.username ?? '' })}</DialogTitle>
            <DialogDescription>{t('accounts.disconnectBody')}</DialogDescription>
          </DialogHeader>
          {disconnect.isError ? (
            <Alert variant="destructive">
              <AlertDescription className="text-foreground">{t('common.errorGeneric')}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t('common.cancel')}</Button>
            </DialogClose>
            <Button
              variant="destructive"
              loading={disconnect.isPending}
              onClick={() => target && disconnect.mutate(target)}
            >
              {t('accounts.disconnectConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
