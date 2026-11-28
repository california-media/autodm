import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/cn.ts'
import { NAV_GROUPS } from './nav.ts'

const itemBase = 'flex h-9 items-center gap-3 rounded-md px-2.5 text-sm transition-colors [&>svg]:size-[1.0625rem] [&>svg]:shrink-0'

export function SidebarNav({ slug, onNavigate }: { slug: string; onNavigate?: () => void }) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t('nav.label')} className="grid gap-4">
      {NAV_GROUPS.map((group, i) => (
        <ul key={i} className="grid gap-0.5">
          {group.map(({ key, icon: Icon, to }) => (
            <li key={key}>
              {to ? (
                <Link
                  to={to}
                  params={{ workspace: slug }}
                  activeOptions={{ exact: to === '/w/$workspace' }}
                  onClick={onNavigate}
                  className={cn(
                    itemBase,
                    'font-medium text-muted-foreground hover:bg-card hover:text-foreground data-[status=active]:bg-card data-[status=active]:text-foreground data-[status=active]:shadow-xs data-[status=active]:ring-1 data-[status=active]:ring-border',
                  )}
                >
                  <Icon aria-hidden />
                  {t(`nav.${key}`)}
                </Link>
              ) : (
                <span aria-disabled="true" title={t('common.soonHint')} className={cn(itemBase, 'cursor-default text-muted-foreground/70')}>
                  <Icon aria-hidden />
                  <span className="flex-1">{t(`nav.${key}`)}</span>
                  <span className="rounded-full bg-muted px-1.5 py-px text-[0.6875rem] font-medium text-muted-foreground">
                    {t('common.soon')}
                  </span>
                </span>
              )}
            </li>
          ))}
        </ul>
      ))}
    </nav>
  )
}
