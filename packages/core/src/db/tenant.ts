import type {
  AggregationCursor,
  Collection,
  Db,
  DeleteResult,
  Document,
  Filter,
  FindCursor,
  FindOptions,
  ObjectId,
  OptionalUnlessRequiredId,
  UpdateFilter,
  UpdateOptions,
  UpdateResult,
  WithId,
} from 'mongodb'
import { assertFilter, assertInsert, assertPipeline, assertUpdate } from './guards.ts'

export type TenantDoc = { _id: ObjectId; orgId: ObjectId }

/** Shape accepted on insert: everything except orgId (injected) with an optional _id. */
export type TenantInsert<T extends TenantDoc> = Omit<T, '_id' | 'orgId'> & { _id?: ObjectId }

export interface TenantCollection<T extends TenantDoc> {
  readonly name: string
  find(filter?: Filter<T>, options?: FindOptions): FindCursor<WithId<T>>
  findOne(filter?: Filter<T>, options?: FindOptions): Promise<WithId<T> | null>
  countDocuments(filter?: Filter<T>): Promise<number>
  insertOne(doc: TenantInsert<T>): Promise<ObjectId>
  insertMany(docs: TenantInsert<T>[]): Promise<ObjectId[]>
  updateOne(filter: Filter<T>, update: UpdateFilter<T>, options?: UpdateOptions): Promise<UpdateResult<T>>
  updateMany(filter: Filter<T>, update: UpdateFilter<T>, options?: UpdateOptions): Promise<UpdateResult<T>>
  deleteOne(filter: Filter<T>): Promise<DeleteResult>
  deleteMany(filter: Filter<T>): Promise<DeleteResult>
  aggregate<R extends Document = Document>(pipeline: Document[]): AggregationCursor<R>
}

export interface TenantScope {
  readonly orgId: ObjectId
  collection<T extends TenantDoc>(name: string): TenantCollection<T>
}

/**
 * The only way to touch tenant-owned data. Every operation is pinned to `orgId`;
 * attempts to read, write or move data across orgs throw TenantViolationError.
 * `orgId` must come from a verified membership, never from client input.
 */
export function forOrg(db: Db, orgId: ObjectId): TenantScope {
  return {
    orgId,
    collection<T extends TenantDoc>(name: string): TenantCollection<T> {
      return scopedCollection<T>(db.collection<T>(name), orgId)
    },
  }
}

function scopedCollection<T extends TenantDoc>(raw: Collection<T>, orgId: ObjectId): TenantCollection<T> {
  const name = raw.collectionName

  const scope = (filter: Filter<T> = {}): Filter<T> => {
    assertFilter(name, filter)
    return { ...filter, orgId } as Filter<T>
  }

  const stamp = (doc: TenantInsert<T>): OptionalUnlessRequiredId<T> => {
    assertInsert(name, doc)
    return { ...doc, orgId } as unknown as OptionalUnlessRequiredId<T>
  }

  return {
    name,
    find: (filter, options) => raw.find(scope(filter), options),
    findOne: async (filter, options) => raw.findOne(scope(filter), options),
    countDocuments: async (filter) => raw.countDocuments(scope(filter)),
    insertOne: async (doc) => (await raw.insertOne(stamp(doc))).insertedId as ObjectId,
    insertMany: async (docs) => {
      const stamped = docs.map(stamp)
      const result = await raw.insertMany(stamped)
      return Object.values(result.insertedIds) as ObjectId[]
    },
    updateOne: async (filter, update, options) => {
      assertUpdate(name, update)
      return raw.updateOne(scope(filter), update, options)
    },
    updateMany: async (filter, update, options) => {
      assertUpdate(name, update)
      return raw.updateMany(scope(filter), update, options)
    },
    deleteOne: async (filter) => raw.deleteOne(scope(filter)),
    deleteMany: async (filter) => raw.deleteMany(scope(filter)),
    aggregate: <R extends Document = Document>(pipeline: Document[]) => {
      assertPipeline(name, pipeline)
      return raw.aggregate<R>([{ $match: { orgId } }, ...pipeline])
    },
  }
}
