import type { QueryClient } from '@tanstack/react-query'

/** Public, user-independent data that survives sign-in/out. */
const KEEP = new Set(['auth-config'])

/**
 * Call on every sign-in and sign-out: drops everything cached for the previous person
 * (workspaces, accounts, session) so a shared browser tab can never show their data.
 */
export function resetClientState(queryClient: QueryClient): void {
  queryClient.removeQueries({ predicate: (q) => !KEEP.has(String(q.queryKey[0])) })
}
