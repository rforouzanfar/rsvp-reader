import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RsvpPlayer, type PlayerOptions, type PlayerState } from '../src/player';
import { tokenize } from '../src/text';

// 600 wpm with no extras = exactly 100 ms per word.
const OPTS: PlayerOptions = { wpm: 600, smartPauses: false, rampUp: false, chunkSize: 1 };

function setup(text: string, opts: Partial<PlayerOptions> = {}) {
  const states: PlayerState[] = [];
  const player = new RsvpPlayer(tokenize([text]), { ...OPTS, ...opts }, (s) => states.push(s));
  const shown = () => states.at(-1)?.frame.map((t) => t.text).join(' ');
  return { player, states, shown };
}

describe('RsvpPlayer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows each word in order at the configured speed, then finishes', () => {
    const { player, shown } = setup('one two three');
    player.play();
    expect(shown()).toBe('one');
    vi.advanceTimersByTime(99);
    expect(shown()).toBe('one');
    vi.advanceTimersByTime(1);
    expect(shown()).toBe('two');
    vi.advanceTimersByTime(100);
    expect(shown()).toBe('three');
    vi.advanceTimersByTime(100);
    expect(player.state()).toMatchObject({ playing: false, finished: true, position: 2 });
  });

  it('stops advancing when paused and resumes from the same word', () => {
    const { player, shown } = setup('a b c d');
    player.play();
    vi.advanceTimersByTime(150);
    player.pause();
    vi.advanceTimersByTime(1000);
    expect(shown()).toBe('b');
    player.play();
    vi.advanceTimersByTime(100);
    expect(shown()).toBe('c');
  });

  it('restarts from the beginning when played after finishing', () => {
    const { player, shown } = setup('x y');
    player.play();
    vi.advanceTimersByTime(1000);
    expect(player.state().finished).toBe(true);
    player.play();
    expect(shown()).toBe('x');
    expect(player.isPlaying).toBe(true);
  });

  it('groups words into chunks that never cross a sentence end', () => {
    const { player, shown } = setup('a b c. d e f g', { chunkSize: 3 });
    player.play();
    expect(shown()).toBe('a b c.');
    vi.advanceTimersByTime(300);
    expect(shown()).toBe('d e f');
    vi.advanceTimersByTime(300);
    expect(shown()).toBe('g');
  });

  it('navigates by word and by sentence', () => {
    const { player } = setup('One two. Three four five. Six.');
    player.seek(4); // "five."
    player.prevSentence();
    expect(player.position).toBe(2); // "Three"
    player.prevSentence();
    expect(player.position).toBe(0); // already at a sentence start -> previous sentence
    player.nextSentence();
    expect(player.position).toBe(2);
    player.nextSentence();
    expect(player.position).toBe(5); // "Six."
    player.prev();
    expect(player.position).toBe(4);
    player.next();
    expect(player.position).toBe(5);
  });

  it('clamps seeks to the document', () => {
    const { player } = setup('a b c');
    player.seek(99);
    expect(player.position).toBe(2);
    player.seek(-5);
    expect(player.position).toBe(0);
  });

  it('eases in over the first frames when ramp-up is on', () => {
    const { player, shown } = setup('a b c d e f', { rampUp: true });
    player.play();
    vi.advanceTimersByTime(199);
    expect(shown()).toBe('a'); // first frame lasts 2x
    vi.advanceTimersByTime(1);
    expect(shown()).toBe('b');
  });

  it('lingers on sentence ends with smart pauses', () => {
    const { player, shown } = setup('Done. Next', { smartPauses: true });
    player.play();
    vi.advanceTimersByTime(200);
    expect(shown()).toBe('Done.');
    vi.advanceTimersByTime(20);
    expect(shown()).toBe('Next');
  });

  it('can be paused from inside its own listener without scheduling more frames', () => {
    const tokens = tokenize(['a b c']);
    const player: RsvpPlayer = new RsvpPlayer(tokens, OPTS, (s) => {
      if (s.position === 1 && s.playing) player.pause();
    });
    player.play();
    vi.advanceTimersByTime(1000);
    expect(player.position).toBe(1);
    expect(player.isPlaying).toBe(false);
  });
});
