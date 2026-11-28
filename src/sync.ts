/**
 * Keeps reading progress in step across devices. Every device writes only its
 * own file in the shared gist and reads everyone's, so devices can't overwrite
 * each other; merging is "latest change wins" per document.
 */
import { GistStore, MARKER_FILE, SyncError, type RemoteStore } from './gist';
import {
  isNewer,
  isSyncableId,
  makeSetupCode,
  mergeProgress,
  parseProgress,
  parseSetupCode,
  serializeProgress,
  type ProgressMap,
  type ProgressRecord,
} from './progress';

export interface LocalProgress extends ProgressRecord {
  id: string;
}

/** What the engine needs from the app. */
export interface SyncHost {
  /** Saves the open document's position, then lists progress for the library. */
  list(): Promise<LocalProgress[]>;
  /** Another device has newer progress for a document in this library. */
  apply(id: string, rec: ProgressRecord): Promise<void>;
  onStatus(status: SyncStatus): void;
}

export type SyncStatus =
  | { state: 'off' }
  | { state: 'syncing' }
  | { state: 'ok'; at: number }
  | { state: 'error'; message: string; needsToken: boolean };

export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

interface Config {
  token: string;
  gistId: string;
  deviceId: string;
}

const CONFIG_KEY = 'rsvp-reader:sync';
const PROGRESS_KEY = 'rsvp-reader:sync-progress';
const DEVICE_FILE = /^device-[0-9a-f]+\.json$/;
const MARKER = JSON.stringify({ app: 'RSVP Reader', note: 'Reading positions synced by RSVP Reader.' });

const PAUSED_DELAY = 1500;
const PLAYING_DELAY = 60_000;
const RETRY_DELAY = 60_000;

function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class SyncEngine {
  private config: Config | null = null;
  /** Newest progress seen anywhere, including documents not in this library. */
  private known: ProgressMap = new Map();
  /** This device has changes GitHub hasn't seen. */
  private dirty = false;
  private halted = false;
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private timerDue = 0;

  constructor(
    private readonly host: SyncHost,
    private readonly kv: KeyValue,
    private readonly open: (token: string) => RemoteStore = (token) => new GistStore(token),
  ) {
    this.load();
  }

  get enabled(): boolean {
    return this.config !== null;
  }

  get gistId(): string | undefined {
    return this.config?.gistId;
  }

  get setupCode(): string | undefined {
    return this.config ? makeSetupCode(this.config.gistId, this.config.token) : undefined;
  }

  /** Progress another device has recorded for a document, if any. */
  lookup(id: string): ProgressRecord | undefined {
    return this.known.get(id);
  }

  /**
   * Connects with a GitHub token or a setup code from another device. Nothing
   * is saved unless reading and writing both work.
   */
  async connect(input: string): Promise<void> {
    const creds = parseSetupCode(input);
    if (!creds) throw new SyncError('auth', 'That doesn’t look like a GitHub token or a setup code.');
    const remote = this.open(creds.token);
    const deviceId = this.config?.deviceId ?? randomId();
    const own = { [`device-${deviceId}.json`]: serializeProgress(this.known) };

    let gistId = creds.gistId ?? this.config?.gistId ?? (await remote.find());
    if (gistId) {
      const files = await remote.read(gistId);
      if (!(MARKER_FILE in files)) throw new SyncError('missing', 'That gist wasn’t created by RSVP Reader.');
      await remote.write(gistId, own);
    } else {
      gistId = await remote.create({ [MARKER_FILE]: MARKER, ...own });
    }

    this.config = { token: creds.token, gistId, deviceId };
    this.dirty = true;
    this.halted = false;
    this.save();
    await this.sync();
  }

  /** Forgets the token on this device. Data on GitHub stays. */
  disconnect(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.config = null;
    this.known = new Map();
    this.dirty = false;
    this.halted = false;
    this.kv.remove(CONFIG_KEY);
    this.kv.remove(PROGRESS_KEY);
    this.host.onStatus({ state: 'off' });
  }

  /** Schedules an upload after a local change: soon when paused, rarely while playing. */
  localChange(playing: boolean): void {
    if (this.config && !this.halted) this.schedule(playing ? PLAYING_DELAY : PAUSED_DELAY);
  }

  /** Background sync: skipped if one is running or GitHub has rejected the token. */
  async auto(): Promise<void> {
    if (!this.halted && !this.running) await this.sync();
  }

  /** Full two-way sync. Calls made during a sync run one more afterwards. */
  async sync(): Promise<void> {
    if (!this.config) return;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    clearTimeout(this.timer);
    this.timer = undefined;
    this.running = this.loop().finally(() => (this.running = null));
    return this.running;
  }

  /** Upload only, in a way that can outlive the page being closed. */
  async flush(): Promise<void> {
    if (!this.config || this.halted || this.running) return;
    const config = this.config;
    try {
      await this.absorb(config, await this.host.list());
      await this.upload(config, true);
    } catch {
      // Still marked dirty, so the next sync sends it.
    }
  }

  private async loop(): Promise<void> {
    do {
      this.again = false;
      const config = this.config;
      if (!config) return;
      this.host.onStatus({ state: 'syncing' });
      try {
        await this.once(config);
        if (this.config === config) this.host.onStatus({ state: 'ok', at: Date.now() });
      } catch (err) {
        if (this.config !== config) return;
        this.fail(err);
        return;
      }
    } while (this.again);
  }

  private async once(config: Config): Promise<void> {
    const local = await this.host.list();
    await this.absorb(config, local);

    const files = await this.open(config.token).read(config.gistId);
    if (this.config !== config) return;
    let learned = false;
    for (const [name, text] of Object.entries(files)) {
      if (DEVICE_FILE.test(name)) learned = mergeProgress(this.known, parseProgress(text)) || learned;
    }
    if (learned) this.save();

    for (const item of local) {
      const rec = this.known.get(item.id);
      if (rec && isNewer(rec, item)) await this.host.apply(item.id, rec);
    }
    await this.upload(config, false);
    this.halted = false;
  }

  private async absorb(config: Config, local: LocalProgress[]): Promise<void> {
    if (this.config !== config) return;
    let changed = false;
    for (const { id, p, w, t } of local) {
      if (t > 0 && isSyncableId(id) && isNewer({ p, w, t }, this.known.get(id))) {
        this.known.set(id, { p, w, t });
        changed = true;
      }
    }
    if (changed) {
      this.dirty = true;
      this.save();
    }
  }

  private async upload(config: Config, keepalive: boolean): Promise<void> {
    if (!this.dirty || this.config !== config) return;
    const body = serializeProgress(this.known);
    await this.open(config.token).write(config.gistId, { [`device-${config.deviceId}.json`]: body }, { keepalive });
    if (this.config !== config) return;
    // Something may have changed while the request was in flight.
    this.dirty = serializeProgress(this.known) !== body;
    this.save();
  }

  private fail(err: unknown): void {
    const kind = err instanceof SyncError ? err.kind : 'server';
    const message = err instanceof SyncError ? err.message : 'Sync failed unexpectedly. Will try again.';
    if (!(err instanceof SyncError)) console.error(err);
    const permanent = kind === 'auth' || kind === 'permission' || kind === 'missing' || kind === 'data';
    this.halted = permanent;
    if (!permanent) this.schedule(RETRY_DELAY);
    this.host.onStatus({ state: 'error', message, needsToken: kind === 'auth' || kind === 'permission' });
  }

  private schedule(delay: number): void {
    const due = Date.now() + delay;
    if (this.timer !== undefined && this.timerDue <= due) return;
    clearTimeout(this.timer);
    this.timerDue = due;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!this.halted) void this.sync();
    }, delay);
  }

  private load(): void {
    try {
      const c = JSON.parse(this.kv.get(CONFIG_KEY) ?? 'null') as (Config & { dirty?: boolean }) | null;
      const creds = c && parseSetupCode(makeSetupCode(c.gistId, c.token));
      if (!c || !creds?.gistId || !/^[0-9a-f]+$/.test(c.deviceId)) return;
      this.config = { token: creds.token, gistId: creds.gistId, deviceId: c.deviceId };
      this.dirty = c.dirty === true;
      this.known = parseProgress(this.kv.get(PROGRESS_KEY) ?? '');
    } catch {
      // Unreadable settings: sync stays off.
    }
  }

  private save(): void {
    if (!this.config) return;
    this.kv.set(CONFIG_KEY, JSON.stringify({ ...this.config, dirty: this.dirty }));
    this.kv.set(PROGRESS_KEY, serializeProgress(this.known));
  }
}
