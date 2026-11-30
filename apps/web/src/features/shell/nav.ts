import {
  AtSign,
  BookOpen,
  Bot,
  ChartLine,
  CreditCard,
  Inbox,
  LayoutDashboard,
  Settings,
  Users,
  UsersRound,
  Workflow,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type NavKey =
  | 'overview'
  | 'automations'
  | 'aiAgent'
  | 'inbox'
  | 'contacts'
  | 'analytics'
  | 'accounts'
  | 'knowledge'
  | 'team'
  | 'billing'
  | 'settings'

export type LiveRoute = '/w/$workspace' | '/w/$workspace/automations' | '/w/$workspace/accounts' | '/w/$workspace/settings'

export interface NavItem {
  key: NavKey
  icon: LucideIcon
  /** Present when the section is built; absent sections show a "Soon" badge. */
  to?: LiveRoute
}

/** Sidebar sections in spec order (§12), grouped: daily work · sources · workspace admin. */
export const NAV_GROUPS: NavItem[][] = [
  [
    { key: 'overview', icon: LayoutDashboard, to: '/w/$workspace' },
    { key: 'automations', icon: Workflow, to: '/w/$workspace/automations' },
    { key: 'aiAgent', icon: Bot },
    { key: 'inbox', icon: Inbox },
    { key: 'contacts', icon: Users },
    { key: 'analytics', icon: ChartLine },
  ],
  [
    { key: 'accounts', icon: AtSign, to: '/w/$workspace/accounts' },
    { key: 'knowledge', icon: BookOpen },
  ],
  [
    { key: 'team', icon: UsersRound },
    { key: 'billing', icon: CreditCard },
    { key: 'settings', icon: Settings, to: '/w/$workspace/settings' },
  ],
]
