import { describe, expect, it } from 'vitest';
import { stripPageFurniture, type Line, type PageLines } from '../src/furniture';

type Row = [text: string, y: number, h?: number];
const page = (...rows: Row[]): PageLines => ({ bottom: 0, top: 792, lines: rows.map(([text, y, h = 12]): Line => ({ text, y, h })) });
/** Body text filling the page from 720 down to 72, different on every page. */
const body = (n: number, spacing = 16, bottom = 72): Row[] => {
  const rows: Row[] = [];
  for (let y = 720; y >= bottom; y -= spacing) rows.push([`Body ${'abcdefghijklmnopqrstuvwxyz'[n]} line at ${'x'.repeat((720 - y) / spacing)}`, y]);
  return rows;
};
const texts = (pages: PageLines[]) => stripPageFurniture(pages).map((ls) => ls.map((l) => l.text));
const removed = (pages: PageLines[]) => {
  const kept = stripPageFurniture(pages);
  return pages.map((p, i) => p.lines.filter((l) => !kept[i].includes(l)).map((l) => l.text));
};

describe('stripPageFurniture removes', () => {
  it('page numbers in the margin, in their many forms', () => {
    for (const num of ['12', '- 12 -', 'Page 3 of 10', 'iv', '3/10']) {
      expect(removed([page(...body(0), [num, 36])])).toEqual([[num]]);
    }
  });

  it('running headers and footers, ignoring the numbers in them', () => {
    const pages = [0, 1, 2, 3].map((n) => page([`A Study of Reading, Chapter ${n + 1}`, 765, 9], ...body(n), ['Draft', 36, 9]));
    expect(removed(pages)).toEqual([1, 2, 3, 4].map((n) => [`A Study of Reading, Chapter ${n}`, 'Draft']));
  });

  it('headers of several lines, including a page number', () => {
    const pages = [0, 1, 2].map((n) => page(['Guidelines', 770, 10], ['Part Two', 758, 10], [String(n + 7), 746, 10], ...body(n, 16).slice(1)));
    expect(removed(pages)).toEqual([0, 1, 2].map((n) => ['Guidelines', 'Part Two', String(n + 7)]));
  });

  it('headers stored out of order in the file', () => {
    const pages = [0, 1, 2].map((n) => page(...body(n), ['RFC 9110', 765, 9]));
    expect(removed(pages)).toEqual([0, 1, 2].map(() => ['RFC 9110']));
  });

  it('left- and right-hand page headers', () => {
    const pages = [0, 1, 2, 3, 4, 5].map((n) => page([n % 2 ? 'Book Title' : 'Author Name', 765, 9], ...body(n)));
    expect(removed(pages).flat()).toHaveLength(6);
  });

  it('footers in double-spaced documents', () => {
    // 36 pt below text spaced at 27.6 pt: visible, but under 1.5 lines.
    const pages = [0, 1, 2].map((n) => page(...body(n, 27.6, 80), [`Smith ${n + 1}`, 49.2]));
    expect(removed(pages)).toEqual([0, 1, 2].map((n) => [`Smith ${n + 1}`]));
  });

  it('headers no further from the text than paragraphs are from each other, in another type size', () => {
    const pages = [0, 1, 2].map((n) => page(['Guidelines', 747, 10], ['Part Two', 735, 10], ...body(n).filter(([, y]) => y <= 709)));
    expect(removed(pages)).toEqual([0, 1, 2].map(() => ['Guidelines', 'Part Two']));
  });

  it('footers that count the pages, in the same type size as the text', () => {
    const pages = [0, 1, 2, 3].map((n) => page(...body(n, 16, 104), [`Publication 501 page ${n + 5}`, 80]));
    expect(removed(pages)).toEqual([0, 1, 2, 3].map((n) => [`Publication 501 page ${n + 5}`]));
  });

  it('a footer and a page number set apart from each other', () => {
    const pages = [0, 1, 2].map((n) => page(...body(n, 16, 88), ['Confidential', 55, 9], [String(n + 1), 30, 9]));
    expect(removed(pages)).toEqual([0, 1, 2].map((n) => ['Confidential', String(n + 1)]));
  });

  it('a known footer on a page where the text runs right down to it', () => {
    const footer = (n: number): Row => [`Publication 501 page ${n + 5}`, 40, 9];
    const pages = [0, 1, 2, 3].map((n) => page(...body(n), footer(n)));
    pages.push(page(...body(4), ['Squeezed in', 52], footer(4)));
    expect(removed(pages)[4]).toEqual(['Publication 501 page 9']);
  });

  it('headers on otherwise empty pages', () => {
    const pages = [page(['Report', 765, 9], ...body(0)), page(['Report', 765, 9]), page(['Report', 765, 9], ...body(1))];
    expect(texts(pages)[1]).toEqual([]);
  });
});

describe('stripPageFurniture keeps', () => {
  it('a closing line repeated on every page, even in identical pages', () => {
    const pages = [1, 2, 3].map((n) => page(['Notes', 765, 9], ...body(0), [String(n), 30, 9]));
    expect(removed(pages)).toEqual([1, 2, 3].map((n) => ['Notes', String(n)]));
  });

  it('a repeated closing line that ends at different heights', () => {
    const pages = [72, 88, 104, 120].map((bottom, n) => page(...body(n, 16, bottom), ['Signed and agreed.', bottom - 45]));
    expect(removed(pages).flat()).toEqual([]);
  });

  it('a repeated closing paragraph one blank line below the text', () => {
    const pages = [0, 1, 2, 3].map((n) => page(...body(n, 16, 104), ['Discuss with a partner.', 80]));
    expect(removed(pages).flat()).toEqual([]);
  });

  it('repeated lines in the middle of the page', () => {
    const pages = [0, 1, 2, 3].map((n) => page(['Exercise', 500], [`Question ${'abcd'[n]}`, 400], ['Answer', 300]));
    expect(removed(pages).flat()).toEqual([]);
  });

  it('a number or a lone "I" that is the last line of a paragraph', () => {
    for (const last of ['1984', 'I', '12']) {
      expect(removed([page(...body(0), [last, 56]), page(...body(1)), page(...body(2))]).flat()).toEqual([]);
    }
  });

  it('a numbered closing line whose number does not follow the pages', () => {
    const pages = [4, 9, 2, 7].map((v, n) => page(...body(n, 16, 104), [`See figure ${v}.`, 80]));
    expect(removed(pages).flat()).toEqual([]);
  });

  it('a margin block where only some lines repeat', () => {
    const pages = [0, 1, 2].map((n) => page(['Memo', 770, 10], [`Subject: ${['cats', 'dogs', 'birds'][n]}`, 758, 10], ...body(n).slice(1)));
    expect(removed(pages).flat()).toEqual([]);
  });

  it('titles that appear on only a few pages of a long document', () => {
    const pages = Array.from({ length: 20 }, (_, n) => page([n < 4 ? 'Introduction' : `Section ${'abcdefghijklmnopqrst'[n]}`, 765, 9], ...body(n)));
    expect(removed(pages).flat()).toEqual([]);
  });

  it('everything on empty input', () => {
    expect(stripPageFurniture([])).toEqual([]);
    expect(stripPageFurniture([page()])).toEqual([[]]);
  });
});
