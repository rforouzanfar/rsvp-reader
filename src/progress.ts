/**
 * Reading-progress records and how they merge. Pure functions: no network,
 * storage or DOM.
 */

export interface ProgressRecord {
  /** Token index the reader last stopped at. */
  p: number;
  /** Token count of the document, so positions survive tokenizer changes. */
  w: number;
  /** When the position last changed (ms since epoch, see nextTimestamp). */
  t: number;
}

/** Document fingerprint -> progress. */
export type ProgressMap = Map<string, ProgressRecord>;

const DOC_ID = /^[0-9a-f]{32}$/;
const MAX_TIME = 8.64e15; // largest valid Date

/** Only content fingerprints sync; other ids could contain a file name. */
export const isSyncableId = (id: string): boolean => DOC_ID.test(id);

/** Time given to positions saved before sync existed; see positionTime. */
const LEGACY = 1;

/** Latest change wins; between two undated positions, the furthest does. */
export function isNewer(a: ProgressRecord, b: ProgressRecord | undefined): boolean {
  return !b || a.t > b.t || (a.t === LEGACY && b.t === LEGACY && a.p > b.p);
}

/** Merges `source` into `target`; returns whether anything changed. */
export function mergeProgress(target: ProgressMap, source: ProgressMap): boolean {
  let changed = false;
  for (const [id, rec] of source) {
    if (isNewer(rec, target.get(id))) {
      target.set(id, rec);
      changed = true;
    }
  }
  return changed;
}

/**
 * Timestamp for a local change. Always later than the change it follows, so a
 * device with a slow clock can still move on from another device's position.
 */
export const nextTimestamp = (now: number, previous: number): number => Math.max(now, previous + 1);

/** The record's position in a document that now has `wordCount` words. */
export function positionIn(rec: ProgressRecord, wordCount: number): number {
  const last = Math.max(0, wordCount - 1);
  const pos = rec.w === wordCount || rec.w < 2 ? rec.p : Math.round((rec.p / (rec.w - 1)) * last);
  return Math.min(last, Math.max(0, pos));
}

/**
 * When a stored position last changed. Documents saved before sync existed
 * have no timestamp, so they rank just above "never read": any real change
 * beats them, and between two of them the furthest position wins.
 */
export function positionTime(meta: { position: number; positionAt?: number }): number {
  return meta.positionAt ?? (meta.position > 0 ? LEGACY : 0);
}

const isCount = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max;

/** Reads a device file, ignoring anything malformed. */
export function parseProgress(text: string): ProgressMap {
  const out: ProgressMap = new Map();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return out;
  }
  const docs = (data as { docs?: unknown } | null)?.docs;
  if (typeof docs !== 'object' || docs === null) return out;
  for (const [id, value] of Object.entries(docs)) {
    const { p, w, t } = (value ?? {}) as Partial<ProgressRecord>;
    if (isSyncableId(id) && isCount(p, 1e9) && isCount(w, 1e9) && isCount(t, MAX_TIME)) out.set(id, { p, w, t });
  }
  return out;
}

export function serializeProgress(map: ProgressMap): string {
  const docs = Object.fromEntries([...map].sort(([a], [b]) => (a < b ? -1 : 1)));
  return JSON.stringify({ version: 1, docs });
}

// ---------- Setup codes ----------

export interface Credentials {
  token: string;
  gistId?: string;
}

const TOKEN = /^[A-Za-z0-9_]{20,255}$/;
const CODE = /^rsvp1\.([0-9a-f]{20,64})\.([A-Za-z0-9_]{20,255})$/;

/** What you paste on another device: which gist, and the token to reach it. */
export const makeSetupCode = (gistId: string, token: string): string => `rsvp1.${gistId}.${token}`;

/** Accepts a setup code or a bare GitHub token. */
export function parseSetupCode(input: string): Credentials | null {
  const text = input.replace(/\s+/g, '');
  const code = CODE.exec(text);
  if (code) return { gistId: code[1], token: code[2] };
  return TOKEN.test(text) ? { token: text } : null;
}
