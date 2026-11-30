import type { AutomationRun } from '@autodm/shared'
import type { AutomationDoc } from '../automations/service.ts'
import { ObjectId } from '../db/index.ts'
import type { TenantScope } from '../db/index.ts'
import { NotFoundError } from '../errors.ts'
import type { CommentDoc, ContactDoc } from '../events/process.ts'
import { canRetryRun } from './retry.ts'
import { runsOf } from './runs.ts'

const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i

/** The automation's newest runs with who triggered them and what happened at each step. */
export async function listAutomationRuns(scope: TenantScope, automationId: string, limit = 50, now = new Date()): Promise<AutomationRun[]> {
  const automation = OBJECT_ID_HEX.test(automationId)
    ? await scope.collection<AutomationDoc>('automations').findOne({ _id: new ObjectId(automationId), status: { $ne: 'archived' } }, { projection: { _id: 1 } })
    : null
  if (!automation) throw new NotFoundError('Automation not found')
  const runs = await runsOf(scope).find({ automationId: automation._id }).sort({ _id: -1 }).limit(limit).toArray()
  const [contacts, comments] = await Promise.all([
    scope.collection<ContactDoc>('contacts').find({ _id: { $in: runs.map((r) => r.contactId) } }, { projection: { username: 1 } }).toArray(),
    scope.collection<CommentDoc>('comments').find({ _id: { $in: runs.map((r) => r.commentDocId) } }, { projection: { text: 1 } }).toArray(),
  ])
  const contactOf = new Map(contacts.map((c) => [c._id.toHexString(), c.username]))
  const commentOf = new Map(comments.map((c) => [c._id.toHexString(), c.text]))
  return runs.map((r) => {
    const text = commentOf.get(r.commentDocId.toHexString())
    return {
      id: r._id.toHexString(),
      status: r.status,
      error: r.error ?? null,
      contact: { username: contactOf.get(r.contactId.toHexString()) ?? null },
      comment: text === undefined ? null : { text },
      createdAt: r.createdAt.toISOString(),
      log: r.log.map((l) => ({
        nodeId: l.nodeId,
        kind: l.kind,
        status: l.status,
        ...(l.reason ? { reason: l.reason } : {}),
        ...(l.text ? { text: l.text } : {}),
        ...(l.result ? { result: l.result } : {}),
        at: l.at.toISOString(),
      })),
      canRetry: canRetryRun(r, now),
    }
  })
}
