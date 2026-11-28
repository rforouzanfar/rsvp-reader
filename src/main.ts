import './styles.css';
import { tokenize, pageStartIndices, type Token } from './text';
import { RsvpPlayer, type PlayerOptions, type PlayerState } from './player';
import { averagePaceFactor, splitAtPivot } from './timing';
import * as store from './storage';
import { clampWpm, loadSettings, saveSettings, WPM_STEP, type Settings, type ThemeSetting } from './settings';
import { displayName, formatDuration, plural } from './format';
import { SAMPLE_PAGES, SAMPLE_TITLE } from './sample';
import { exitApp, initNative, registerServiceWorker, setKeepAwake } from './platform';
import { sha256 } from './hash';
import { nextTimestamp, positionIn, positionTime, type ProgressRecord } from './progress';
import { SyncEngine, type KeyValue, type SyncStatus } from './sync';

// ---------- DOM ----------

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id} is missing from index.html`);
  return node as T;
}

const ui = {
  backBtn: byId<HTMLButtonElement>('back-btn'),
  docTitle: byId('doc-title'),
  themeBtn: byId<HTMLButtonElement>('theme-btn'),
  libraryView: byId('library-view'),
  dropzone: byId('dropzone'),
  browseBtn: byId<HTMLButtonElement>('browse-btn'),
  sampleBtn: byId<HTMLButtonElement>('sample-btn'),
  fileInput: byId<HTMLInputElement>('file-input'),
  importStatus: byId('import-status'),
  docList: byId('doc-list'),
  emptyLibrary: byId('empty-library'),
  readerView: byId('reader-view'),
  stage: byId('stage'),
  word: byId('word'),
  stageHint: byId('stage-hint'),
  context: byId('context'),
  seek: byId<HTMLInputElement>('seek'),
  pageInput: byId<HTMLInputElement>('page-input'),
  pageTotal: byId('page-total'),
  statPct: byId('stat-pct'),
  statLeft: byId('stat-left'),
  playBtn: byId<HTMLButtonElement>('play-btn'),
  prevWord: byId<HTMLButtonElement>('prev-word'),
  nextWord: byId<HTMLButtonElement>('next-word'),
  prevSentence: byId<HTMLButtonElement>('prev-sentence'),
  nextSentence: byId<HTMLButtonElement>('next-sentence'),
  wpm: byId<HTMLInputElement>('wpm'),
  wpmValue: byId<HTMLOutputElement>('wpm-value'),
  chunk: byId<HTMLSelectElement>('chunk'),
  fontFamily: byId<HTMLSelectElement>('font-family'),
  fontSize: byId<HTMLInputElement>('font-size'),
  fontSizeValue: byId<HTMLOutputElement>('font-size-value'),
  smartPauses: byId<HTMLInputElement>('smart-pauses'),
  rampUp: byId<HTMLInputElement>('ramp-up'),
  sync: byId<HTMLDetailsElement>('sync'),
  syncStatus: byId('sync-status'),
  syncOn: byId('sync-on'),
  syncCopy: byId<HTMLButtonElement>('sync-copy'),
  syncNow: byId<HTMLButtonElement>('sync-now'),
  syncOff: byId<HTMLButtonElement>('sync-off-btn'),
  syncCode: byId<HTMLInputElement>('sync-code'),
  syncGist: byId<HTMLAnchorElement>('sync-gist'),
  syncForm: byId<HTMLFormElement>('sync-form'),
  syncIntro: byId('sync-intro'),
  syncSteps: byId('sync-steps'),
  syncInput: byId<HTMLInputElement>('sync-input'),
  syncConnect: byId<HTMLButtonElement>('sync-connect'),
  syncError: byId('sync-error'),
  remote: byId('remote'),
  remoteText: byId('remote-text'),
  remoteGo: byId<HTMLButtonElement>('remote-go'),
  remoteStay: byId<HTMLButtonElement>('remote-stay'),
};

const wordParts = {
  pre: ui.word.querySelector<HTMLElement>('.pre')!,
  pivot: ui.word.querySelector<HTMLElement>('.pivot')!,
  post: ui.word.querySelector<HTMLElement>('.post')!,
};

const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICONS = {
  play: svg('<path class="fill" d="M8 5.6v12.8a1 1 0 0 0 1.52.85l10.2-6.4a1 1 0 0 0 0-1.7L9.52 4.75A1 1 0 0 0 8 5.6z" stroke="none"/>'),
  pause: svg('<rect class="fill" x="6" y="5" width="4" height="14" rx="1" stroke="none"/><rect class="fill" x="14" y="5" width="4" height="14" rx="1" stroke="none"/>'),
  replay: svg('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'),
  auto: svg('<circle cx="12" cy="12" r="8"/><path class="fill" d="M12 4a8 8 0 0 1 0 16z" stroke="none"/>'),
  light: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  dark: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
} as const;

// ---------- State ----------

interface ReaderDoc {
  /** null for the built-in sample, which isn't saved. */
  id: string | null;
  name: string;
  tokens: Token[];
  pageStarts: number[];
  pageCount: number;
  /** Cached average time per word, in base-word units, keyed by smartPauses. */
  pace: Map<boolean, number>;
  /** Last position saved or received, and when it changed. */
  savedPosition: number;
  positionAt: number;
  /** Read or moved in since it was opened. */
  touched: boolean;
  /** A different position from another device, awaiting the reader's choice. */
  remote: ProgressRecord | null;
}

let settings: Settings = loadSettings();
let doc: ReaderDoc | null = null;
let player: RsvpPlayer | null = null;
let saveTimer: number | undefined;

const playerOptions = (): PlayerOptions => ({
  wpm: settings.wpm,
  chunkSize: settings.chunkSize,
  smartPauses: settings.smartPauses,
  rampUp: settings.rampUp,
});

// ---------- Settings ----------

const NEXT_THEME: Record<ThemeSetting, ThemeSetting> = { auto: 'light', light: 'dark', dark: 'auto' };

function syncSettingsUI(): void {
  ui.wpm.value = String(settings.wpm);
  ui.wpmValue.textContent = String(settings.wpm);
  ui.chunk.value = String(settings.chunkSize);
  ui.fontFamily.value = settings.fontFamily;
  ui.fontSize.value = String(settings.fontSize);
  ui.fontSizeValue.textContent = String(settings.fontSize);
  ui.smartPauses.checked = settings.smartPauses;
  ui.rampUp.checked = settings.rampUp;

  const root = document.documentElement;
  root.style.setProperty('--word-size', `${settings.fontSize}px`);
  root.dataset.wordFont = settings.fontFamily;
  if (settings.theme === 'auto') delete root.dataset.theme;
  else root.dataset.theme = settings.theme;

  ui.themeBtn.innerHTML = ICONS[settings.theme];
  const label = `Theme: ${settings.theme}. Click for ${NEXT_THEME[settings.theme]}.`;
  ui.themeBtn.setAttribute('aria-label', label);
  ui.themeBtn.title = label;
}

function updateSettings(patch: Partial<Settings>): void {
  settings = { ...settings, ...patch };
  saveSettings(settings);
  syncSettingsUI();
  if (player) {
    player.setOptions(playerOptions());
    renderProgress(player.state());
  }
}

// ---------- Rendering ----------

function renderWord(frame: readonly Token[]): void {
  if (frame.length === 1) {
    ui.word.classList.remove('chunk');
    const [pre, pivot, post] = splitAtPivot(frame[0].text);
    wordParts.pre.textContent = pre;
    wordParts.pivot.textContent = pivot;
    wordParts.post.textContent = post;
  } else {
    ui.word.classList.add('chunk');
    wordParts.pre.textContent = frame.map((t) => t.text).join(' ');
    wordParts.pivot.textContent = '';
    wordParts.post.textContent = '';
  }
}

function paceFactor(d: ReaderDoc): number {
  let f = d.pace.get(settings.smartPauses);
  if (f === undefined) {
    f = averagePaceFactor(d.tokens, settings.smartPauses);
    d.pace.set(settings.smartPauses, f);
  }
  return f;
}

function renderProgress(state: PlayerState): void {
  if (!doc) return;
  const { position, total } = state;
  ui.seek.max = String(Math.max(0, total - 1));
  ui.seek.value = String(position);

  const page = (doc.tokens[position]?.page ?? 0) + 1;
  if (document.activeElement !== ui.pageInput) ui.pageInput.value = String(page);

  const pct = total > 1 ? Math.round((position / (total - 1)) * 100) : 100;
  ui.statPct.textContent = `${pct}%`;
  const msLeft = (total - position) * (60000 / settings.wpm) * paceFactor(doc);
  ui.statLeft.textContent = `${formatDuration(msLeft)} left`;
}

const CONTEXT_RADIUS = 45;

function renderContext(state: PlayerState): void {
  if (!doc) return;
  const { tokens } = doc;
  const from = Math.max(0, state.position - CONTEXT_RADIUS);
  const to = Math.min(tokens.length, state.position + CONTEXT_RADIUS);
  const currentEnd = state.position + state.frame.length;

  const paragraphs: HTMLParagraphElement[] = [];
  let p = document.createElement('p');
  if (from > 0) p.append('… ');
  let current: HTMLElement | null = null;
  for (let i = from; i < to; i++) {
    const span = document.createElement('span');
    span.textContent = tokens[i].text;
    span.dataset.i = String(i);
    if (i >= state.position && i < currentEnd) {
      span.className = 'current';
      current ??= span;
    }
    p.append(span, ' ');
    if (tokens[i].paragraphEnd && i < to - 1) {
      paragraphs.push(p);
      p = document.createElement('p');
    }
  }
  if (to < tokens.length) p.append('…');
  paragraphs.push(p);
  ui.context.replaceChildren(...paragraphs);

  if (current) {
    ui.context.scrollTop = current.offsetTop - ui.context.clientHeight / 2 + current.offsetHeight / 2;
  }
}

function onPlayerUpdate(state: PlayerState): void {
  renderWord(state.frame);
  renderProgress(state);

  const wasPlaying = document.body.classList.contains('playing');
  document.body.classList.toggle('playing', state.playing);
  setKeepAwake(state.playing);

  ui.playBtn.innerHTML = state.playing ? ICONS.pause : state.finished ? ICONS.replay : ICONS.play;
  const label = state.playing ? 'Pause' : state.finished ? 'Read again from the start' : 'Play';
  ui.playBtn.setAttribute('aria-label', label);

  if (state.finished) ui.stageHint.textContent = 'The end. Press Space to read again.';
  else if (!state.playing && state.position === 0) ui.stageHint.textContent = 'Press Space or click here to start';
  else ui.stageHint.textContent = '';

  ui.context.classList.toggle('visible', !state.playing);
  if (!state.playing) renderContext(state);

  if (doc && state.playing) doc.touched = true;
  if (wasPlaying && !state.playing) void flushPosition();
  else schedulePositionSave();
}

// ---------- Position persistence ----------

async function flushPosition(): Promise<void> {
  window.clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!doc?.id || !player || player.position === doc.savedPosition) return;
  // Only a real move gets a new timestamp, so merely opening a document
  // never outranks progress made on another device.
  doc.savedPosition = player.position;
  // It does outrank everything seen so far, even from a device whose clock is ahead.
  doc.positionAt = nextTimestamp(Date.now(), Math.max(doc.positionAt, sync.lookup(doc.id)?.t ?? 0));
  doc.touched = true;
  const playing = player.isPlaying;
  try {
    await store.updateMeta(doc.id, {
      position: doc.savedPosition,
      positionAt: doc.positionAt,
      wordCount: doc.tokens.length,
      lastOpenedAt: Date.now(),
    });
    sync.localChange(playing);
  } catch (err) {
    console.error(err);
  }
}

function schedulePositionSave(): void {
  if (!doc?.id || saveTimer !== undefined) return;
  saveTimer = window.setTimeout(() => void flushPosition(), 1500);
}

// ---------- Sync ----------

const localKv: KeyValue = {
  get: (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch (err) {
      console.warn('Sync settings could not be saved:', err);
    }
  },
  remove: (key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // Nothing was stored.
    }
  },
};

const sync = new SyncEngine(
  {
    async list() {
      await flushPosition();
      const docs = await store.listDocs();
      return docs.map((d) => ({ id: d.id, p: d.position, w: d.wordCount, t: positionTime(d) }));
    },
    async apply(id, rec) {
      if (doc?.id === id && player) offerRemote(rec);
      else if ((await store.applyRemotePosition(id, rec)) && !doc) await renderLibrary();
    },
    onStatus: renderSyncStatus,
  },
  localKv,
);

/** Another device has newer progress for the document that's open. */
function offerRemote(rec: ProgressRecord): void {
  // While playing, this device is the one being read on.
  if (!doc || !player || player.isPlaying || rec.t <= doc.positionAt) return;
  const position = positionIn(rec, doc.tokens.length);
  if (position === player.position || (!doc.touched && player.position === doc.savedPosition)) {
    adoptRemote(rec, position);
    return;
  }
  doc.remote = rec;
  const pct = Math.round((position / Math.max(1, doc.tokens.length - 1)) * 100);
  ui.remoteText.textContent = `Another device is at page ${doc.tokens[position].page + 1} (${pct}%).`;
  ui.remote.hidden = false;
}

/** Takes over another device's position as is, without marking it a local change. */
function adoptRemote(rec: ProgressRecord, position: number): void {
  if (!doc?.id || !player) return;
  doc.savedPosition = position;
  doc.positionAt = rec.t;
  hideRemote();
  if (player.position !== position) player.seek(position);
  store.updateMeta(doc.id, { position, positionAt: rec.t, wordCount: doc.tokens.length }).catch(console.error);
}

function hideRemote(): void {
  if (doc) doc.remote = null;
  ui.remote.hidden = true;
}

/** Keeps this device's position and tells the others about it. */
async function stayHere(): Promise<void> {
  if (!doc?.id || !player || !doc.remote) return;
  doc.positionAt = nextTimestamp(Date.now(), Math.max(doc.positionAt, doc.remote.t));
  doc.savedPosition = player.position;
  hideRemote();
  await store.updateMeta(doc.id, { position: doc.savedPosition, positionAt: doc.positionAt, wordCount: doc.tokens.length });
  sync.localChange(false);
}

function renderSyncStatus(status: SyncStatus): void {
  const on = status.state !== 'off';
  const needsToken = status.state === 'error' && status.needsToken;
  ui.syncOn.hidden = !on;
  ui.syncForm.hidden = on && !needsToken;
  ui.syncIntro.hidden = on;
  ui.syncSteps.hidden = false;
  ui.syncNow.disabled = status.state === 'syncing';
  if (sync.gistId) ui.syncGist.href = `https://gist.github.com/${sync.gistId}`;
  if (!on) ui.syncCode.hidden = true;
  ui.syncStatus.dataset.state = status.state;
  ui.syncStatus.textContent =
    status.state === 'off'
      ? 'Off'
      : status.state === 'syncing'
        ? 'Syncing…'
        : status.state === 'ok'
          ? `Synced at ${new Date(status.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
          : status.message;
}

async function connectSync(): Promise<void> {
  ui.syncError.textContent = '';
  ui.syncConnect.disabled = true;
  ui.syncConnect.textContent = 'Connecting…';
  try {
    await sync.connect(ui.syncInput.value);
    ui.syncInput.value = '';
  } catch (err) {
    ui.syncError.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    ui.syncConnect.disabled = false;
    ui.syncConnect.textContent = 'Connect';
  }
}

async function copySetupCode(): Promise<void> {
  const code = sync.setupCode;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    ui.syncCopy.textContent = 'Copied';
    window.setTimeout(() => (ui.syncCopy.textContent = 'Copy setup code'), 2000);
  } catch {
    // Clipboard blocked: show the code so it can be copied by hand.
    ui.syncCode.value = code;
    ui.syncCode.hidden = false;
    ui.syncCode.select();
  }
}

// ---------- Views ----------

function openReader(source: { id: string | null; name: string; pages: string[]; position: number; positionAt?: number }): void {
  const tokens = tokenize(source.pages);
  if (tokens.length === 0) return;
  const position = Math.min(source.position, tokens.length - 1);

  closePlayer();
  doc = {
    id: source.id,
    name: source.name,
    tokens,
    pageCount: source.pages.length,
    pageStarts: pageStartIndices(tokens, source.pages.length),
    pace: new Map(),
    savedPosition: position,
    positionAt: source.positionAt ?? 0,
    touched: false,
    remote: null,
  };
  ui.remote.hidden = true;
  player = new RsvpPlayer(tokens, playerOptions(), onPlayerUpdate);

  ui.pageTotal.textContent = String(doc.pageCount);
  ui.pageInput.max = String(doc.pageCount);
  ui.docTitle.textContent = doc.name;
  document.title = `${doc.name} · RSVP Reader`;
  ui.libraryView.hidden = true;
  ui.readerView.hidden = false;
  ui.backBtn.hidden = false;
  window.scrollTo(0, 0);

  player.seek(position);
  if (!history.state?.reader) history.pushState({ reader: true }, '');
}

function closePlayer(): void {
  if (!player) return;
  player.pause();
  void flushPosition();
  player.destroy();
  player = null;
}

function closeReader(): void {
  closePlayer();
  hideRemote();
  doc = null;
  document.body.classList.remove('playing');
  setKeepAwake(false);
  ui.docTitle.textContent = '';
  document.title = 'RSVP Reader';
  ui.readerView.hidden = true;
  ui.libraryView.hidden = false;
  ui.backBtn.hidden = true;
  void renderLibrary();
}

/** Leave the reader through history so the browser's back button agrees. */
function requestCloseReader(): void {
  if (history.state?.reader) history.back();
  else closeReader();
}

async function openStoredDoc(id: string): Promise<void> {
  const [meta, pages] = await Promise.all([store.getDoc(id), store.getPages(id)]);
  if (!meta || !pages) {
    statusRow('Library').fail('That document could not be loaded. Try adding it again.');
    return;
  }
  openReader({ id, name: meta.name, pages, position: meta.position, positionAt: positionTime(meta) });
  store.updateMeta(id, { lastOpenedAt: Date.now() }).catch(console.error);
  void sync.auto();
}

// ---------- Library ----------

async function renderLibrary(): Promise<void> {
  const docs = await store.listDocs();
  ui.docList.replaceChildren(...docs.map(renderDocItem));
  ui.emptyLibrary.hidden = docs.length > 0;
}

function renderDocItem(d: store.DocMeta): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'doc';

  const pct = d.wordCount > 1 ? Math.round((d.position / (d.wordCount - 1)) * 100) : 0;
  const status = pct >= 100 ? 'finished' : pct > 0 ? `${pct}% read` : 'not started';
  const left = formatDuration(((d.wordCount - d.position) / settings.wpm) * 60000);

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'doc-open';
  const name = document.createElement('span');
  name.className = 'doc-name';
  name.textContent = d.name;
  const meta = document.createElement('span');
  meta.className = 'doc-meta';
  meta.textContent = [plural(d.pageCount, 'page'), plural(d.wordCount, 'word'), status, `about ${left} left`].join(' · ');
  const bar = document.createElement('span');
  bar.className = 'doc-bar';
  const fill = document.createElement('span');
  fill.style.width = `${pct}%`;
  bar.append(fill);
  open.append(name, meta, bar);
  open.addEventListener('click', () => void openStoredDoc(d.id));

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'icon-btn doc-delete';
  del.innerHTML = ICONS.trash;
  del.title = 'Remove from library';
  del.setAttribute('aria-label', `Remove ${d.name} from library`);
  del.addEventListener('click', async () => {
    const kept = sync.enabled ? 'Your synced reading position is kept.' : 'Your reading position will be lost.';
    if (!confirm(`Remove “${d.name}” from your library? ${kept}`)) return;
    await store.deleteDoc(d.id);
    await renderLibrary();
  });

  li.append(open, del);
  return li;
}

function statusRow(name: string) {
  const li = document.createElement('li');
  li.className = 'status';
  const label = document.createElement('span');
  label.className = 'status-name';
  label.textContent = name;
  const msg = document.createElement('span');
  msg.className = 'status-msg';
  li.append(label, msg);
  ui.importStatus.append(li);
  const set = (state: string, text: string) => {
    li.dataset.state = state;
    msg.textContent = text;
  };
  return {
    progress: (text: string) => set('working', text),
    done: (text: string) => set('done', text),
    fail: (text: string) => set('error', text),
  };
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

async function fileId(buf: ArrayBuffer, file: File): Promise<string> {
  try {
    const hash = await sha256(buf);
    return Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return `f:${file.name}:${file.size}:${file.lastModified}`;
  }
}

async function importFiles(files: File[]): Promise<void> {
  ui.importStatus.replaceChildren();
  let lastId: string | null = null;

  for (const file of files) {
    const row = statusRow(file.name);
    if (!isPdf(file)) {
      row.fail('Not a PDF file');
      continue;
    }
    try {
      row.progress('Reading file…');
      const buf = await file.arrayBuffer();
      const id = await fileId(buf, file);
      if (await store.getDoc(id)) {
        row.done('Already in your library');
        lastId = id;
        continue;
      }
      row.progress('Loading PDF engine…');
      const { extractPdfText } = await import('./pdf');
      const pages = await extractPdfText(buf, (n, total) => row.progress(`Extracting text: page ${n} of ${total}`));
      const wordCount = tokenize(pages).length;
      if (wordCount === 0) {
        throw new Error('No selectable text found. This PDF is probably scanned images; run it through OCR first.');
      }
      const now = Date.now();
      const synced = sync.lookup(id);
      await store.putDoc(
        {
          id,
          name: displayName(file.name),
          size: file.size,
          pageCount: pages.length,
          wordCount,
          position: synced ? positionIn(synced, wordCount) : 0,
          positionAt: synced?.t ?? 0,
          addedAt: now,
          lastOpenedAt: now,
        },
        pages,
      );
      row.done(`${plural(pages.length, 'page')} · ${plural(wordCount, 'word')}`);
      lastId = id;
    } catch (err) {
      console.error(err);
      row.fail(err instanceof Error ? err.message : String(err));
    }
  }

  await renderLibrary();
  if (files.length === 1 && lastId) await openStoredDoc(lastId);
  else void sync.auto();
}

// ---------- Events ----------

function seekToPage(): void {
  if (!doc || !player) return;
  const page = Math.min(doc.pageCount, Math.max(1, Math.round(Number(ui.pageInput.value) || 1)));
  player.seek(doc.pageStarts[page - 1]);
}

ui.backBtn.addEventListener('click', requestCloseReader);
ui.themeBtn.addEventListener('click', () => updateSettings({ theme: NEXT_THEME[settings.theme] }));
ui.browseBtn.addEventListener('click', () => ui.fileInput.click());
// The whole drop zone opens the file picker (handy on phones).
ui.dropzone.addEventListener('click', (e) => {
  if (!(e.target as HTMLElement).closest('button')) ui.fileInput.click();
});
ui.sampleBtn.addEventListener('click', () => openReader({ id: null, name: SAMPLE_TITLE, pages: SAMPLE_PAGES, position: 0 }));
ui.fileInput.addEventListener('change', () => {
  const files = Array.from(ui.fileInput.files ?? []);
  ui.fileInput.value = '';
  if (files.length) void importFiles(files);
});

ui.stage.addEventListener('click', () => player?.toggle());
ui.playBtn.addEventListener('click', () => player?.toggle());
ui.prevWord.addEventListener('click', () => player?.prev());
ui.nextWord.addEventListener('click', () => player?.next());
ui.prevSentence.addEventListener('click', () => player?.prevSentence());
ui.nextSentence.addEventListener('click', () => player?.nextSentence());
ui.seek.addEventListener('input', () => player?.seek(Number(ui.seek.value)));
ui.pageInput.addEventListener('change', () => {
  seekToPage();
  ui.pageInput.blur();
});
ui.context.addEventListener('click', (e) => {
  const span = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
  if (span && player) player.seek(Number(span.dataset.i));
});

ui.wpm.addEventListener('input', () => updateSettings({ wpm: clampWpm(Number(ui.wpm.value)) }));
ui.fontSize.addEventListener('input', () => updateSettings({ fontSize: Number(ui.fontSize.value) }));
ui.chunk.addEventListener('change', () => updateSettings({ chunkSize: Number(ui.chunk.value) }));
ui.fontFamily.addEventListener('change', () => updateSettings({ fontFamily: ui.fontFamily.value as Settings['fontFamily'] }));
ui.smartPauses.addEventListener('change', () => updateSettings({ smartPauses: ui.smartPauses.checked }));
ui.rampUp.addEventListener('change', () => updateSettings({ rampUp: ui.rampUp.checked }));

// Give keyboard shortcuts back to the reader after mouse interaction with a
// control, so Space keeps meaning play/pause. Keyboard users keep focus.
let usingKeyboard = false;
window.addEventListener('keydown', () => (usingKeyboard = true), true);
window.addEventListener('pointerdown', () => (usingKeyboard = false), true);
document.addEventListener('mousedown', (e) => {
  if ((e.target as HTMLElement).closest('button')) e.preventDefault();
});
for (const range of [ui.seek, ui.wpm, ui.fontSize]) range.addEventListener('pointerup', () => range.blur());
for (const control of [ui.chunk, ui.fontFamily, ui.smartPauses, ui.rampUp]) {
  control.addEventListener('change', () => {
    if (!usingKeyboard) control.blur();
  });
}

window.addEventListener('keydown', (e) => {
  if (!player || ui.readerView.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
  const target = e.target instanceof HTMLElement ? e.target : null;
  const tag = target?.tagName;
  const type = target instanceof HTMLInputElement ? target.type : '';
  const isArrow = e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End';

  if (tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'INPUT' && type !== 'range' && type !== 'checkbox')) {
    if (e.key === 'Escape') target?.blur();
    return;
  }
  if (type === 'range' && isArrow) return; // let sliders handle their own keys
  if (type === 'checkbox' && e.key === ' ') return;
  if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;

  switch (e.key) {
    case ' ':
    case 'k':
      player.toggle();
      break;
    case 'ArrowLeft':
      if (e.shiftKey) player.prevSentence();
      else player.prev();
      break;
    case 'ArrowRight':
      if (e.shiftKey) player.nextSentence();
      else player.next();
      break;
    case 'ArrowUp':
      updateSettings({ wpm: clampWpm(settings.wpm + WPM_STEP) });
      break;
    case 'ArrowDown':
      updateSettings({ wpm: clampWpm(settings.wpm - WPM_STEP) });
      break;
    case 'Home':
      player.seek(0);
      break;
    case 'Escape':
      requestCloseReader();
      break;
    default:
      return;
  }
  e.preventDefault();
});

// Drag and drop anywhere on the page (and stop the browser from opening the PDF).
const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  ui.dropzone.classList.add('over');
});
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) ui.dropzone.classList.remove('over');
});
window.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  ui.dropzone.classList.remove('over');
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (!files.length) return;
  // Close directly (not via history.back) so a late popstate can't close
  // the document this import is about to open.
  if (doc) closeReader();
  void importFiles(files);
});

window.addEventListener('popstate', () => {
  if (doc && !history.state?.reader) closeReader();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    player?.pause();
    void sync.flush();
    void flushPosition();
  } else {
    void sync.auto();
  }
});
window.addEventListener('pagehide', () => void flushPosition());
window.addEventListener('focus', () => void sync.auto());
window.addEventListener('online', () => void sync.auto());

ui.syncForm.addEventListener('submit', (e) => {
  e.preventDefault();
  void connectSync();
});
ui.syncNow.addEventListener('click', () => void sync.sync());
ui.syncCopy.addEventListener('click', () => void copySetupCode());
ui.syncOff.addEventListener('click', () => {
  if (confirm('Stop syncing on this device? Your library and positions stay here, and the data on GitHub stays too.')) sync.disconnect();
});
ui.remoteGo.addEventListener('click', () => {
  if (!doc?.remote || !player) return;
  const position = positionIn(doc.remote, doc.tokens.length);
  hideRemote();
  player.seek(position);
});
ui.remoteStay.addEventListener('click', () => void stayHere());

// ---------- Start ----------

// A reload while reading lands on the library; drop the stale history entry
// marker so the next "back" doesn't leave the app.
if (history.state?.reader) history.replaceState(null, '');
syncSettingsUI();
void renderLibrary();
registerServiceWorker();
initNative({
  onBack(canGoBack) {
    if (doc) requestCloseReader();
    else if (canGoBack) history.back();
    else exitApp();
  },
  onPause() {
    player?.pause();
    void sync.flush();
    void flushPosition();
  },
  onResume() {
    void sync.auto();
  },
});
renderSyncStatus(sync.enabled ? { state: 'syncing' } : { state: 'off' });
void sync.auto();
