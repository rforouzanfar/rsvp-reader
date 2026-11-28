/**
 * Turns pdf.js text content into clean page text. Written against minimal
 * structural types so it runs the same in the browser and in Node tests.
 */
import { stripPageFurniture, type Line, type PageLines } from './furniture';
import { cleanPageText } from './text';

export interface TextItemLike {
  str: string;
  hasEOL?: boolean;
  /** PDF transform matrix [a, b, c, d, x, y]. */
  transform: number[];
  height?: number;
}

export interface PdfPageLike {
  /** Page box: [x0, y0, x1, y1]. */
  view: number[];
  getTextContent(): Promise<{ items: unknown[] }>;
  cleanup?(): unknown;
}

export interface PdfDocLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
}

function isTextItem(x: unknown): x is TextItemLike {
  if (typeof x !== 'object' || x === null) return false;
  const item = x as Partial<TextItemLike>;
  return typeof item.str === 'string' && Array.isArray(item.transform);
}

/** Groups text items into visual lines. */
export function itemsToLines(items: readonly unknown[]): Line[] {
  const lines: Line[] = [];
  let cur: Line | null = null;
  let breakNext = false;

  for (const item of items) {
    if (!isTextItem(item)) continue;
    const [, , c = 0, d = 0, , y = 0] = item.transform;
    const h = Math.abs(item.height ?? 0) || Math.hypot(c, d);

    if (item.str.trim() !== '') {
      const sameLine =
        cur !== null && !breakNext && Math.abs(cur.y - y) <= Math.max(cur.h, h, 1) * 0.5;
      if (cur !== null && sameLine) {
        cur.text += item.str;
        cur.h = Math.max(cur.h, h);
      } else {
        cur = { text: item.str, y, h };
        lines.push(cur);
      }
      breakNext = false;
    } else if (cur !== null) {
      cur.text += item.str;
    }
    if (item.hasEOL) breakNext = true;
  }

  return lines
    .map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.text !== '');
}

/**
 * Joins lines into page text, inserting a paragraph break ("\n\n") wherever
 * the vertical gap is clearly larger than the page's normal line spacing.
 */
export function linesToText(lines: readonly Line[]): string {
  if (lines.length === 0) return '';

  // Gaps relative to font size, so small-print footnotes don't skew things.
  const ratio = (i: number) =>
    (lines[i - 1].y - lines[i].y) / Math.max(lines[i - 1].h, lines[i].h, 1);
  const ratios: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const r = ratio(i);
    if (r > 0) ratios.push(r);
  }
  ratios.sort((a, b) => a - b);
  // Lower quartile: robust to headings, headers and footers on short pages.
  const typical = ratios.length >= 2 ? ratios[Math.floor((ratios.length - 1) * 0.25)] : Infinity;

  let out = lines[0].text;
  for (let i = 1; i < lines.length; i++) {
    const r = ratio(i);
    const paragraph = r > 0 && r > typical * 1.45 && r - typical > 0.3;
    out += (paragraph ? '\n\n' : '\n') + lines[i].text;
  }
  return out;
}

export type ProgressCallback = (pagesDone: number, totalPages: number) => void;

/** Extracts readable text for every page of a pdf.js document. */
export async function extractPages(doc: PdfDocLike, onProgress?: ProgressCallback): Promise<string[]> {
  const raw: PageLines[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const [, bottom, , top] = page.view;
    raw.push({ lines: itemsToLines(content.items), bottom, top });
    page.cleanup?.();
    onProgress?.(n, doc.numPages);
  }
  return stripPageFurniture(raw).map((lines) => cleanPageText(linesToText(lines)));
}
