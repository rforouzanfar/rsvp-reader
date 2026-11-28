import type { Token } from './text';

export interface TimingOptions {
  /** Target words per minute. */
  wpm: number;
  /** Linger on long words, numbers and punctuation. */
  smartPauses: boolean;
}

const ALNUM = /[\p{L}\p{N}]/u;
const LONG_WORD = 8;

/** Number of letters and digits in a word, ignoring punctuation. */
export function coreLength(word: string): number {
  let n = 0;
  for (const ch of word) if (ALNUM.test(ch)) n++;
  return n;
}

/**
 * Index (in code points) of the "optimal recognition point": the letter the
 * eye should fixate on, slightly left of the word's middle. Leading
 * punctuation such as quotes is skipped, so the pivot always lands on a letter.
 */
export function orpIndex(word: string): number {
  const chars = Array.from(word);
  let start = 0;
  while (start < chars.length && !ALNUM.test(chars[start])) start++;
  let end = chars.length;
  while (end > start && !ALNUM.test(chars[end - 1])) end--;
  const len = end - start;
  if (len <= 0) return Math.max(0, Math.floor((chars.length - 1) / 2));
  let offset: number;
  if (len <= 1) offset = 0;
  else if (len <= 5) offset = 1;
  else if (len <= 9) offset = 2;
  else if (len <= 13) offset = 3;
  else offset = 4;
  return start + offset;
}

/** Splits a word into [before, pivot letter, after]. */
export function splitAtPivot(word: string): [string, string, string] {
  const chars = Array.from(word);
  if (chars.length === 0) return ['', '', ''];
  const i = orpIndex(word);
  return [chars.slice(0, i).join(''), chars[i] ?? '', chars.slice(i + 1).join('')];
}

/** How long (ms) a frame of one or more words stays on screen. */
export function frameDelay(frame: readonly Token[], opts: TimingOptions): number {
  const base = 60000 / opts.wpm;
  let ms = base * Math.max(1, frame.length);
  if (!opts.smartPauses || frame.length === 0) return ms;

  let longest = 0;
  let hasDigit = false;
  for (const t of frame) {
    longest = Math.max(longest, coreLength(t.text));
    if (/\d/.test(t.text)) hasDigit = true;
  }
  if (longest > LONG_WORD) ms *= 1 + Math.min(0.6, (longest - LONG_WORD) * 0.08);
  if (hasDigit) ms *= 1.2;

  const last = frame[frame.length - 1];
  if (last.paragraphEnd) ms += base * 2;
  else if (last.sentenceEnd) ms += base * 1.2;
  else if (last.clauseEnd) ms += base * 0.5;
  return ms;
}

/**
 * Average on-screen time per word, measured in multiples of the base word
 * duration (60000 / wpm). Independent of wpm, so it can be cached.
 */
export function averagePaceFactor(tokens: readonly Token[], smartPauses: boolean): number {
  if (!smartPauses || tokens.length === 0) return 1;
  const opts = { wpm: 60000, smartPauses };
  let total = 0;
  for (const t of tokens) total += frameDelay([t], opts);
  return total / tokens.length;
}
