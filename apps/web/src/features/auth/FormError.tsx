import { CircleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { Alert, AlertDescription } from '../../components/ui/alert.tsx'

export function FormError({ message, action }: { message: string | null; action?: ReactNode }) {
  if (!message) return null
  return (
    <Alert variant="destructive">
      <CircleAlert aria-hidden />
      <AlertDescription className="text-foreground">
        {message}
        {action ? <div className="mt-2">{action}</div> : null}
      </AlertDescription>
    </Alert>
  )
}
