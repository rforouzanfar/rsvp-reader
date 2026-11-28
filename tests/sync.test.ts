import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GistStore, MARKER_FILE, SyncError, type RemoteStore } from '../src/gist';
import { isNewer, nextTimestamp, parseSetupCode, positionIn, type ProgressRecord } from '../src/progress';
import { SyncEngine, type KeyValue, type LocalProgress, type SyncStatus } from '../src/sync';

const TOKEN = 'github_pat_' + 'x'.repeat(82);
const DOC = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);

/** A pretend GitHub shared by several pretend devices. */
class Cloud implements RemoteStore {
  gists = new Map<string, Record<string, string>>();
  writes = 0;
  fail: SyncError | null = null;
  /** GitHub may not let a gists-only token list secret gists. */
  canList = false;
  beforeWrite: (() => Promise<void>) | null = null;

  private check() {
    if (this.fail) throw this.fail;
  }
  async find() {
    this.check();
    return this.canList ? [...this.gists.keys()][0] : undefined;
  }
  async create(files: Record<string, string>) {
    this.check();
    const id = String(this.gists.size + 1).padStart(32, '0');
    this.gists.set(id, { ...files });
    return id;
  }
  async read(id: string) {
    this.check();
    const gist = this.gists.get(id);
    if (!gist) throw new SyncError('missing', 'missing');
    return { ...gist };
  }
  async write(id: string, files: Record<string, string>) {
    this.check();
    await this.beforeWrite?.();
    this.writes++;
    Object.assign(this.gists.get(id)!, files);
  }
}

function device(cloud: Cloud, store = new Map<string, string>()) {
  const docs = new Map<string, LocalProgress>();
  const statuses: SyncStatus[] = [];
  let now = 1000;
  const kv: KeyValue = { get: (k) => store.get(k) ?? null, set: (k, v) => void store.set(k, v), remove: (k) => void store.delete(k) };
  const engine = new SyncEngine(
    {
      list: async () => [...docs.values()].map((d) => ({ ...d })),
      apply: async (id, rec: ProgressRecord) => {
        const d = docs.get(id);
        if (d && isNewer(rec, d)) docs.set(id, { id, p: positionIn(rec, d.w), w: d.w, t: rec.t });
      },
      onStatus: (s) => void statuses.push(s),
    },
    kv,
    () => cloud,
  );
  return {
    engine,
    docs,
    store,
    statuses,
    add: (id: string, w = 100) => {
      const rec = engine.lookup(id);
      docs.set(id, { id, p: rec ? positionIn(rec, w) : 0, w, t: rec?.t ?? 0 });
    },
    read: (id: string, p: number, at: number) => {
      now = at;
      const d = docs.get(id)!;
      docs.set(id, { ...d, p, t: nextTimestamp(now, Math.max(d.t, engine.lookup(id)?.t ?? 0)) });
    },
    at: (id: string) => docs.get(id)?.p,
    last: () => statuses.at(-1),
  };
}

async function pair() {
  const cloud = new Cloud();
  const a = device(cloud);
  const b = device(cloud);
  a.add(DOC);
  b.add(DOC);
  await a.engine.connect(TOKEN);
  await b.engine.connect(a.engine.setupCode!);
  return { cloud, a, b };
}

describe('SyncEngine', () => {
  it('carries a position from one device to the other and back', async () => {
    const { a, b } = await pair();
    a.read(DOC, 40, 2000);
    await a.engine.sync();
    await b.engine.sync();
    expect(b.at(DOC)).toBe(40);
    b.read(DOC, 25, 3000); // going back counts too
    await b.engine.sync();
    await a.engine.sync();
    expect(a.at(DOC)).toBe(25);
  });

  it('connects a second device to the same gist without listing gists', async () => {
    const { cloud, a, b } = await pair();
    expect(cloud.gists.size).toBe(1);
    expect(b.engine.gistId).toBe(a.engine.gistId);
  });

  it('resolves changes made on both devices while offline: latest wins everywhere', async () => {
    const { a, b } = await pair();
    a.read(DOC, 60, 2000);
    b.read(DOC, 30, 2500);
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    expect([a.at(DOC), b.at(DOC)]).toEqual([30, 30]);
  });

  it('keeps separate documents read on different devices at the same moment', async () => {
    const { cloud, a, b } = await pair();
    a.add(OTHER);
    b.add(OTHER);
    a.read(DOC, 11, 2000);
    b.read(OTHER, 22, 2000);
    // B's whole sync happens between A reading the gist and A writing it.
    cloud.beforeWrite = () => {
      cloud.beforeWrite = null;
      return b.engine.sync();
    };
    await a.engine.sync();
    await a.engine.sync();
    await b.engine.sync();
    expect([a.at(DOC), a.at(OTHER), b.at(DOC), b.at(OTHER)]).toEqual([11, 22, 11, 22]);
  });

  it('lets a device with a slow clock move on from a position set by a fast one', async () => {
    const { a, b } = await pair();
    a.read(DOC, 50, 9_000_000);
    await a.engine.sync();
    await b.engine.sync();
    b.read(DOC, 55, 2000);
    await b.engine.sync();
    await a.engine.sync();
    expect(a.at(DOC)).toBe(55);
  });

  it('stops uploading once devices agree', async () => {
    const { cloud, a, b } = await pair();
    a.read(DOC, 40, 2000);
    for (let i = 0; i < 3; i++) {
      await a.engine.sync();
      await b.engine.sync();
    }
    const before = cloud.writes;
    for (let i = 0; i < 3; i++) {
      await a.engine.sync();
      await b.engine.sync();
    }
    expect(cloud.writes).toBe(before);
  });

  it('settles when two app versions count the words differently', async () => {
    const cloud = new Cloud();
    const a = device(cloud);
    const b = device(cloud);
    a.add(DOC, 100);
    b.add(DOC, 203);
    await a.engine.connect(TOKEN);
    await b.engine.connect(a.engine.setupCode!);
    a.read(DOC, 50, 2000);
    for (let i = 0; i < 4; i++) {
      await a.engine.sync();
      await b.engine.sync();
    }
    expect([a.at(DOC), b.at(DOC)]).toEqual([50, 102]);
    const before = cloud.writes;
    await a.engine.sync();
    await b.engine.sync();
    expect(cloud.writes).toBe(before);
  });

  it('remembers progress for documents that are added later or removed', async () => {
    const { a, b } = await pair();
    a.add(OTHER);
    a.read(OTHER, 70, 2000);
    await a.engine.sync();
    a.docs.delete(OTHER);
    await a.engine.sync();
    await b.engine.sync();
    b.add(OTHER);
    expect(b.at(OTHER)).toBe(70);
  });

  it('keeps unsent changes through a failure and a restart', async () => {
    const { cloud, a, b } = await pair();
    a.read(DOC, 40, 2000);
    cloud.fail = new SyncError('network', 'offline');
    await a.engine.sync();
    expect(a.last()).toMatchObject({ state: 'error', needsToken: false });
    cloud.fail = null;
    const restarted = device(cloud, a.store);
    expect(restarted.engine.enabled).toBe(true);
    await restarted.engine.sync();
    await b.engine.sync();
    expect(b.at(DOC)).toBe(40);
  });

  it('never uploads ids that could contain a file name', async () => {
    const { cloud, a } = await pair();
    a.add('f:secret plans.pdf:1:2');
    a.read('f:secret plans.pdf:1:2', 9, 2000);
    a.read(DOC, 1, 2000);
    await a.engine.sync();
    expect(JSON.stringify([...cloud.gists])).not.toContain('secret plans');
  });

  it('saves nothing when connecting fails', async () => {
    const cloud = new Cloud();
    const a = device(cloud);
    await expect(a.engine.connect('not a token')).rejects.toThrow(/doesn’t look like/);
    cloud.fail = new SyncError('permission', 'no gists permission');
    await expect(a.engine.connect(TOKEN)).rejects.toThrow('no gists permission');
    expect(a.engine.enabled).toBe(false);
    expect(a.store.size).toBe(0);
  });

  it('refuses a gist that is not its own', async () => {
    const cloud = new Cloud();
    cloud.gists.set('f'.repeat(32), { 'notes.md': 'mine' });
    const a = device(cloud);
    await expect(a.engine.connect(`rsvp1.${'f'.repeat(32)}.${TOKEN}`)).rejects.toThrow(/wasn’t created by/);
    expect(cloud.gists.get('f'.repeat(32))).toEqual({ 'notes.md': 'mine' });
  });

  it('stops retrying a rejected token, and a new token resumes the same gist', async () => {
    const { cloud, a } = await pair();
    const gist = a.engine.gistId;
    cloud.fail = new SyncError('auth', 'expired');
    await a.engine.sync();
    expect(a.last()).toMatchObject({ state: 'error', needsToken: true });
    const count = a.statuses.length;
    await a.engine.auto();
    expect(a.statuses.length).toBe(count);
    cloud.fail = null;
    await a.engine.connect('ghp_' + 'y'.repeat(36));
    expect(a.engine.gistId).toBe(gist);
    expect(a.last()?.state).toBe('ok');
  });

  it('forgets the token on disconnect but leaves GitHub alone', async () => {
    const { cloud, a } = await pair();
    a.engine.disconnect();
    expect(a.store.size).toBe(0);
    expect(a.engine.setupCode).toBeUndefined();
    expect(cloud.gists.size).toBe(1);
    expect(a.last()).toEqual({ state: 'off' });
  });

  it('survives a corrupted device file', async () => {
    const { cloud, a, b } = await pair();
    cloud.gists.get(a.engine.gistId!)!['device-00.json'] = '{"docs": oops';
    a.read(DOC, 40, 2000);
    await a.engine.sync();
    await b.engine.sync();
    expect(b.at(DOC)).toBe(40);
  });

  describe('timing', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('uploads soon after pausing and at most once a minute while playing', async () => {
      const { cloud, a } = await pair();
      const start = cloud.writes;
      a.read(DOC, 5, 2000);
      for (let s = 0; s < 30; s++) {
        a.engine.localChange(true);
        await vi.advanceTimersByTimeAsync(1000);
      }
      expect(cloud.writes).toBe(start);
      a.engine.localChange(false);
      await vi.advanceTimersByTimeAsync(1600);
      expect(cloud.writes).toBe(start + 1);
    });
  });
});

describe('GistStore', () => {
  const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers }));
  const kind = async (f: ReturnType<typeof reply>, call: (g: GistStore) => Promise<unknown>) => call(new GistStore(TOKEN, f as unknown as typeof fetch)).then(() => 'ok', (e: SyncError) => e.kind);

  it('creates secret gists and writes only the files it is given', async () => {
    const f = reply(200, { id: 'x', public: false, files: {} });
    const g = new GistStore(TOKEN, f as unknown as typeof fetch);
    await g.create({ [MARKER_FILE]: '{}' });
    await g.write('x', { 'device-1.json': '{}' });
    const [create, write] = f.mock.calls;
    expect(JSON.parse(create[1]!.body as string)).toMatchObject({ public: false });
    expect(write[0]).toBe('https://api.github.com/gists/x');
    expect(write[1]).toMatchObject({ method: 'PATCH', cache: 'no-store', credentials: 'omit' });
    expect(JSON.parse(write[1]!.body as string)).toEqual({ files: { 'device-1.json': { content: '{}' } } });
  });

  it('only picks up its own secret gist', async () => {
    const f = reply(200, [
      { id: 'a', public: true, files: { [MARKER_FILE]: {} } },
      { id: 'b', public: false, files: { 'notes.md': {} } },
      { id: 'c', public: false, files: { [MARKER_FILE]: {} } },
    ]);
    expect(await new GistStore(TOKEN, f as unknown as typeof fetch).find()).toBe('c');
  });

  it.each([
    [401, {}, 'auth'],
    [403, {}, 'permission'],
    [403, { 'x-ratelimit-remaining': '0' }, 'rate'],
    [403, { 'retry-after': '60' }, 'rate'],
    [429, {}, 'rate'],
    [404, {}, 'missing'],
    [409, {}, 'server'],
    [500, {}, 'server'],
  ])('explains status %i %o as %s', async (status, headers, expected) => {
    expect(await kind(reply(status, {}, headers as Record<string, string>), (g) => g.read('x'))).toBe(expected);
  });

  it('treats a 404 on writing as a missing permission, and no connection as offline', async () => {
    expect(await kind(reply(404), (g) => g.write('x', {}))).toBe('permission');
    const offline = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await kind(offline as unknown as ReturnType<typeof reply>, (g) => g.read('x'))).toBe('network');
  });

  it('refuses truncated data instead of losing it', async () => {
    const f = reply(200, { id: 'x', public: false, files: { 'device-1.json': { content: '{', truncated: true } } });
    expect(await kind(f, (g) => g.read('x'))).toBe('data');
  });
});

describe('tokens in this file', () => {
  it('are shaped like real ones', () => expect(parseSetupCode(TOKEN)).toEqual({ token: TOKEN }));
});
