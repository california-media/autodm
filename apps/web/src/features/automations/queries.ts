import { automationDetailSchema, automationListSchema, automationRunListSchema } from '@autodm/shared'
import { queryOptions } from '@tanstack/react-query'
import { apiFetch } from '../../lib/api.ts'

export const automationsKey = (slug: string) => ['workspace', slug, 'automations'] as const

export const automationListQuery = (slug: string) =>
  queryOptions({ queryKey: automationsKey(slug), queryFn: () => apiFetch(`/v1/w/${slug}/automations`, automationListSchema) })

export const automationQuery = (slug: string, id: string) =>
  queryOptions({ queryKey: [...automationsKey(slug), id], queryFn: () => apiFetch(`/v1/w/${slug}/automations/${id}`, automationDetailSchema) })

export const automationRunsQuery = (slug: string, id: string) =>
  queryOptions({
    queryKey: [...automationsKey(slug), id, 'runs'],
    queryFn: () => apiFetch(`/v1/w/${slug}/automations/${id}/runs`, automationRunListSchema),
  })
