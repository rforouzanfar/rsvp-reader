/**
 * Text cleanup and tokenization.
 *
 * Page text arrives from the PDF extractor with "\n" between lines and
 * "\n\n" between paragraphs. These helpers repair line-break hyphenation and
 * turn the result into the word tokens the RSVP player flashes one at a time.
 */

export interface Token {
  text: string;
  /** 0-based index of the page the word came from. */
  page: number;
  sentenceEnd: boolean;
  clauseEnd: boolean;
  paragraphEnd: boolean;
}

/** Longest token shown in one flash; longer words are split into pieces. */
export const MAX_TOKEN_LENGTH = 16;

const LIGATURES: Record<string, string> = {
  'ﬀ': 'ff',
  'ﬁ': 'fi',
  'ﬂ': 'fl',
  'ﬃ': 'ffi',
  'ﬄ': 'ffl',
  'ﬅ': 'st',
  'ﬆ': 'st',
};

/** Abbreviations that end with a period but rarely end a sentence. */
const ABBREVIATIONS = new Set([
  'mr.', 'mrs.', 'ms.', 'dr.', 'prof.', 'sr.', 'jr.', 'st.', 'vs.', 'e.g.', 'i.e.',
  'cf.', 'fig.', 'figs.', 'no.', 'vol.', 'pp.', 'p.', 'ch.', 'sec.', 'eq.', 'approx.',
]);

const BULLET = /^[•▪◦●■□◆◇►▸‣⁃∙·*\-–]$/u;
const HAS_ALNUM = /[\p{L}\p{N}]/u;
const TRAILING_CLOSERS = /["'”’»)\]}*]+$/u;
const BREAK_AFTER = /[-‐–—/_]/u;

/**
 * Normalizes one page of extracted text. Returns paragraphs joined by "\n\n",
 * with every other run of whitespace collapsed to a single space.
 */
export function cleanPageText(raw: string): string {
  let t = raw.replace(/\r\n?/g, '\n');
  t = t.replace(/[ﬀ-ﬆ]/g, (c) => LIGATURES[c] ?? c);
  t = t.replace(/[­​-‍⁠﻿]/g, '');
  t = t.replace(/[\t\f\v   -   　]/g, ' ');
  // "exam-\nple" -> "example"
  t = t.replace(/(\p{L})[-‐‑] *\n *(?=\p{Ll})/gu, '$1');
  // "Anglo-\nSaxon" -> "Anglo-Saxon"
  t = t.replace(/(\p{L})([-‐‑]) *\n *(?=\p{Lu})/gu, '$1$2');
  return t
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

function stripClosers(word: string): string {
  return word.replace(TRAILING_CLOSERS, '');
}

export function isSentenceEnd(word: string): boolean {
  const w = stripClosers(word);
  if (/[!?…]$/.test(w)) return true;
  if (!w.endsWith('.')) return false;
  const bare = w.replace(/^["'“‘«(\[]+/u, '');
  if (ABBREVIATIONS.has(bare.toLowerCase())) return false;
  if (/^\p{Lu}\.$/u.test(bare)) return false; // an initial, as in "J. Smith"
  return true;
}

export function isClauseEnd(word: string): boolean {
  const w = stripClosers(word);
  return /[,;:—–]$/.test(w) || /^[-–—]+$/.test(w);
}

function hardSplit(piece: string, max: number): string[] {
  const chars = Array.from(piece);
  if (chars.length <= max) return [piece];
  const count = Math.ceil(chars.length / (max - 1));
  const size = Math.ceil(chars.length / count);
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += size) out.push(chars.slice(i, i + size).join(''));
  return out.map((p, i) => (i < out.length - 1 ? `${p}-` : p));
}

/**
 * Splits words that are too long to read in one flash, preferring natural
 * break points such as hyphens and slashes.
 */
export function splitLongWord(word: string, max = MAX_TOKEN_LENGTH): string[] {
  if (Array.from(word).length <= max) return [word];
  // Cut after each break character. (A regex lookbehind would be shorter,
  // but Safari only supports those from iOS 16.4.)
  const parts: string[] = [];
  let part = '';
  for (const ch of word) {
    part += ch;
    if (BREAK_AFTER.test(ch)) {
      parts.push(part);
      part = '';
    }
  }
  if (part) parts.push(part);
  const packed: string[] = [];
  let cur = '';
  for (const part of parts) {
    if (cur && Array.from(cur + part).length > max) {
      packed.push(cur);
      cur = '';
    }
    cur += part;
  }
  if (cur) packed.push(cur);
  return packed.flatMap((p) => hardSplit(p, max));
}

interface RawWord {
  text: string;
  page: number;
  paragraphEnd: boolean;
}

/** Turns cleaned page texts into the token stream the player reads. */
export function tokenize(pages: string[]): Token[] {
  const words: RawWord[] = [];

  pages.forEach((pageText, page) => {
    const paragraphs = pageText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    paragraphs.forEach((para, pi) => {
      const parts = para.split(/\s+/).filter(Boolean);
      parts.forEach((w, wi) => {
        // A page break is never a paragraph break on its own; the text
        // simply continues on the next page.
        const paragraphEnd = wi === parts.length - 1 && pi < paragraphs.length - 1;
        const prev = words[words.length - 1];

        // A word hyphenated across a page break: "pa-" + "ges".
        if (
          wi === 0 &&
          pi === 0 &&
          prev &&
          prev.page < page &&
          /\p{L}[-‐]$/u.test(prev.text) &&
          /^\p{Ll}/u.test(w)
        ) {
          prev.text = prev.text.slice(0, -1) + w;
          prev.paragraphEnd = paragraphEnd;
          return;
        }

        if (wi === 0 && BULLET.test(w)) return;

        // Lone punctuation such as "—" rides along with the previous word.
        if (wi > 0 && prev && !HAS_ALNUM.test(w)) {
          prev.text = `${prev.text} ${w}`;
          prev.paragraphEnd ||= paragraphEnd;
          return;
        }

        words.push({ text: w, page, paragraphEnd });
      });
    });
  });

  const tokens: Token[] = [];
  for (const w of words) {
    const pieces = splitLongWord(w.text);
    pieces.forEach((text, i) => {
      const last = i === pieces.length - 1;
      tokens.push({
        text,
        page: w.page,
        sentenceEnd: last && isSentenceEnd(text),
        clauseEnd: last && isClauseEnd(text),
        paragraphEnd: last && w.paragraphEnd,
      });
    });
  }
  return tokens;
}

/** Index of the first token on each page (pages with no text point forward). */
export function pageStartIndices(tokens: readonly Token[], pageCount: number): number[] {
  const starts = new Array<number>(pageCount).fill(-1);
  tokens.forEach((t, i) => {
    if (t.page < pageCount && starts[t.page] === -1) starts[t.page] = i;
  });
  let next = Math.max(0, tokens.length - 1);
  for (let p = pageCount - 1; p >= 0; p--) {
    if (starts[p] === -1) starts[p] = next;
    else next = starts[p];
  }
  return starts;
}
