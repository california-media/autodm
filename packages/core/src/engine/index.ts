import type { ProcessResult } from '../events/process.ts'
import { resumeRunsForInbound, startRunsForComment } from './runs.ts'
import type { EngineDeps } from './types.ts'

export { executeRun, pickVariant, runStepJob } from './executor.ts'
export { checkPolicy, POLICY_REASONS, workspaceCanSend } from './policy.ts'
export type { PolicyReason, SendKind } from './policy.ts'
export { HOURLY_LIMITS, hourlyLimitsFor, takeSlot } from './ratelimit.ts'
export { canRetryRun, checkMessagesAccess, missedMessagesFilter, resendMissedMessages, retryAutomationRun, retryRun } from './retry.ts'
export { expireWaitingRuns, resumeRunsForInbound, startRunsForComment } from './runs.ts'
export { RUN_STEP_JOB } from './types.ts'
export type { EngineDeps, RunDoc, RunLogEntry, RunStatus, RunStepDoc } from './types.ts'

/** Spec §10.2: a processed comment may start a run; a processed message or tap may resume one. */
export async function handleProcessedEvent(deps: EngineDeps, result: ProcessResult): Promise<void> {
  if (result.status !== 'processed' || !result.orgId || !result.accountId || !result.contactId) return
  const base = { orgId: result.orgId, accountId: result.accountId, contactId: result.contactId }
  if (result.event.kind === 'comment' && result.commentId && !result.isOwn) {
    await startRunsForComment(deps, { ...base, commentId: result.commentId })
  } else if (result.event.kind === 'dm' || result.event.kind === 'postback') {
    await resumeRunsForInbound(deps, { ...base, event: result.event })
  }
}
export { listAutomationRuns } from './view.ts'
