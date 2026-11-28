/** Minimal GitHub Gist client used as the sync store. */

export type SyncErrorKind = 'auth' | 'permission' | 'missing' | 'rate' | 'network' | 'server' | 'data';

export class SyncError extends Error {
  constructor(
    readonly kind: SyncErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export interface RemoteStore {
  /** Finds an existing sync gist, if this token is able to list it. */
  find(): Promise<string | undefined>;
  create(files: Record<string, string>): Promise<string>;
  read(id: string): Promise<Record<string, string>>;
  /** Writes the given files and leaves all others untouched. */
  write(id: string, files: Record<string, string>, opts?: { keepalive?: boolean }): Promise<void>;
}

export const MARKER_FILE = 'rsvp-reader-sync.json';
const API = 'https://api.github.com';
const KEEPALIVE_LIMIT = 60_000; // browsers cap keepalive bodies at 64 KB

interface GistJson {
  id: string;
  public: boolean;
  files: Record<string, { content?: string; truncated?: boolean } | null>;
}

const enc = encodeURIComponent;

export class GistStore implements RemoteStore {
  constructor(
    private readonly token: string,
    private readonly fetchFn: typeof fetch = (...args) => fetch(...args),
  ) {}

  async find(): Promise<string | undefined> {
    const gists = await this.request<GistJson[]>('GET', '/gists?per_page=100');
    return gists.find((g) => !g.public && MARKER_FILE in g.files)?.id;
  }

  async create(files: Record<string, string>): Promise<string> {
    const body = { description: 'RSVP Reader: synced reading positions', public: false, files: wrap(files) };
    return (await this.request<GistJson>('POST', '/gists', body)).id;
  }

  async read(id: string): Promise<Record<string, string>> {
    const gist = await this.request<GistJson>('GET', `/gists/${enc(id)}`);
    const out: Record<string, string> = {};
    for (const [name, file] of Object.entries(gist.files)) {
      if (file?.truncated) throw new SyncError('data', 'The sync data on GitHub is too large to read.');
      if (typeof file?.content === 'string') out[name] = file.content;
    }
    return out;
  }

  async write(id: string, files: Record<string, string>, opts: { keepalive?: boolean } = {}): Promise<void> {
    await this.request('PATCH', `/gists/${enc(id)}`, { files: wrap(files) }, opts.keepalive);
  }

  private async request<T>(method: string, path: string, body?: unknown, keepalive = false): Promise<T> {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    let res: Response;
    try {
      res = await this.fetchFn(API + path, {
        method,
        body: payload,
        keepalive: keepalive && (payload?.length ?? 0) < KEEPALIVE_LIMIT,
        cache: 'no-store', // GitHub marks gists cacheable for a minute
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(payload ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch {
      throw new SyncError('network', 'Can’t reach GitHub. Progress will sync when you’re back online.');
    }
    if (!res.ok) throw toError(res, method);
    try {
      return (await res.json()) as T;
    } catch {
      throw new SyncError('server', 'GitHub sent an unexpected reply. Will try again.');
    }
  }
}

function wrap(files: Record<string, string>) {
  return Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }]));
}

function toError(res: Response, method: string): SyncError {
  const noAccess = 'This token can’t write gists. Create one with the Gists permission.';
  if (res.status === 401) return new SyncError('auth', 'GitHub rejected the token. It may have expired or been revoked.');
  if (res.status === 429 || (res.status === 403 && (res.headers.get('retry-after') || res.headers.get('x-ratelimit-remaining') === '0'))) {
    return new SyncError('rate', 'GitHub is limiting requests. Will try again shortly.');
  }
  if (res.status === 403) return new SyncError('permission', noAccess);
  if (res.status === 404) {
    return method === 'GET'
      ? new SyncError('missing', 'The sync gist wasn’t found on GitHub. It may have been deleted.')
      : new SyncError('permission', noAccess);
  }
  if (res.status === 422) return new SyncError('data', 'GitHub refused the sync data.');
  return new SyncError('server', `GitHub had a problem (${res.status}). Will try again.`);
}
