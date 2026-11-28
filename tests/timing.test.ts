import { describe, expect, it } from 'vitest';
import { tokenize } from '../src/text';
import { averagePaceFactor, frameDelay, orpIndex, splitAtPivot } from '../src/timing';

describe('orpIndex', () => {
  it.each([
    ['a', 0],
    ['is', 1],
    ['hello', 1],
    ['reading', 2],
    ['wonderful', 2],
    ['incredible', 3],
    ['extraordinary', 3],
    ['internationally', 4],
  ])('%s -> %i', (word, index) => {
    expect(orpIndex(word)).toBe(index);
  });

  it('skips leading punctuation so the pivot lands on a letter', () => {
    expect(orpIndex('“hello')).toBe(2);
    expect(splitAtPivot('“hello')).toEqual(['“h', 'e', 'llo']);
  });

  it('handles astral characters and empty strings', () => {
    expect(splitAtPivot('𝒳yz')).toEqual(['𝒳', 'y', 'z']);
    expect(splitAtPivot('')).toEqual(['', '', '']);
  });
});

describe('frameDelay', () => {
  const [plain, comma, period, longWord, number] = tokenize(['plain comma, period. extraordinarily 2024']);
  const even = { wpm: 300, smartPauses: false };
  const smart = { wpm: 300, smartPauses: true };

  it('uses 60000 / wpm per word without smart pauses', () => {
    expect(frameDelay([plain], even)).toBe(200);
    expect(frameDelay([period], even)).toBe(200);
    expect(frameDelay([plain, comma], even)).toBe(400);
  });

  it('adds time for punctuation, long words and numbers', () => {
    expect(frameDelay([plain], smart)).toBe(200);
    expect(frameDelay([comma], smart)).toBe(300);
    expect(frameDelay([period], smart)).toBe(440);
    expect(frameDelay([longWord], smart)).toBeGreaterThan(200);
    expect(frameDelay([number], smart)).toBe(240);
  });

  it('averages to 1 without smart pauses and more than 1 with them', () => {
    const tokens = tokenize(['One sentence here. Another, longer one follows.']);
    expect(averagePaceFactor(tokens, false)).toBe(1);
    expect(averagePaceFactor(tokens, true)).toBeGreaterThan(1);
  });
});
