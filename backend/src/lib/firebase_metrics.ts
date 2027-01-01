/**
 * Lightweight Firestore read counter (in-process).
 *
 * We can't read Google's billing counters from the app, so we count the document
 * reads our own code performs: every `doc.get()` counts 1, every `query.get()` /
 * `getAll()` counts the number of documents returned. Cache hits never touch
 * Firestore, so they are naturally excluded.
 *
 * Exposed via GET /api/health → cache/firebase metrics for monitoring.
 */
let docReads = 0;
let queryReads = 0;
let queries = 0;

export function recordDocRead(n = 1): void {
  docReads += n;
}

export function recordQueryRead(docs: number): void {
  queries += 1;
  queryReads += docs;
}

export function getFirestoreReadStats(): { docReads: number; queryReads: number; queries: number; total: number } {
  return { docReads, queryReads, queries, total: docReads + queryReads };
}

export function resetFirestoreReadStats(): void {
  docReads = 0;
  queryReads = 0;
  queries = 0;
}

/** Wraps a Firestore instance so reads are counted (returns the same instance API). */
export function instrumentFirestore<T extends object>(db: T): T {
  const anyDb = db as unknown as {
    collection: (name: string) => unknown;
    getAll: (...refs: unknown[]) => Promise<{ size?: number; docs?: unknown[] }>;
  };
  const originalCollection = anyDb.collection.bind(db);
  const originalGetAll = anyDb.getAll?.bind(db);

  const wrapDoc = (doc: object): object => {
    const anyDoc = doc as { get?: (...a: unknown[]) => Promise<unknown>; collection?: (n: string) => unknown };
    if (typeof anyDoc.get === 'function') {
      const orig = anyDoc.get.bind(doc);
      anyDoc.get = async (...args: unknown[]) => {
        recordDocRead(1);
        return orig(...args);
      };
    }
    if (typeof anyDoc.collection === 'function') {
      anyDoc.collection = (name: string) => wrapCollection(anyDoc.collection!(name));
    }
    return doc;
  };

  const wrapQuery = (query: object): object => {
    const anyQ = query as { get?: (...a: unknown[]) => Promise<{ size?: number }> };
    if (typeof anyQ.get === 'function') {
      const orig = anyQ.get.bind(query);
      anyQ.get = async (...args: unknown[]) => {
        const snap = (await orig(...args)) as { size?: number };
        recordQueryRead(snap?.size ?? 0);
        return snap;
      };
    }
    return query;
  };

  const wrapCollection = (collection: unknown): unknown => {
    // A CollectionReference behaves like both a doc factory and a query.
    const anyCol = collection as {
      doc?: (id?: string) => unknown;
      get?: (...a: unknown[]) => Promise<unknown>;
      where?: (...a: unknown[]) => unknown;
      limit?: (...a: unknown[]) => unknown;
      orderBy?: (...a: unknown[]) => unknown;
    };
    const wrapped = anyCol as Record<string, unknown>;
    if (typeof anyCol.doc === 'function') {
      const origDoc = anyCol.doc.bind(collection);
      wrapped.doc = (id?: string) => wrapDoc(origDoc(id) as object);
    }
    if (typeof anyCol.get === 'function') {
      const origGet = anyCol.get.bind(collection);
      wrapped.get = async (...args: unknown[]) => {
        const snap = (await origGet(...args)) as { size?: number };
        recordQueryRead(snap?.size ?? 0);
        return snap;
      };
    }
    if (typeof anyCol.where === 'function') {
      const origWhere = anyCol.where.bind(collection);
      wrapped.where = (...args: unknown[]) => wrapQuery(origWhere(...args) as object);
    }
    if (typeof anyCol.limit === 'function') {
      const origLimit = anyCol.limit.bind(collection);
      wrapped.limit = (...args: unknown[]) => wrapQuery(origLimit(...args) as object);
    }
    if (typeof anyCol.orderBy === 'function') {
      const origOrder = anyCol.orderBy.bind(collection);
      wrapped.orderBy = (...args: unknown[]) => wrapQuery(origOrder(...args) as object);
    }
    return collection;
  };

  anyDb.collection = (name: string) => wrapCollection(originalCollection(name));
  if (originalGetAll) {
    anyDb.getAll = async (...refs: unknown[]) => {
      const snaps = await originalGetAll(...refs);
      const count = Array.isArray(snaps) ? snaps.length : (snaps as { size?: number })?.size ?? refs.length;
      recordQueryRead(count);
      return snaps;
    };
  }
  return db;
}