import type { Token } from './text';
import { frameDelay, type TimingOptions } from './timing';

export interface PlayerOptions extends TimingOptions {
  /** Words shown per flash (1–3). */
  chunkSize: number;
  /** Start a little slower after pressing play, then settle into full speed. */
  rampUp: boolean;
}

export interface PlayerState {
  /** Index of the first token in the current frame. */
  position: number;
  /** Tokens currently on screen. */
  frame: readonly Token[];
  playing: boolean;
  finished: boolean;
  total: number;
}

export type PlayerListener = (state: PlayerState) => void;

/** Number of frames the ramp-up stretches out after play (2×, 1.75×, ...). */
export const RAMP_FRAMES = 4;

const isBoundary = (t: Token) => t.sentenceEnd || t.paragraphEnd;

/**
 * Drives Rapid Serial Visual Presentation: shows one frame of words at a time
 * and schedules the next one. Holds no DOM references; the listener renders.
 */
export class RsvpPlayer {
  private pos = 0;
  private frame: Token[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private playing = false;
  private finished = false;
  private ramp = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private opts: PlayerOptions,
    private readonly listener: PlayerListener,
  ) {
    this.frame = this.frameAt(0);
  }

  get position(): number {
    return this.pos;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  state(): PlayerState {
    return {
      position: this.pos,
      frame: this.frame,
      playing: this.playing,
      finished: this.finished,
      total: this.tokens.length,
    };
  }

  setOptions(patch: Partial<PlayerOptions>): void {
    const chunkChanged = patch.chunkSize !== undefined && patch.chunkSize !== this.opts.chunkSize;
    this.opts = { ...this.opts, ...patch };
    if (chunkChanged) {
      this.frame = this.frameAt(this.pos);
      this.emit();
      if (this.playing) this.schedule();
    }
  }

  play(): void {
    if (this.playing || this.tokens.length === 0) return;
    if (this.finished) {
      this.finished = false;
      this.pos = 0;
      this.frame = this.frameAt(0);
    }
    this.playing = true;
    this.ramp = this.opts.rampUp ? RAMP_FRAMES : 0;
    this.emit();
    if (this.playing) this.schedule();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.clear();
    this.emit();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(index: number): void {
    const n = this.tokens.length;
    if (n === 0) return;
    this.pos = Math.min(n - 1, Math.max(0, Math.round(index)));
    this.finished = false;
    this.frame = this.frameAt(this.pos);
    this.emit();
    if (this.playing) {
      this.ramp = this.opts.rampUp ? RAMP_FRAMES : 0;
      this.schedule();
    }
  }

  next(): void {
    this.seek(this.pos + this.frame.length);
  }

  prev(): void {
    this.seek(this.pos - Math.max(1, Math.floor(this.opts.chunkSize)));
  }

  /** Jumps to the start of the current sentence, or the previous one if already there. */
  prevSentence(): void {
    const start = this.sentenceStart(this.pos);
    const target = this.pos - start <= 1 && start > 0 ? this.sentenceStart(start - 1) : start;
    this.seek(target);
  }

  nextSentence(): void {
    let j = this.pos;
    while (j < this.tokens.length - 1 && !isBoundary(this.tokens[j])) j++;
    this.seek(j + 1);
  }

  destroy(): void {
    this.playing = false;
    this.clear();
  }

  private sentenceStart(i: number): number {
    let j = i;
    while (j > 0 && !isBoundary(this.tokens[j - 1])) j--;
    return j;
  }

  private frameAt(i: number): Token[] {
    const size = Math.max(1, Math.floor(this.opts.chunkSize));
    const out: Token[] = [];
    for (let j = i; j < this.tokens.length && out.length < size; j++) {
      const t = this.tokens[j];
      out.push(t);
      // Keep multi-word frames inside one phrase.
      if (isBoundary(t) || (size > 1 && t.clauseEnd)) break;
    }
    return out;
  }

  private schedule(): void {
    this.clear();
    let ms = frameDelay(this.frame, this.opts);
    if (this.ramp > 0) {
      ms *= 1 + this.ramp * 0.25;
      this.ramp--;
    }
    this.timer = setTimeout(() => this.advance(), ms);
  }

  private advance(): void {
    this.timer = null;
    const next = this.pos + this.frame.length;
    if (next >= this.tokens.length) {
      this.playing = false;
      this.finished = true;
      this.emit();
      return;
    }
    this.pos = next;
    this.frame = this.frameAt(next);
    this.emit();
    if (this.playing) this.schedule();
  }

  private clear(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private emit(): void {
    this.listener(this.state());
  }
}
