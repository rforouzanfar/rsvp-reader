import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPages, itemsToLines, linesToText, type TextItemLike } from '../src/extract';
import { tokenize } from '../src/text';

const item = (str: string, y: number, size = 12, hasEOL = false): TextItemLike => ({
  str,
  hasEOL,
  height: size,
  transform: [size, 0, 0, size, 72, y],
});

describe('itemsToLines / linesToText', () => {
  it('merges items on the same baseline and splits on line changes', () => {
    const lines = itemsToLines([item('Hello', 700), item(' ', 700), item('world', 700), item('Next line', 686)]);
    expect(lines.map((l) => l.text)).toEqual(['Hello world', 'Next line']);
  });

  it('breaks lines on hasEOL even without a y change', () => {
    const lines = itemsToLines([item('one', 700, 12, true), item('two', 700)]);
    expect(lines.map((l) => l.text)).toEqual(['one', 'two']);
  });

  it('marks unusually large vertical gaps as paragraph breaks', () => {
    const lines = itemsToLines([
      item('Line one', 700),
      item('line two', 686),
      item('line three', 672),
      item('New paragraph', 640),
      item('continues', 626),
    ]);
    expect(linesToText(lines)).toBe('Line one\nline two\nline three\n\nNew paragraph\ncontinues');
  });

  it('ignores non-text items', () => {
    expect(itemsToLines([{ type: 'beginMarkedContent' }, item('ok', 10)]).map((l) => l.text)).toEqual(['ok']);
  });
});

/** Builds a small PDF with the kinds of layout noise real documents have. */
async function makeFixturePdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages: string[][] = [
    [
      'This is the first paragraph of the sample. It talks about',
      'speed reading and gives an exam-',
      'ple of hyphenation across lines.',
      '',
      'A second paragraph begins here.',
    ],
    ['The story continues on page two, and this sentence is broken across pa-'],
    ['ges of the document. Done.'],
  ];
  pages.forEach((lines, i) => {
    const page = pdf.addPage([612, 792]);
    page.drawText('The Test Document', { x: 72, y: 750, size: 9, font });
    let y = 700;
    for (const line of lines) {
      if (line) page.drawText(line, { x: 72, y, size: 12, font });
      y -= 16;
    }
    page.drawText(String(i + 1), { x: 300, y: 40, size: 9, font });
  });
  return pdf.save();
}

describe('extractPages with pdf.js', () => {
  it('extracts clean, readable text from a real PDF', async () => {
    const data = await makeFixturePdf();
    const doc = await getDocument({ data, verbosity: 0 }).promise;
    const progress: number[] = [];
    const pages = await extractPages(doc, (n) => progress.push(n));
    await doc.destroy();

    expect(progress).toEqual([1, 2, 3]);
    expect(pages).toHaveLength(3);
    // Running header and page numbers are gone, hyphenation repaired.
    expect(pages[0]).toBe(
      'This is the first paragraph of the sample. It talks about speed reading and gives an example of hyphenation across lines.\n\nA second paragraph begins here.',
    );

    const tokens = tokenize(pages);
    const text = tokens.map((t) => t.text).join(' ');
    expect(text).not.toContain('Test Document');
    expect(text).toContain('broken across pages of the document. Done.');
    expect(tokens.find((t) => t.text === 'lines.')?.paragraphEnd).toBe(true);
    expect(tokens.find((t) => t.text === 'pages')?.page).toBe(1);
  });
});
