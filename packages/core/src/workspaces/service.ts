import type { Overview, Role, Trial, UpdateWorkspace, Workspace, WorkspaceSummary } from '@autodm/shared'
import { ROLES } from '@autodm/shared'
import type { DataAccess } from '../data/access.ts'
import { ObjectId } from '../db/index.ts'

const DAY_MS = 86_400_000
const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i

interface OrganizationDoc {
  _id: ObjectId
  name: string
  slug: string
  timezone?: string
  trialEndsAt?: Date
  createdAt: Date
}

interface MemberDoc {
  _id: ObjectId
  organizationId: ObjectId
  userId: ObjectId
  role: string
}

export interface Membership {
  orgId: ObjectId
  slug: string
  name: string
  timezone: string
  role: Role
  trialEndsAt: Date
}

/** Better Auth may store several comma-separated roles; the strongest one wins. */
export function strongestRole(raw: string): Role {
  const roles = raw.split(',').map((r) => r.trim())
  return ROLES.find((role) => roles.includes(role)) ?? 'member'
}

export function trialStatus(trialEndsAt: Date, now = new Date()): Trial {
  const msLeft = trialEndsAt.getTime() - now.getTime()
  return {
    endsAt: trialEndsAt.toISOString(),
    daysLeft: Math.max(0, Math.ceil(msLeft / DAY_MS)),
    active: msLeft > 0,
  }
}

function toObjectId(id: string): ObjectId | null {
  return OBJECT_ID_HEX.test(id) ? new ObjectId(id) : null
}

const orgs = (data: DataAccess) => data.system<OrganizationDoc>('organization')
const members = (data: DataAccess) => data.system<MemberDoc>('member')

/** The caller's membership in the workspace with `slug`, or null if it doesn't exist or they aren't a member. */
export async function findMembership(data: DataAccess, slug: string, userId: string): Promise<Membership | null> {
  const userOid = toObjectId(userId)
  if (!userOid) return null
  const org = await orgs(data).findOne({ slug })
  if (!org) return null
  const member = await members(data).findOne({ organizationId: org._id, userId: userOid })
  if (!member) return null
  return {
    orgId: org._id,
    slug: org.slug,
    name: org.name,
    timezone: org.timezone ?? 'UTC',
    role: strongestRole(member.role),
    // Workspaces always get trial dates on creation; fall back to "ended" if the field is missing.
    trialEndsAt: org.trialEndsAt ?? org.createdAt,
  }
}

export function toWorkspace(m: Membership, opts: { billing: boolean; now?: Date } = { billing: false }): Workspace {
  return {
    id: m.orgId.toHexString(),
    slug: m.slug,
    name: m.name,
    timezone: m.timezone,
    role: m.role,
    trial: trialStatus(m.trialEndsAt, opts.now ?? new Date()),
    billing: opts.billing,
  }
}

export async function listWorkspaces(data: DataAccess, userId: string): Promise<WorkspaceSummary[]> {
  const userOid = toObjectId(userId)
  if (!userOid) return []
  const mine = await members(data).find({ userId: userOid }).toArray()
  if (mine.length === 0) return []
  const roleByOrg = new Map(mine.map((m) => [m.organizationId.toHexString(), strongestRole(m.role)]))
  const docs = await orgs(data)
    .find({ _id: { $in: mine.map((m) => m.organizationId) } })
    .sort({ createdAt: 1 })
    .toArray()
  return docs.map((o) => ({
    id: o._id.toHexString(),
    slug: o.slug,
    name: o.name,
    role: roleByOrg.get(o._id.toHexString()) ?? 'member',
  }))
}

export async function updateWorkspace(data: DataAccess, orgId: ObjectId, patch: UpdateWorkspace): Promise<void> {
  const set: Partial<Pick<OrganizationDoc, 'name' | 'timezone'>> = {}
  if (patch.name !== undefined) set.name = patch.name
  if (patch.timezone !== undefined) set.timezone = patch.timezone
  await orgs(data).updateOne({ _id: orgId }, { $set: { ...set, updatedAt: new Date() } })
}

export async function getOverview(data: DataAccess, m: Membership, now = new Date()): Promise<Overview> {
  const scope = data.forOrg(m.orgId)
  const [accounts, created, active, runs] = await Promise.all([
    scope.collection('social_accounts').countDocuments({ status: 'active' }),
    scope.collection('automations').countDocuments({ status: { $ne: 'archived' } }),
    scope.collection('automations').countDocuments({ status: 'active' }),
    scope.collection('automation_runs').countDocuments({}),
  ])
  return {
    checklist: {
      accountConnected: accounts > 0,
      automationCreated: created > 0,
      // Any run counts: a practice comment that started one is exactly the test this step asks for.
      automationTested: runs > 0,
      automationActive: active > 0,
    },
    trial: trialStatus(m.trialEndsAt, now),
    accounts,
  }
}
