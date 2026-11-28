import { describe, expect, it } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { sha256Fallback } from '../src/hash';
import {
  isNewer,
  isSyncableId,
  makeSetupCode,
  mergeProgress,
  nextTimestamp,
  parseProgress,
  parseSetupCode,
  positionIn,
  positionTime,
  serializeProgress,
  type ProgressMap,
} from '../src/progress';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);

describe('merging progress', () => {
  it('keeps the latest change, even when it is further back', () => {
    const target: ProgressMap = new Map([[A, { p: 90, w: 100, t: 10 }]]);
    expect(mergeProgress(target, new Map([[A, { p: 5, w: 100, t: 11 }]]))).toBe(true);
    expect(target.get(A)?.p).toBe(5);
    expect(mergeProgress(target, new Map([[A, { p: 99, w: 100, t: 9 }]]))).toBe(false);
  });

  it('gives the same result in any order', () => {
    const maps: ProgressMap[] = [
      new Map([[A, { p: 1, w: 9, t: 5 }]]),
      new Map([[A, { p: 2, w: 9, t: 7 }], [B, { p: 3, w: 9, t: 1 }]]),
      new Map([[A, { p: 8, w: 9, t: 6 }], [B, { p: 4, w: 9, t: 1 }]]),
    ];
    const run = (order: number[]) => {
      const out: ProgressMap = new Map();
      for (const i of order) mergeProgress(out, maps[i]);
      return serializeProgress(out);
    };
    const all = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map(run);
    expect(new Set(all).size).toBe(1);
  });

  it('prefers the furthest of two positions saved before sync existed', () => {
    const t = positionTime({ position: 40 });
    expect(isNewer({ p: 80, w: 100, t }, { p: 40, w: 100, t })).toBe(true);
    expect(isNewer({ p: 1, w: 100, t: 1000 }, { p: 80, w: 100, t })).toBe(true);
    expect(positionTime({ position: 0 })).toBe(0);
  });

  it('timestamps a move after what it follows, whatever the clock says', () => {
    expect(nextTimestamp(100, 50)).toBe(100);
    expect(nextTimestamp(100, 500)).toBe(501);
  });
});

describe('positionIn', () => {
  it('keeps exact positions, scales changed documents and clamps', () => {
    expect(positionIn({ p: 50, w: 100, t: 1 }, 100)).toBe(50);
    expect(positionIn({ p: 99, w: 100, t: 1 }, 200)).toBe(199);
    expect(positionIn({ p: 500, w: 100, t: 1 }, 100)).toBe(99);
    expect(positionIn({ p: 3, w: 0, t: 1 }, 0)).toBe(0);
  });
});

describe('device files', () => {
  it('round-trips', () => {
    const map: ProgressMap = new Map([[B, { p: 1, w: 2, t: 3 }], [A, { p: 4, w: 5, t: 6 }]]);
    expect(parseProgress(serializeProgress(map))).toEqual(map);
  });

  it('ignores malformed files and entries', () => {
    for (const bad of ['', 'nope', 'null', '[]', '{"docs":null}', '{"docs":7}']) expect(parseProgress(bad).size).toBe(0);
    const docs = { [A]: { p: 1, w: 2, t: 3 }, [B]: { p: -1, w: 2, t: 3 }, __proto__x: { p: 1, w: 1, t: 1 }, ['c'.repeat(32)]: null, ['d'.repeat(32)]: { p: 1, w: 2, t: 1e300 } };
    expect([...parseProgress(JSON.stringify({ docs })).keys()]).toEqual([A]);
  });

  it('only syncs content fingerprints, never ids built from file names', () => {
    expect(isSyncableId(A)).toBe(true);
    expect(isSyncableId('f:tax return.pdf:123:456')).toBe(false);
  });
});

describe('setup codes', () => {
  const token = 'github_pat_' + 'x'.repeat(82);
  it('accepts codes and bare tokens, ignoring pasted whitespace', () => {
    const code = makeSetupCode('ab12'.repeat(8), token);
    expect(parseSetupCode(` ${code}\n`)).toEqual({ gistId: 'ab12'.repeat(8), token });
    expect(parseSetupCode(`${token} `)).toEqual({ token });
  });
  it('rejects anything else', () => {
    for (const bad of ['', 'hello', 'rsvp1.zz.token', `rsvp1.../../user.${token}`, `${token}/../x`]) expect(parseSetupCode(bad)).toBeNull();
  });
});

describe('sha256Fallback', () => {
  it('matches the platform implementation at every padding boundary', () => {
    for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 100_003]) {
      const data = randomBytes(n);
      expect(Buffer.from(sha256Fallback(data)).toString('hex')).toBe(createHash('sha256').update(data).digest('hex'));
    }
  });
});
