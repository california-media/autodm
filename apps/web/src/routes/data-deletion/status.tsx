import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { CheckCircle2, CircleHelp } from 'lucide-react'
import { z } from 'zod'
import { apiFetch } from '../../lib/api.ts'
import { LegalLayout } from '../../marketing/LegalLayout.tsx'

/** Where Instagram's data-deletion confirmation links point. */
export const Route = createFileRoute('/data-deletion/status')({
  validateSearch: (search: Record<string, unknown>): { code?: string } =>
    typeof search.code === 'string' ? { code: search.code } : {},
  component: DeletionStatusPage,
})

const statusSchema = z.object({ code: z.string(), status: z.enum(['completed', 'not_found']) })

/** "completed" only when AutoDM actually held and deleted data; never claimed otherwise. */
export function DeletionStatusMessage({ status }: { status: 'completed' | 'not_found' }) {
  return status === 'completed' ? (
    <p className="flex items-center gap-2 font-medium">
      <CheckCircle2 className="size-5 text-success" aria-hidden />
      Your data has been deleted from AutoDM.
    </p>
  ) : (
    <p className="flex items-center gap-2">
      <CircleHelp className="size-5 text-muted-foreground" aria-hidden />
      AutoDM had no data linked to this request, so there was nothing to delete. If you think that&apos;s wrong, contact us.
    </p>
  )
}

function DeletionStatusPage() {
  const { code } = Route.useSearch()
  const status = useQuery({
    queryKey: ['deletion-status', code],
    queryFn: () => apiFetch(`/meta/data-deletion/${encodeURIComponent(code ?? '')}`, statusSchema),
    enabled: Boolean(code),
    retry: false,
  })
  return (
    <LegalLayout title="Data deletion status" intro={code ? `Confirmation code: ${code}` : 'No confirmation code was given.'}>
      {status.data ? (
        <DeletionStatusMessage status={status.data.status} />
      ) : status.isError || !code ? (
        <p className="flex items-center gap-2">
          <CircleHelp className="size-5 text-muted-foreground" aria-hidden />
          We couldn&apos;t find this request. Check the code, or contact us.
        </p>
      ) : (
        <p className="text-muted-foreground">Checking…</p>
      )}
    </LegalLayout>
  )
}
