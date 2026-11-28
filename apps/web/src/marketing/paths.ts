/** Pages prerendered to static HTML for Hostinger (no JavaScript). */
export const MARKETING_PATHS = ['/', '/privacy', '/terms', '/data-deletion'] as const

export type MarketingPath = (typeof MARKETING_PATHS)[number]

export function isMarketingPath(pathname: string): pathname is MarketingPath {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return (MARKETING_PATHS as readonly string[]).includes(normalized)
}
