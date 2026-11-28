import { describe, expect, it } from 'vitest';
import { clampWpm, DEFAULT_SETTINGS, normalizeSettings } from '../src/settings';

describe('settings', () => {
  it('falls back to defaults for missing or invalid values', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ wpm: 'fast', theme: 'neon', chunkSize: 9 })).toMatchObject({
      wpm: DEFAULT_SETTINGS.wpm,
      theme: 'auto',
      chunkSize: 3,
    });
  });

  it('keeps speed on the slider grid', () => {
    expect(clampWpm(312)).toBe(300);
    expect(clampWpm(5)).toBe(100);
    expect(clampWpm(99999)).toBe(1200);
  });
});
