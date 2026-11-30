import type { AutomationStatus } from '@autodm/shared'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../components/ui/badge.tsx'

const VARIANT = { active: 'success', paused: 'warning', draft: 'outline', archived: 'outline' } as const

export function StatusBadge({ status }: { status: AutomationStatus }) {
  const { t } = useTranslation()
  return (
    <Badge variant={VARIANT[status]} className="gap-1.5">
      {status === 'active' ? <span className="size-1.5 rounded-full bg-current" aria-hidden /> : null}
      {t(`automations.status.${status}`)}
    </Badge>
  )
}
