/**
 * Finds page numbers and running headers/footers by where they sit on the
 * page. Repeated text alone proves little: worksheets, forms and contracts end
 * many pages with the same real sentence. So text is removed only if it
 *
 *  - is in the page margin, with a visible gap between it and the body,
 *  - is a page number, or repeats at the same height on many pages, and
 *  - shows another sign of being furniture: a different type size, a place in
 *    the outermost margin, a number that counts up with the pages, or a gap
 *    larger than a blank line.
 *
 * When in doubt, text is kept.
 */

export interface Line {
  text: string;
  /** Baseline y in PDF units (grows upward). */
  y: number;
  /** Approximate font size of the line. */
  h: number;
}

export interface PageLines {
  lines: Line[];
  /** Page box, in the same units as Line.y. */
  bottom: number;
  top: number;
}

const ROMAN = '(?=[ivx])x{0,3}(?:ix|iv|v?i{0,3})';
const PAGE_NUMBER = new RegExp(
  `^(?:page\\s+)?[-–—]?\\s*(?:\\d{1,4}|${ROMAN})\\s*[-–—]?(?:\\s*(?:of|/)\\s*\\d{1,4})?$`,
  'i',
);

/** Share of the page height, at each end, where furniture can be. */
const MARGIN = 0.15;
/** Share where body text hardly ever is (about 0.75 inch on Letter paper). */
const OUTER_MARGIN = 0.07;
/** Baselines this close are the same height. */
const SAME_Y = 2;
/** Relative difference that counts as another type size. */
const SIZE_DIFFERENCE = 0.08;
const MAX_KEY = 80;
/** Header and footer blocks to look for at each end, e.g. a title and a page number. */
const MAX_BLOCKS = 2;

interface Sighting {
  page: number;
  y: number;
  numbers: number[];
}

const isPageNumber = (line: Line): boolean => PAGE_NUMBER.test(line.text.trim());
const key = (line: Line): string => line.text.trim().toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');
const gapRatio = (a: Line, b: Line): number => Math.abs(a.y - b.y) / Math.max(a.h, b.h, 1);

function quantile(values: number[], q: number, fallback: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * q)] ?? fallback;
}

/** The document's usual line spacing, relative to type size. */
function lineSpacing(pages: readonly PageLines[]): number {
  const ratios: number[] = [];
  for (const { lines } of pages) {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i - 1].y > lines[i].y) ratios.push(gapRatio(lines[i - 1], lines[i]));
    }
  }
  return Math.min(2.4, Math.max(1, quantile(ratios, 0.25, 1.2))); // double spacing is about 2.3
}

/** Returns each page's lines without page numbers and running headers/footers. */
export function stripPageFurniture(pages: readonly PageLines[]): Line[][] {
  const spacing = lineSpacing(pages);
  const bodySize = quantile(pages.flatMap((p) => p.lines.map((l) => l.h)), 0.5, 0);
  const visibleGap = Math.max(spacing * 1.15, Math.min(spacing * 1.5, 2.4));
  const largeGap = spacing * 2.2;
  const many = Math.max(3, Math.ceil(pages.length * 0.3));

  /** Distance from the nearest page edge, as a share of the page height. */
  const edgeDistance = (line: Line, page: PageLines): number =>
    Math.min(page.top - line.y, line.y - page.bottom) / (page.top - page.bottom);

  const sightings = new Map<string, Sighting[]>();
  pages.forEach((page, i) => {
    for (const line of page.lines) {
      if (edgeDistance(line, page) >= MARGIN) continue;
      const k = key(line);
      const seen = sightings.get(k) ?? [];
      seen.push({ page: i, y: line.y, numbers: (line.text.match(/\d+/g) ?? []).map(Number) });
      sightings.set(k, seen);
    }
  });

  /** Where else this line appears at the same height, one entry per page. */
  const twins = (line: Line): Sighting[] => {
    const k = key(line);
    if (k.length > MAX_KEY) return [];
    const same = (sightings.get(k) ?? []).filter((s) => Math.abs(s.y - line.y) <= SAME_Y);
    return [...new Map(same.map((s) => [s.page, s])).values()];
  };
  const repeats = (line: Line): boolean => twins(line).length >= many;

  /** Contains a number that counts up with the pages. */
  const countsPages = (line: Line): boolean => {
    const offsets = new Map<string, number>();
    for (const { page, numbers } of twins(line)) {
      numbers.forEach((n, j) => offsets.set(`${j}:${n - page}`, (offsets.get(`${j}:${n - page}`) ?? 0) + 1));
    }
    return Math.max(0, ...offsets.values()) >= 3;
  };

  const isFurniture = (block: Line[], gap: number, page: PageLines): boolean =>
    block.every((l) => isPageNumber(l) || repeats(l)) &&
    (gap > largeGap ||
      block.every((l) => edgeDistance(l, page) < OUTER_MARGIN) ||
      block.some((l) => Math.abs(l.h - bodySize) > bodySize * SIZE_DIFFERENCE || countsPages(l)));

  const removed = pages.map(() => new Set<Line>());
  const confirmed = new Map<string, Sighting[]>();

  /** This page's margin lines from one edge inwards, then the first line past them. */
  const fromEdge = (page: PageLines, i: number, atTop: boolean): Line[] =>
    page.lines.filter((l) => !removed[i].has(l)).sort((a, b) => (atTop ? b.y - a.y : a.y - b.y));
  const ends = [true, false];

  pages.forEach((page, i) => {
    for (const atTop of ends) {
      for (let n = 0; n < MAX_BLOCKS; n++) {
        const lines = fromEdge(page, i, atTop);
        let size = 0;
        let gap = 0;
        while (size < lines.length && gap <= visibleGap) {
          if (edgeDistance(lines[size], page) >= MARGIN) break;
          size++;
          gap = size < lines.length ? gapRatio(lines[size - 1], lines[size]) : Infinity;
        }
        const block = lines.slice(0, size);
        if (size === 0 || gap <= visibleGap || !isFurniture(block, gap, page)) break;
        for (const line of block) {
          removed[i].add(line);
          const k = key(line);
          confirmed.set(k, [...(confirmed.get(k) ?? []), { page: i, y: line.y, numbers: [] }]);
        }
      }
    }
  });

  // On a crowded page the gap can disappear. Trust what the other pages showed.
  const known = (line: Line): boolean =>
    (confirmed.get(key(line)) ?? []).filter((s) => Math.abs(s.y - line.y) <= SAME_Y).length >= many;
  pages.forEach((page, i) => {
    for (const atTop of ends) {
      for (const line of fromEdge(page, i, atTop)) {
        if (edgeDistance(line, page) >= MARGIN || !known(line)) break;
        removed[i].add(line);
      }
    }
  });

  return pages.map((page, i) => page.lines.filter((l) => !removed[i].has(l)));
}
