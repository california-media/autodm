import { TenantViolationError } from '../errors.ts'

const FORBIDDEN_STAGES = new Set(['$lookup', '$graphLookup', '$unionWith', '$out', '$merge'])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function isOrgIdPath(key: string): boolean {
  return key === 'orgId' || key.startsWith('orgId.')
}

/** True if `orgId` (or an `orgId.*` path) appears as a key anywhere inside plain objects/arrays. */
export function mentionsOrgId(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(mentionsOrgId)
  if (!isPlainObject(value)) return false
  return Object.entries(value).some(([key, inner]) => isOrgIdPath(key) || mentionsOrgId(inner))
}

function isBsonLeaf(value: object): boolean {
  // Instances of bson classes (ObjectId, Decimal128, Long, Binary, …) expose `_bsontype` on their prototype.
  return !isPlainObject(value) && '_bsontype' in value
}

function isAllowedLeaf(value: object): boolean {
  return value instanceof Date || value instanceof RegExp || ArrayBuffer.isView(value) || isBsonLeaf(value)
}

/**
 * Fail closed: the guards can only reason about plain objects and arrays. Class instances, Maps and
 * objects with `toBSON` serialize to documents the guards never saw, so they are rejected outright.
 */
export function assertInspectable(collection: string, value: unknown): void {
  if (typeof value === 'function' || typeof value === 'symbol') {
    throw new TenantViolationError(`Unsupported ${typeof value} in query on "${collection}"`)
  }
  if (value === null || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) assertInspectable(collection, item)
    return
  }
  if (isPlainObject(value)) {
    if ('toBSON' in value) throw new TenantViolationError(`toBSON is not allowed in queries on "${collection}"`)
    for (const inner of Object.values(value)) assertInspectable(collection, inner)
    return
  }
  if (isAllowedLeaf(value)) return
  const kind = (value as { constructor?: { name?: string } }).constructor?.name ?? 'object'
  throw new TenantViolationError(`Unsupported ${kind} value in query on "${collection}"; use plain objects`)
}

export function assertFilter(collection: string, filter: unknown): void {
  assertInspectable(collection, filter)
  if (mentionsOrgId(filter)) {
    throw new TenantViolationError(`Filter on "${collection}" must not reference orgId`)
  }
}

export function assertUpdate(collection: string, update: unknown): void {
  assertInspectable(collection, update)
  if (!isPlainObject(update) || Object.keys(update).length === 0) {
    throw new TenantViolationError(`Update on "${collection}" must be an operator document`)
  }
  for (const [op, fields] of Object.entries(update)) {
    if (!op.startsWith('$')) {
      throw new TenantViolationError(`Replacement-style update on "${collection}" is not allowed`)
    }
    if (mentionsOrgId(fields)) {
      throw new TenantViolationError(`Update on "${collection}" must not touch orgId`)
    }
    if (op === '$rename' && isPlainObject(fields)) {
      if (Object.values(fields).some((target) => typeof target === 'string' && isOrgIdPath(target))) {
        throw new TenantViolationError(`Update on "${collection}" must not rename into orgId`)
      }
    }
  }
}

export function assertInsert(collection: string, doc: unknown): void {
  assertInspectable(collection, doc)
  if (!isPlainObject(doc)) throw new TenantViolationError(`Insert into "${collection}" must be a plain object`)
  if (Object.keys(doc).some(isOrgIdPath)) {
    throw new TenantViolationError(`Insert into "${collection}" must not set orgId`)
  }
}

function containsForbiddenStage(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsForbiddenStage)
  if (!isPlainObject(value)) return false
  return Object.entries(value).some(([key, inner]) => FORBIDDEN_STAGES.has(key) || containsForbiddenStage(inner))
}

export function assertPipeline(collection: string, pipeline: unknown[]): void {
  assertInspectable(collection, pipeline)
  if (containsForbiddenStage(pipeline)) {
    throw new TenantViolationError(
      `Pipeline on "${collection}" uses a cross-collection or write stage; use a vetted helper instead`,
    )
  }
}
