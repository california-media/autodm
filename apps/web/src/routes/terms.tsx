import { createFileRoute } from '@tanstack/react-router'
import { TermsPage } from '../marketing/pages/TermsPage.tsx'

export const Route = createFileRoute('/terms')({ component: TermsPage })
