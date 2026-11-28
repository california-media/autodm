import type { AuditAction, AuditEntry, AuditPage } from '@autodm/shared'
import type { DataAccess } from '../data/access.ts'
import { ObjectId } from '../db/index.ts'
import type { TenantDoc, TenantScope } from '../db/index.ts'

export interface AuditInput {
  actorId: string | null
  actorType: 'user' | 'system'
  action: AuditAction
  target?: { type: string; id: string }
  meta?: Record<string, unknown>
  ip?: string
  userAgent?: string
}

type AuditDoc = TenantDoc & Omit<AuditInput, 'target'> & { target: { type: string; id: string } | null; createdAt: Date }

const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i

export async function recordAudit(scope: TenantScope, entry: AuditInput): Promise<void> {
  await scope.collection<AuditDoc>('audit_logs').insertOne({
    actorId: entry.actorId,
    actorType: entry.actorType,
    action: entry.action,
    target: entry.target ?? null,
    meta: entry.meta ?? {},
    ...(entry.ip ? { ip: entry.ip } : {}),
    ...(entry.userAgent ? { userAgent: entry.userAgent } : {}),
    createdAt: new Date(),
  })
}

/** Newest first. `before` is the id of the last entry on the previous page. */
export async function listAudit(
  data: DataAccess,
  scope: TenantScope,
  opts: { before?: string | undefined; limit?: number | undefined } = {},
): Promise<AuditPage> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100)
  const filter = opts.before && OBJECT_ID_HEX.test(opts.before) ? { _id: { $lt: new ObjectId(opts.before) } } : {}
  const docs = await scope.collection<AuditDoc>('audit_logs').find(filter).sort({ _id: -1 }).limit(limit + 1).toArray()
  const page = docs.slice(0, limit)

  const actorIds = [...new Set(page.map((d) => d.actorId).filter((id): id is string => !!id && OBJECT_ID_HEX.test(id)))]
  const users = actorIds.length
    ? await data
        .system<{ _id: ObjectId; name: string }>('user')
        .find({ _id: { $in: actorIds.map((id) => new ObjectId(id)) } }, { projection: { name: 1 } })
        .toArray()
    : []
  const nameById = new Map(users.map((u) => [u._id.toHexString(), u.name]))

  const items: AuditEntry[] = page.map((d) => ({
    id: d._id.toHexString(),
    action: d.action,
    actor: { id: d.actorId, name: d.actorId ? (nameById.get(d.actorId) ?? null) : null },
    target: d.target,
    meta: d.meta ?? {},
    createdAt: d.createdAt.toISOString(),
  }))
  const last = page.at(-1)
  return { items, nextBefore: docs.length > limit && last ? last._id.toHexString() : null }
}
