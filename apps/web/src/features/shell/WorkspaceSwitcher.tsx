import type { Workspace } from '@autodm/shared'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { Check, ChevronsUpDown, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx'
import { workspacesQuery } from '../../lib/workspace.ts'

export function WorkspaceMark({ name, className = 'size-7 text-xs' }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-md bg-primary font-semibold text-primary-foreground ${className}`}>
      {name.trim().charAt(0).toUpperCase() || 'W'}
    </span>
  )
}

export function WorkspaceSwitcher({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation()
  const router = useRouter()
  const list = useQuery(workspacesQuery)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-card data-[state=open]:bg-card"
        aria-label={t('shell.switchWorkspace')}
      >
        <WorkspaceMark name={workspace.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{workspace.name}</span>
          <span className="block text-xs text-muted-foreground">{t(`roles.${workspace.role}`)}</span>
        </span>
        <ChevronsUpDown className="size-4 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{t('shell.workspaces')}</p>
        {list.data?.workspaces.map((w) => (
          <DropdownMenuItem
            key={w.id}
            onSelect={() => void router.navigate({ to: '/w/$workspace', params: { workspace: w.slug } })}
          >
            <WorkspaceMark name={w.name} className="size-5 text-[0.625rem]" />
            <span className="flex-1 truncate">{w.name}</span>
            {w.slug === workspace.slug ? <Check className="text-foreground" aria-hidden /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void router.navigate({ href: '/welcome?new=1' })}>
          <Plus aria-hidden />
          {t('shell.newWorkspace')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
