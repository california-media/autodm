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

const statusSchema = z.object({ code: z.string(), status: z.literal('completed') })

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
        <p className="flex items-center gap-2 font-medium">
          <CheckCircle2 className="size-5 text-success" aria-hidden />
          Your data has been deleted from AutoDM.
        </p>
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
