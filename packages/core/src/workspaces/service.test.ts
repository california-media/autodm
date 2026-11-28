import { describe, expect, it } from 'vitest'
import { trialStatus } from './service.ts'

describe('trialStatus', () => {
  const ends = new Date('2026-12-12T00:00:00Z')

  it('rounds partial days up and reports an active trial', () => {
    expect(trialStatus(ends, new Date('2026-11-28T00:00:00Z'))).toEqual({
      endsAt: '2026-12-12T00:00:00.000Z',
      daysLeft: 14,
      active: true,
    })
    expect(trialStatus(ends, new Date('2026-12-11T23:00:00Z')).daysLeft).toBe(1)
  })

  it('ends exactly at the end time', () => {
    expect(trialStatus(ends, new Date('2026-12-12T00:00:00Z'))).toMatchObject({ daysLeft: 0, active: false })
    expect(trialStatus(ends, new Date('2026-12-13T00:00:00Z'))).toMatchObject({ daysLeft: 0, active: false })
  })
})
