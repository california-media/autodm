/** Pages prerendered to static HTML for Hostinger. Phase 2 adds /pricing, /privacy, /terms, /data-deletion. */
export const MARKETING_PATHS = ['/'] as const

export type MarketingPath = (typeof MARKETING_PATHS)[number]

export function isMarketingPath(pathname: string): pathname is MarketingPath {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return (MARKETING_PATHS as readonly string[]).includes(normalized)
}
