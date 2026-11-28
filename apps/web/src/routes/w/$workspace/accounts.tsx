import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Alert, AlertDescription } from '../../../components/ui/alert.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { PageHeader } from '../../../features/shell/AppShell.tsx'
import { accountsQuery } from '../../../lib/workspace.ts'

export const Route = createFileRoute('/w/$workspace/accounts')({
  component: AccountsPage,
})

function AccountsPage() {
  const { t } = useTranslation()
  const { workspace: slug } = Route.useParams()
  const accounts = useQuery(accountsQuery(slug))
  return (
    <>
      <PageHeader title={t('accounts.title')} subtitle={t('accounts.subtitle')} />
      {accounts.isPending ? <Skeleton className="h-32 rounded-xl" /> : null}
      {accounts.isError ? (
        <Alert variant="destructive">
          <AlertDescription className="text-foreground">{t('accounts.loadError')}</AlertDescription>
        </Alert>
      ) : null}
    </>
  )
}
