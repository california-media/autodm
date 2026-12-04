import type { AutomationRun, RunLogEntryView, TriggerSummary } from '@autodm/shared'
import type { TFunction } from 'i18next'

const REASONS = new Set([
  'comment_too_old',
  'outside_messaging_window',
  'already_replied_privately',
  'opted_out',
  'account_not_active',
  'workspace_inactive',
  'too_many_steps',
  'gave_up',
  'meta_limit',
  'expired',
  'automation_deleted',
  'account_disconnected',
  'not_approved',
  'token_invalid',
  'user_unavailable',
  'policy_block',
  'rate_limited',
  'temporary',
  'messages_access_off',
])

/** "Comments containing PRICE or LINK on any post". */
export function triggerSentence(t: TFunction, trigger: TriggerSummary): string {
  const what = trigger.anyComment
    ? t('automations.trigger.anyComment')
    : t('automations.trigger.keywords', { words: trigger.keywords.join(t('automations.trigger.or')), interpolation: { escapeValue: false } })
  const where = trigger.posts === 'all' ? t('automations.trigger.onAll') : t('automations.trigger.onSome', { count: trigger.posts })
  return `${what} ${where}`
}

export function reasonText(t: TFunction, reason: string | undefined): string {
  if (reason && REASONS.has(reason)) return t(`automations.runs.reasons.${reason as 'comment_too_old'}`)
  return t('automations.runs.reasons.other', { code: reason ?? '?' })
}

/** One plain sentence per step of a run ("Replied publicly: …", "Skipped: …"). */
export function stepSentence(t: TFunction, step: RunLogEntryView): string {
  const opts = { text: step.text ?? '', interpolation: { escapeValue: false } }
  if (step.status === 'skipped_policy') return t('automations.runs.steps.skipped', { reason: reasonText(t, step.reason) })
  if (step.status === 'failed') return t('automations.runs.steps.failed', { reason: reasonText(t, step.reason) })
  switch (step.kind) {
    case 'public_reply':
      return t('automations.runs.steps.public_reply.sent', opts)
    case 'private_reply':
      return t('automations.runs.steps.private_reply.sent', opts)
    case 'send_message':
      return t('automations.runs.steps.send_message.sent', opts)
    case 'wait_for_tap':
      return t(step.status === 'tapped' ? 'automations.runs.steps.wait_for_tap.tapped' : 'automations.runs.steps.wait_for_tap.waiting')
    case 'follow_check':
      return t(`automations.runs.steps.follow_check.${step.result ?? 'unknown'}`)
    default:
      return t('automations.runs.steps.end.done')
  }
}

export function runHeadline(t: TFunction, run: AutomationRun): string {
  return t('automations.runs.trigger', {
    username: run.contact.username ?? t('automations.runs.someone'),
    text: run.comment?.text ?? '',
    interpolation: { escapeValue: false },
  })
}
