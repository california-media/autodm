import { describe, expect, it, vi } from 'vitest'
import { runCron } from './cron.ts'

describe('cron Lambda', () => {
  it('runs the comment check for the every-minute timer, and daily maintenance for anything else (2026-12-01)', async () => {
    const daily = vi.fn(async () => 'daily' as const)
    const comments = vi.fn(async () => 'comments' as const)
    expect(await runCron({ task: 'comments' }, { daily, comments })).toBe('comments')
    expect(daily).not.toHaveBeenCalled()
    // EventBridge's own scheduled event (the daily rule) carries no task.
    expect(await runCron({ 'detail-type': 'Scheduled Event' }, { daily, comments })).toBe('daily')
    expect(await runCron(undefined, { daily, comments })).toBe('daily')
    expect(comments).toHaveBeenCalledTimes(1)
  })
})
