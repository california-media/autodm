import {
  accountListSchema,
  auditPageSchema,
  authConfigSchema,
  overviewSchema,
  providerCatalogSchema,
  workspaceListSchema,
  workspaceSchema,
} from '@autodm/shared'
import { queryOptions } from '@tanstack/react-query'
import { apiFetch } from './api.ts'

function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4))
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('')
}

/** Business name → web-address-safe slug (3–40 chars). The server still guarantees uniqueness. */
export function slugify(name: string): string {
  let slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  if (slug.length === 0) return `workspace-${randomSuffix()}`
  if (slug.length < 3) slug = `${slug}-${randomSuffix()}`
  return slug
}

export const authConfigQuery = queryOptions({
  queryKey: ['auth-config'],
  queryFn: () => apiFetch('/v1/auth-config', authConfigSchema),
  staleTime: Infinity,
})

export const workspacesQuery = queryOptions({
  queryKey: ['workspaces'],
  queryFn: () => apiFetch('/v1/workspaces', workspaceListSchema),
})

export const workspaceQuery = (slug: string) =>
  queryOptions({ queryKey: ['workspace', slug], queryFn: () => apiFetch(`/v1/w/${slug}`, workspaceSchema) })

export const overviewQuery = (slug: string) =>
  queryOptions({ queryKey: ['workspace', slug, 'overview'], queryFn: () => apiFetch(`/v1/w/${slug}/overview`, overviewSchema) })

export const accountsQuery = (slug: string) =>
  queryOptions({ queryKey: ['workspace', slug, 'accounts'], queryFn: () => apiFetch(`/v1/w/${slug}/accounts`, accountListSchema) })

export const providersQuery = (slug: string) =>
  queryOptions({
    queryKey: ['workspace', slug, 'providers'],
    queryFn: () => apiFetch(`/v1/w/${slug}/providers`, providerCatalogSchema),
    staleTime: 5 * 60_000,
  })

export const auditQuery = (slug: string, before?: string) =>
  queryOptions({
    queryKey: ['workspace', slug, 'audit', before ?? null],
    queryFn: () => apiFetch(`/v1/w/${slug}/audit${before ? `?before=${before}` : ''}`, auditPageSchema),
  })
