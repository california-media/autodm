import type { ConnectedAccount } from '@autodm/shared'
import { Check, ChevronDown } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Avatar } from '../../components/ui/avatar.tsx'
import { Badge } from '../../components/ui/badge.tsx'
import { Button, buttonVariants } from '../../components/ui/button.tsx'
import { formatDate } from '../../lib/format.ts'

const STATUS_VARIANT = { active: 'success', expired: 'warning', revoked: 'destructive', error: 'destructive' } as const

export function AccountCard({
  slug,
  account,
  canManage,
  onDisconnect,
  onReconnect,
}: {
  slug: string
  account: ConnectedAccount
  canManage: boolean
  onDisconnect: () => void
  onReconnect?: () => void
}) {
  const needsReconnect = account.status === 'expired' || account.status === 'revoked'
  const { t } = useTranslation()
  return (
    <li className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-4 p-5">
        <Avatar name={account.username} src={account.avatarUrl} className="size-11" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate font-semibold">@{account.username}</p>
            <Badge variant={STATUS_VARIANT[account.status]}>{t(`accounts.status.${account.status}`)}</Badge>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {account.provider === 'mock' ? t('accountDetail.platform.mock') : account.displayName} ·{' '}
            {t('accounts.connectedOn', { date: formatDate(account.connectedAt) })}
          </p>
        </div>
        <Link
          to="/w/$workspace/accounts/$accountId"
          params={{ workspace: slug, accountId: account.id }}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          {t('accountDetail.open')}
        </Link>
        {canManage ? (
          <div className="flex gap-2">
            {needsReconnect && onReconnect ? (
              <Button size="sm" onClick={onReconnect}>
                {t('accounts.reconnect')}
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={onDisconnect}>
              {t('accounts.disconnect')}
            </Button>
          </div>
        ) : null}
      </div>
      {needsReconnect ? <p className="-mt-2 px-5 pb-4 text-sm text-muted-foreground">{t('accounts.expiredHint')}</p> : null}
      <details className="group border-t">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
          {t('accounts.canDo')}
        </summary>
        <ul className="grid gap-2 px-5 pb-5 sm:grid-cols-2">
          {account.capabilities.map((cap) => (
            <li key={cap} className="flex items-start gap-2 text-sm">
              <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              {t(`capabilities.${cap}`)}
            </li>
          ))}
        </ul>
      </details>
    </li>
  )
}
