import type { Workspace } from '@autodm/shared'
import { Menu } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '../../components/ui/sheet.tsx'
import { SidebarNav } from './SidebarNav.tsx'
import { TrialBanner, TrialPill } from './Trial.tsx'
import { UserMenu } from './UserMenu.tsx'
import { WorkspaceMark, WorkspaceSwitcher } from './WorkspaceSwitcher.tsx'

function SidebarBody({ workspace, onNavigate }: { workspace: Workspace; onNavigate?: () => void }) {
  return (
    <div className="flex h-full min-w-0 flex-col gap-5 px-3 py-4">
      <WorkspaceSwitcher workspace={workspace} />
      <div className="flex-1 overflow-y-auto">
        <SidebarNav slug={workspace.slug} {...(onNavigate ? { onNavigate } : {})} />
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
        {workspace.billing ? <TrialPill trial={workspace.trial} /> : null}
        <UserMenu />
      </div>
    </div>
  )
}

/** Signed-in frame: fixed sidebar on desktop, top bar + slide-in menu on phones. */
export function AppShell({ workspace, children }: { workspace: Workspace; children: ReactNode }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh min-w-0 overflow-hidden border-e bg-muted/50 md:block">
        <SidebarBody workspace={workspace} />
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/90 px-4 backdrop-blur md:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t('shell.openMenu')}>
              <Menu aria-hidden />
            </Button>
          </SheetTrigger>
          <SheetContent closeLabel={t('common.close')} className="bg-muted">
            <SheetTitle className="sr-only">{t('nav.label')}</SheetTitle>
            <SidebarBody workspace={workspace} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <WorkspaceMark name={workspace.name} />
        <span className="truncate text-sm font-semibold">{workspace.name}</span>
      </header>

      <main className="min-w-0 px-5 py-8 sm:px-8 lg:px-12 lg:py-10">
        <div className="mx-auto max-w-5xl">
          {workspace.billing ? <TrialBanner trial={workspace.trial} /> : null}
          {children}
        </div>
      </main>
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.025em]">{title}</h1>
        {subtitle ? <p className="mt-1.5 text-[0.9375rem] text-muted-foreground">{subtitle}</p> : null}
      </div>
      {actions}
    </div>
  )
}
