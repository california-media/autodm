import { createFileRoute } from '@tanstack/react-router'
import { DataDeletionPage } from '../../marketing/pages/DataDeletionPage.tsx'

export const Route = createFileRoute('/data-deletion/')({ component: DataDeletionPage })
