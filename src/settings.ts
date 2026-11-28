export type ThemeSetting = 'auto' | 'light' | 'dark';
export type WordFont = 'sans' | 'serif' | 'mono';

export interface Settings {
  wpm: number;
  chunkSize: number;
  smartPauses: boolean;
  rampUp: boolean;
  fontSize: number;
  fontFamily: WordFont;
  theme: ThemeSetting;
}

export const WPM_MIN = 100;
export const WPM_MAX = 1200;
export const WPM_STEP = 25;

export const DEFAULT_SETTINGS: Settings = {
  wpm: 300,
  chunkSize: 1,
  smartPauses: true,
  rampUp: true,
  fontSize: 56,
  fontFamily: 'sans',
  theme: 'auto',
};

/** Also read by the inline theme script in index.html. */
export const SETTINGS_KEY = 'rsvp-reader:settings';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

export function clampWpm(wpm: number): number {
  return clamp(Math.round(wpm / WPM_STEP) * WPM_STEP, WPM_MIN, WPM_MAX);
}

export function normalizeSettings(input: unknown): Settings {
  const s = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const d = DEFAULT_SETTINGS;
  return {
    wpm: clampWpm(num(s.wpm, d.wpm)),
    chunkSize: clamp(Math.round(num(s.chunkSize, d.chunkSize)), 1, 3),
    smartPauses: bool(s.smartPauses, d.smartPauses),
    rampUp: bool(s.rampUp, d.rampUp),
    fontSize: clamp(Math.round(num(s.fontSize, d.fontSize)), 28, 96),
    fontFamily: pick(s.fontFamily, ['sans', 'serif', 'mono'] as const, d.fontFamily),
    theme: pick(s.theme, ['auto', 'light', 'dark'] as const, d.theme),
  };
}

export function loadSettings(): Settings {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}'));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable (private mode, blocked site data); settings
    // still apply for this session.
  }
}
