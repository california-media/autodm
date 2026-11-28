export interface BackoffOptions {
  baseSec?: number
  capSec?: number
}

/** Exponential backoff with full jitter: uniform in (0, min(cap, base·2^(attempt-1))], at least 1s. */
export function computeBackoffSec(
  attempt: number,
  opts: BackoffOptions = {},
  random: () => number = Math.random,
): number {
  const baseSec = opts.baseSec ?? 10
  const capSec = opts.capSec ?? 900
  const ceiling = Math.min(capSec, baseSec * 2 ** Math.max(0, attempt - 1))
  return Math.max(1, Math.ceil(random() * ceiling))
}
