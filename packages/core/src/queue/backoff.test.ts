import { describe, expect, it } from 'vitest'
import { computeBackoffSec } from './backoff.ts'

describe('computeBackoffSec', () => {
  it('grows from the 10s base and caps at 900s', () => {
    expect(computeBackoffSec(1, {}, () => 1)).toBe(10)
    expect(computeBackoffSec(2, {}, () => 1)).toBe(20)
    expect(computeBackoffSec(10, {}, () => 1)).toBe(900)
  })

  it('applies full jitter but never returns less than 1s', () => {
    expect(computeBackoffSec(3, {}, () => 0)).toBe(1)
    expect(computeBackoffSec(3, {}, () => 0.5)).toBe(20)
  })

  it('honours custom base and cap', () => {
    expect(computeBackoffSec(4, { baseSec: 1, capSec: 5 }, () => 1)).toBe(5)
  })
})
