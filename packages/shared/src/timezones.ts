let cache: ReadonlySet<string> | undefined

/** IANA time zones known to this runtime, plus UTC. */
export function timeZones(): ReadonlySet<string> {
  cache ??= new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])
  return cache
}

export function isValidTimeZone(tz: string): boolean {
  return timeZones().has(tz)
}
