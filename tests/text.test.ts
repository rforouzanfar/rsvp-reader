import { describe, expect, it } from 'vitest';
import {
  cleanPageText,
  isClauseEnd,
  isSentenceEnd,
  MAX_TOKEN_LENGTH,
  pageStartIndices,
  splitLongWord,
  stripPageFurniture,
  tokenize,
} from '../src/text';

const words = (pages: string[]) => tokenize(pages).map((t) => t.text);

describe('cleanPageText', () => {
  it('rejoins words hyphenated across a line break', () => {
    expect(cleanPageText('a good exam-\nple here')).toBe('a good example here');
  });

  it('keeps real hyphens before capitalized words', () => {
    expect(cleanPageText('the Anglo-\nSaxon era')).toBe('the Anglo-Saxon era');
  });

  it('joins lines and keeps paragraph breaks', () => {
    expect(cleanPageText('one two\nthree\n\nfour   five\n')).toBe('one two three\n\nfour five');
  });

  it('expands ligatures and removes soft hyphens and zero-width spaces', () => {
    expect(cleanPageText('ﬁrst eﬀect co­operate zero​width')).toBe('first effect cooperate zerowidth');
  });
});

describe('stripPageFurniture', () => {
  it('removes page-number lines at the top or bottom of a page', () => {
    const [a, b, c] = stripPageFurniture(['Body text\n12', '- 13 -\nMore text', 'Text\nPage 4 of 10']);
    expect(a.trim()).toBe('Body text');
    expect(b.trim()).toBe('More text');
    expect(c.trim()).toBe('Text');
  });

  it('keeps numbers that are part of the text', () => {
    expect(stripPageFurniture(['There were\n12 apples'])[0]).toBe('There were\n12 apples');
  });

  it('removes running headers repeated across pages', () => {
    const bodies = ['Alpha text', 'Beta text', 'Gamma text', 'Delta text'];
    const pages = bodies.map((b, i) => `A Study of Reading — Chapter ${i + 1}\n${b}`);
    expect(stripPageFurniture(pages).map((p) => p.trim())).toEqual(bodies);
  });

  it('does not treat distinct first lines as headers', () => {
    const pages = ['Alpha\nred', 'Beta\ngreen', 'Gamma\nblue'];
    expect(stripPageFurniture(pages)).toEqual(pages);
  });
});

describe('sentence and clause detection', () => {
  it.each([
    ['end.', true],
    ['end."', true],
    ['really?)', true],
    ['wow!', true],
    ['so…', true],
    ['etc.', true],
    ['Dr.', false],
    ['e.g.', false],
    ['J.', false],
    ['word', false],
  ])('isSentenceEnd(%s) is %s', (w, expected) => {
    expect(isSentenceEnd(w)).toBe(expected);
  });

  it('detects clause punctuation', () => {
    expect(isClauseEnd('however,')).toBe(true);
    expect(isClauseEnd('first;')).toBe(true);
    expect(isClauseEnd('—')).toBe(true);
    expect(isClauseEnd('plain')).toBe(false);
  });
});

describe('splitLongWord', () => {
  it('leaves normal words alone', () => {
    expect(splitLongWord('reading')).toEqual(['reading']);
  });

  it('splits at hyphens and slashes first', () => {
    expect(splitLongWord('state-of-the-art-technology')).toEqual(['state-of-the-', 'art-technology']);
  });

  it('hard-splits very long words into balanced, hyphenated pieces', () => {
    const pieces = splitLongWord('pneumonoultramicroscopicsilicovolcanoconiosis');
    expect(pieces.join('').replace(/-/g, '')).toBe('pneumonoultramicroscopicsilicovolcanoconiosis');
    for (const p of pieces) expect(Array.from(p).length).toBeLessThanOrEqual(MAX_TOKEN_LENGTH);
    expect(pieces.slice(0, -1).every((p) => p.endsWith('-'))).toBe(true);
  });
});

describe('tokenize', () => {
  it('produces words with page numbers and punctuation flags', () => {
    const tokens = tokenize(['Hello there, world.\n\nNew paragraph', 'next page']);
    expect(tokens.map((t) => t.text)).toEqual(['Hello', 'there,', 'world.', 'New', 'paragraph', 'next', 'page']);
    expect(tokens.map((t) => t.page)).toEqual([0, 0, 0, 0, 0, 1, 1]);
    expect(tokens[1].clauseEnd).toBe(true);
    expect(tokens[2].sentenceEnd).toBe(true);
    expect(tokens[2].paragraphEnd).toBe(true);
    // A page break alone is not a paragraph break.
    expect(tokens[4].paragraphEnd).toBe(false);
  });

  it('rejoins a word hyphenated across a page break', () => {
    expect(words(['split across pa-', 'ges of text'])).toEqual(['split', 'across', 'pages', 'of', 'text']);
  });

  it('drops list bullets and attaches lone punctuation to the previous word', () => {
    expect(words(['• First item\n\n- Second — with a dash'])).toEqual(['First', 'item', 'Second —', 'with', 'a', 'dash']);
  });

  it('returns nothing for empty pages', () => {
    expect(tokenize(['', '  \n\n '])).toEqual([]);
  });
});

describe('pageStartIndices', () => {
  it('maps each page to its first token, pointing empty pages forward', () => {
    const tokens = tokenize(['a b', '', 'c d', '']);
    expect(pageStartIndices(tokens, 4)).toEqual([0, 2, 2, 3]);
  });
});
