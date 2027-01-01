import { clamp, RESTS, type Step } from './motion';

/**
 * The landing page's light-fibre film (D-031): when each text block is on screen, as a function of one scroll value
 * `p` from 0 (top of the film) to 1 (its end). The WebGL scene reads the same numbers, so a headline shows exactly
 * while the fibres act it out. No DOM and no WebGL here, so it is unit-tested.
 */

export interface Window {
  /** The block comes on (its words slide in) once `p` reaches this. 0 for the first block: on at load. */
  on: number;
  /** From here it slides up and fades with the scroll... */
  exit: number;
  /** ...and it is gone by here. 1 or more for the last block: it never leaves. */
  gone: number;
}

export const WINDOWS: Record<Step, Window> = {
  watch: { on: 0, exit: 0.075, gone: 0.125 },
  read: { on: 0.17, exit: 0.36, gone: 0.42 },
  score: { on: 0.6, exit: 0.735, gone: 0.78 },
  alert: { on: 0.905, exit: 2, gone: 3 },
};

export interface BlockState {
  /** Whether the block is showing: its words in, its links clickable. */
  on: boolean;
  /** How far it has left, 0 to 1: it moves up and fades by this much. */
  out: number;
}

export function blockState(p: number, w: Window): BlockState {
  const out = clamp((p - w.exit) / (w.gone - w.exit));
  return { on: p >= w.on && out < 1, out };
}

/**
 * Where on the page each step rests: the scroll position, in pixels from the film's top, at which its block shows
 * in full. The browser tests scroll here.
 */
export function restOffset(step: Step, filmHeight: number, viewport: number): number {
  return Math.round(RESTS[step] * Math.max(0, filmHeight - viewport));
}

/**
 * The first characters of `text` as they are, the rest as random letters: an eyebrow "decoding" in. `shown` is how
 * many are settled. Spaces and punctuation stay put, so the line never changes length (eyebrows are monospaced).
 */
export function scramble(text: string, shown: number, random: () => number): string {
  const glyphs = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    out += i < shown || !/[A-Za-z0-9]/.test(ch) ? ch : glyphs[Math.floor(random() * glyphs.length)]!;
  }
  return out;
}

/** A small seeded random number generator (mulberry32), so the fibres look the same on every visit. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
