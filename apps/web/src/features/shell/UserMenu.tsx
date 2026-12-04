import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { LogOut, Monitor, Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Avatar } from '../../components/ui/avatar.tsx'
import { Spinner } from '../../components/ui/loading.tsx'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu.tsx'
import { authClient } from '../../lib/auth-client.ts'
import { resetClientState } from '../../lib/client-state.ts'
import { sessionQuery } from '../../lib/session.ts'
import type { ThemePreference } from '../../theme/theme.ts'
import { useTheme } from '../../theme/ThemeProvider.tsx'

const THEMES = [
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
  { value: 'system', icon: Monitor },
] as const

export function UserMenu() {
  const { t } = useTranslation()
  const router = useRouter()
  const queryClient = useQueryClient()
  const session = useQuery(sessionQuery)
  const { preference, setPreference } = useTheme()
  const user = session.data?.user

  const [signingOut, setSigningOut] = useState(false)
  const signOut = async () => {
    setSigningOut(true)
    try {
      await authClient.signOut()
      resetClientState(queryClient)
      await router.navigate({ to: '/sign-in' })
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-card data-[state=open]:bg-card"
        aria-label={t('shell.account')}
      >
        <Avatar name={user?.name ?? '?'} className="size-7" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{user?.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{user?.email}</span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-60">
        <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{t('shell.theme')}</p>
        <DropdownMenuRadioGroup value={preference} onValueChange={(v) => setPreference(v as ThemePreference)}>
          {THEMES.map(({ value, icon: Icon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <Icon aria-hidden />
              {t(`theme.${value}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {/* Stay open while signing out so the spinner shows that it's working. */}
        <DropdownMenuItem
          disabled={signingOut}
          aria-busy={signingOut || undefined}
          onSelect={(e) => {
            e.preventDefault()
            void signOut()
          }}
        >
          {signingOut ? <Spinner /> : <LogOut aria-hidden />}
          {t('shell.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
