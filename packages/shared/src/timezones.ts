let cache: ReadonlySet<string> | undefined

/** IANA time zones this runtime lists (for pickers), plus UTC. Lists differ between engines. */
export function timeZones(): ReadonlySet<string> {
  cache ??= new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])
  return cache
}

/**
 * Any IANA name or alias the runtime can format with. Engines disagree on canonical names
 * (V8 lists Asia/Calcutta, Firefox reports Asia/Kolkata), so validation must not use the list.
 */
export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** Picker options: the runtime list plus the current value, sorted, so a stored zone always shows. */
export function timeZoneOptions(current?: string): string[] {
  const zones = new Set(timeZones())
  if (current) zones.add(current)
  return [...zones].sort()
}
