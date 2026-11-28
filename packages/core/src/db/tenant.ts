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
  Sort,
  UpdateFilter,
  UpdateOptions,
  UpdateResult,
  WithId,
} from 'mongodb'
import { assertFilter, assertInsert, assertPipeline, assertUpdate } from './guards.ts'

export type TenantDoc = { _id: ObjectId; orgId: ObjectId }

/** Shape accepted on insert: everything except orgId (injected) with an optional _id. */
export type TenantInsert<T extends TenantDoc> = Omit<T, '_id' | 'orgId'> & { _id?: ObjectId }

/**
 * Read-only view of a find cursor. The driver's cursor has `filter()`, `clone()` and `map()`, which
 * could replace the tenant filter, so they are deliberately not exposed.
 */
export interface TenantFindCursor<T> extends AsyncIterable<T> {
  sort(sort: Sort): TenantFindCursor<T>
  limit(n: number): TenantFindCursor<T>
  skip(n: number): TenantFindCursor<T>
  batchSize(n: number): TenantFindCursor<T>
  project<P extends Document = Document>(projection: Document): TenantFindCursor<P>
  toArray(): Promise<T[]>
  next(): Promise<T | null>
  hasNext(): Promise<boolean>
  close(): Promise<void>
}

/** Read-only view of an aggregation cursor: no stage builders (`addStage`, `lookup`, `out`, …). */
export interface TenantAggregationCursor<R> extends AsyncIterable<R> {
  batchSize(n: number): TenantAggregationCursor<R>
  toArray(): Promise<R[]>
  next(): Promise<R | null>
  hasNext(): Promise<boolean>
  close(): Promise<void>
}

export interface TenantCollection<T extends TenantDoc> {
  readonly name: string
  find(filter?: Filter<T>, options?: FindOptions): TenantFindCursor<WithId<T>>
  findOne(filter?: Filter<T>, options?: FindOptions): Promise<WithId<T> | null>
  countDocuments(filter?: Filter<T>): Promise<number>
  insertOne(doc: TenantInsert<T>): Promise<ObjectId>
  insertMany(docs: TenantInsert<T>[]): Promise<ObjectId[]>
  updateOne(filter: Filter<T>, update: UpdateFilter<T>, options?: UpdateOptions): Promise<UpdateResult<T>>
  updateMany(filter: Filter<T>, update: UpdateFilter<T>, options?: UpdateOptions): Promise<UpdateResult<T>>
  deleteOne(filter: Filter<T>): Promise<DeleteResult>
  deleteMany(filter: Filter<T>): Promise<DeleteResult>
  aggregate<R extends Document = Document>(pipeline: Document[]): TenantAggregationCursor<R>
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

function wrapFind<T>(cursor: FindCursor<T>): TenantFindCursor<T> {
  const view: TenantFindCursor<T> = {
    sort: (sort) => (cursor.sort(sort), view),
    limit: (n) => (cursor.limit(n), view),
    skip: (n) => (cursor.skip(n), view),
    batchSize: (n) => (cursor.batchSize(n), view),
    project: <P extends Document = Document>(projection: Document) => wrapFind(cursor.project<P>(projection)),
    toArray: () => cursor.toArray(),
    next: () => cursor.next(),
    hasNext: () => cursor.hasNext(),
    close: () => cursor.close(),
    [Symbol.asyncIterator]: () => cursor[Symbol.asyncIterator](),
  }
  return view
}

function wrapAggregate<R>(cursor: AggregationCursor<R>): TenantAggregationCursor<R> {
  const view: TenantAggregationCursor<R> = {
    batchSize: (n) => (cursor.batchSize(n), view),
    toArray: () => cursor.toArray(),
    next: () => cursor.next(),
    hasNext: () => cursor.hasNext(),
    close: () => cursor.close(),
    [Symbol.asyncIterator]: () => cursor[Symbol.asyncIterator](),
  }
  return view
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
    find: (filter, options) => wrapFind(raw.find(scope(filter), options)),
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
      return wrapAggregate(raw.aggregate<R>([{ $match: { orgId } }, ...pipeline]))
    },
  }
}
