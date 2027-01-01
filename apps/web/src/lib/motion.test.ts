import { describe, expect, it } from 'vitest';
import { clamp, curve, damp, keys, RESTS, sectionProgress, shown, stepAt } from './motion';

// D-030: the landing page's 3D story is a function of one scroll value, so it plays the same both ways.

describe('D-030 scroll progress', () => {
  it('runs from 0 at the section top to 1 at its end, and never outside', () => {
    expect(sectionProgress(0, 4000, 1000)).toBe(0);
    expect(sectionProgress(-1500, 4000, 1000)).toBe(0.5);
    expect(sectionProgress(-3000, 4000, 1000)).toBe(1);
    expect(sectionProgress(300, 4000, 1000)).toBe(0);
    expect(sectionProgress(-9000, 4000, 1000)).toBe(1);
    expect(sectionProgress(-10, 500, 1000)).toBe(1); // shorter than the screen: no division by zero or below
  });

  it('smooths the same at 60 and 120 frames a second, and lands at once with reduced motion', () => {
    let at60 = 0;
    for (let i = 0; i < 60; i++) at60 = damp(at60, 1, 1 / 60, 6);
    let at120 = 0;
    for (let i = 0; i < 120; i++) at120 = damp(at120, 1, 1 / 120, 6);
    expect(Math.abs(at60 - at120)).toBeLessThan(1e-9);
    expect(damp(0, 1, 5, 6)).toBeLessThan(0.3); // a long pause (hidden tab) does not jump to the end
    expect(damp(0.2, 0.9, 0.016, 6, true)).toBe(0.9);
  });
});

describe('D-030 keyframes', () => {
  const lift: [number, number][] = [
    [0, 0],
    [0.4, 2],
    [0.6, 2],
    [1, -1],
  ];

  it('keys() holds every key and rests between equal keys', () => {
    expect(keys(-1, lift)).toBe(0);
    expect(keys(0.4, lift)).toBe(2);
    expect(keys(0.5, lift)).toBe(2);
    expect(keys(1, lift)).toBe(-1);
    expect(keys(2, lift)).toBe(-1);
    expect(keys(0.2, lift)).toBeCloseTo(1);
  });

  it('curve() passes through every key and never overshoots one', () => {
    const f = curve([
      [0, 0],
      [0.3, 1],
      [0.6, 4],
      [1, 5],
    ]);
    expect(f(0)).toBe(0);
    expect(f(0.3)).toBeCloseTo(1);
    expect(f(0.6)).toBeCloseTo(4);
    expect(f(1)).toBe(5);
    let last = -Infinity;
    for (let p = 0; p <= 1; p += 0.01) {
      const v = f(p);
      expect(v).toBeGreaterThanOrEqual(last - 1e-9); // rising keys give a line that only rises
      expect(v).toBeLessThanOrEqual(5);
      last = v;
    }
    const rest = curve([
      [0, 0],
      [0.4, 1],
      [0.6, 1],
      [1, 0],
    ]);
    for (let p = 0.4; p <= 0.6; p += 0.05) expect(rest(p)).toBeCloseTo(1);
  });

  it('plays backwards exactly as forwards: the same p gives the same pose', () => {
    const f = curve(lift);
    const forwards = [0.1, 0.35, 0.7, 0.95].map(f);
    const backwards = [0.95, 0.7, 0.35, 0.1].map(f).reverse();
    expect(backwards).toEqual(forwards);
  });
});

describe('D-030 steps and labels', () => {
  it('shows a label only inside its window, fully between its middle keys', () => {
    expect(shown(0.1, 0.2, 0.3, 0.5, 0.6)).toBe(0);
    expect(shown(0.4, 0.2, 0.3, 0.5, 0.6)).toBe(1);
    expect(shown(0.25, 0.2, 0.3, 0.5, 0.6)).toBeCloseTo(0.5);
    expect(shown(0.7, 0.2, 0.3, 0.5, 0.6)).toBe(0);
  });

  it('names the step nearest to the scroll value, in story order', () => {
    expect(stepAt(0)).toBe('watch');
    expect(stepAt(RESTS.read)).toBe('read');
    expect(stepAt(RESTS.score + 0.05)).toBe('score');
    expect(stepAt(1)).toBe('alert');
    expect(RESTS.watch < RESTS.read && RESTS.read < RESTS.score && RESTS.score < RESTS.alert).toBe(true);
    expect(clamp(2)).toBe(1);
  });
});
