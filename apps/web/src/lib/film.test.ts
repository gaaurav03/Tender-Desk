import { describe, expect, it } from 'vitest';
import { blockState, restOffset, scramble, seeded, WINDOWS } from './film';
import { RESTS, STEPS, stepAt } from './motion';

// D-031: the landing page's fibre film. Its text follows one scroll value, so it plays the same both ways.

describe('D-031 text blocks', () => {
  it('shows each block at its own step and no other block with it', () => {
    for (const step of STEPS) {
      const showing = STEPS.filter((s) => blockState(RESTS[step], WINDOWS[s]).on);
      expect(showing).toEqual([step]);
      expect(blockState(RESTS[step], WINDOWS[step]).out).toBe(0);
    }
  });

  it('keeps the blocks in story order, and every rest inside its own window', () => {
    for (let i = 0; i < STEPS.length; i++) {
      const w = WINDOWS[STEPS[i]!];
      expect(w.on <= RESTS[STEPS[i]!] && RESTS[STEPS[i]!] <= w.exit).toBe(true);
      expect(w.exit < w.gone).toBe(true);
      if (i > 0) expect(WINDOWS[STEPS[i - 1]!].gone <= w.on).toBe(true);
      expect(stepAt(RESTS[STEPS[i]!])).toBe(STEPS[i]);
    }
  });

  it('slides a block out with the scroll and brings it back the same way', () => {
    const w = WINDOWS.read;
    const mid = (w.exit + w.gone) / 2;
    expect(blockState(mid, w).on).toBe(true);
    expect(blockState(mid, w).out).toBeCloseTo(0.5);
    expect(blockState(w.gone, w).on).toBe(false);
    expect(blockState(w.on - 0.01, w).on).toBe(false);
    // The last block never leaves: the film ends on it.
    expect(blockState(1, WINDOWS.alert)).toEqual({ on: true, out: 0 });
  });

  it('gives the scroll position where each step rests, inside the film', () => {
    expect(restOffset('watch', 6000, 1000)).toBe(0);
    expect(restOffset('alert', 6000, 1000)).toBe(5000);
    expect(restOffset('read', 6000, 1000)).toBe(Math.round(RESTS.read * 5000));
    expect(restOffset('score', 500, 1000)).toBe(0); // shorter than the screen: never negative
  });
});

describe('D-031 eyebrow decoding and seeds', () => {
  it('settles the first characters, keeps spaces and punctuation, and never changes the length', () => {
    const text = '02 · Read the page';
    const r = seeded(1);
    expect(scramble(text, text.length, r)).toBe(text);
    const half = scramble(text, 5, r);
    expect(half).toHaveLength(text.length);
    expect(half.slice(0, 5)).toBe(text.slice(0, 5));
    expect(half[9]).toBe(' ');
    expect(scramble(text, 0, r)[3]).toBe('·');
  });

  it('gives the same numbers for the same seed, between 0 and 1', () => {
    const a = seeded(42);
    const b = seeded(42);
    const xs = Array.from({ length: 50 }, () => a());
    expect(Array.from({ length: 50 }, () => b())).toEqual(xs);
    for (const x of xs) expect(x >= 0 && x < 1).toBe(true);
    expect(new Set(xs).size).toBe(50);
  });
});
