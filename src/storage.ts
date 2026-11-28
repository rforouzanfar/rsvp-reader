/**
 * Library persistence in IndexedDB. Metadata and page text live in separate
 * stores so listing the library never loads whole documents. Falls back to
 * an in-memory store when IndexedDB is unavailable (e.g. some private modes).
 */

import { isNewer, positionIn, positionTime, type ProgressRecord } from './progress';

export interface DocMeta {
  id: string;
  name: string;
  size: number;
  pageCount: number;
  wordCount: number;
  /** Token index the reader last stopped at. */
  position: number;
  /** When `position` last changed; missing on documents saved by older versions. */
  positionAt?: number;
  addedAt: number;
  lastOpenedAt: number;
}

const DB_NAME = 'rsvp-reader';
const DB_VERSION = 1;
const META = 'meta';
const PAGES = 'pages';

const memory = { meta: new Map<string, DocMeta>(), pages: new Map<string, string[]>() };
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  dbPromise ??= new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(META, { keyPath: 'id' });
        req.result.createObjectStore(PAGES);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Storage transaction aborted'));
  });
}

export async function listDocs(): Promise<DocMeta[]> {
  const db = await openDb();
  const all = db
    ? await done(db.transaction(META).objectStore(META).getAll() as IDBRequest<DocMeta[]>)
    : [...memory.meta.values()];
  return all.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

export async function getDoc(id: string): Promise<DocMeta | undefined> {
  const db = await openDb();
  if (!db) return memory.meta.get(id);
  return done(db.transaction(META).objectStore(META).get(id) as IDBRequest<DocMeta | undefined>);
}

export async function getPages(id: string): Promise<string[] | undefined> {
  const db = await openDb();
  if (!db) return memory.pages.get(id);
  return done(db.transaction(PAGES).objectStore(PAGES).get(id) as IDBRequest<string[] | undefined>);
}

export async function putDoc(meta: DocMeta, pages: string[]): Promise<void> {
  const db = await openDb();
  if (!db) {
    memory.meta.set(meta.id, meta);
    memory.pages.set(meta.id, pages);
    return;
  }
  const tx = db.transaction([META, PAGES], 'readwrite');
  tx.objectStore(META).put(meta);
  tx.objectStore(PAGES).put(pages, meta.id);
  await committed(tx);
}

export async function updateMeta(id: string, patch: Partial<Omit<DocMeta, 'id'>>): Promise<void> {
  const db = await openDb();
  if (!db) {
    const cur = memory.meta.get(id);
    if (cur) memory.meta.set(id, { ...cur, ...patch });
    return;
  }
  const tx = db.transaction(META, 'readwrite');
  const store = tx.objectStore(META);
  const cur = await done(store.get(id) as IDBRequest<DocMeta | undefined>);
  if (cur) store.put({ ...cur, ...patch });
  await committed(tx);
}

/** Moves a document to a synced position, unless it has since moved on locally. */
export async function applyRemotePosition(id: string, rec: ProgressRecord): Promise<boolean> {
  const moved = (cur: DocMeta | undefined): DocMeta | null => {
    if (!cur || !isNewer(rec, { p: cur.position, w: cur.wordCount, t: positionTime(cur) })) return null;
    return { ...cur, position: positionIn(rec, cur.wordCount), positionAt: rec.t };
  };
  const db = await openDb();
  if (!db) {
    const next = moved(memory.meta.get(id));
    if (next) memory.meta.set(id, next);
    return next !== null;
  }
  const tx = db.transaction(META, 'readwrite');
  const metaStore = tx.objectStore(META);
  const next = moved(await done(metaStore.get(id) as IDBRequest<DocMeta | undefined>));
  if (next) metaStore.put(next);
  await committed(tx);
  return next !== null;
}

export async function deleteDoc(id: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memory.meta.delete(id);
    memory.pages.delete(id);
    return;
  }
  const tx = db.transaction([META, PAGES], 'readwrite');
  tx.objectStore(META).delete(id);
  tx.objectStore(PAGES).delete(id);
  await committed(tx);
}
