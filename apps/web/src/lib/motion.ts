/**
 * Plain functions of one scroll value, for the landing page's story (D-030, D-031). No DOM and no WebGL here, so
 * they are unit-tested and the scene plays the same forwards and backwards.
 */

export const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));

/** How far a tall section has been scrolled through: 0 when its top reaches the top, 1 at its end. */
export function sectionProgress(top: number, height: number, viewport: number): number {
  return clamp(-top / Math.max(1, height - viewport));
}

/**
 * Moves `value` towards `target`, the same at any frame rate. `dt` is capped so a hidden tab does not jump.
 * With `instant` (reduced motion) it lands on the target at once.
 */
export function damp(value: number, target: number, dt: number, speed: number, instant = false): number {
  if (instant) return target;
  const k = 1 - Math.exp(-Math.min(dt, 0.05) * speed);
  return value + (target - value) * k;
}

export type Key = readonly [at: number, value: number];

/** The value at `p`, easing in and out of every key: a move with a rest at each key. */
export function keys(p: number, list: readonly Key[]): number {
  const first = list[0]!;
  if (p <= first[0]) return first[1];
  for (let i = 1; i < list.length; i++) {
    const [b, y] = list[i]!;
    if (p <= b) {
      const [a, x] = list[i - 1]!;
      const t = b === a ? 1 : (p - a) / (b - a);
      return x + (y - x) * t * t * (3 - 2 * t);
    }
  }
  return list[list.length - 1]![1];
}

/**
 * One smooth line through every key that never goes past a key's value (monotone cubic, Fritsch–Carlson). Two equal
 * keys in a row make a rest. Returns a function of `p`.
 */
export function curve(list: readonly Key[]): (p: number) => number {
  const n = list.length;
  const x = list.map((k) => k[0]);
  const y = list.map((k) => k[1]);
  const d: number[] = [];
  const m = new Array<number>(n).fill(0);
  for (let i = 0; i < n - 1; i++) d[i] = (y[i + 1]! - y[i]!) / (x[i + 1]! - x[i]!);
  for (let i = 1; i < n - 1; i++) {
    const before = d[i - 1]!;
    const after = d[i]!;
    if (before * after <= 0) continue;
    const a = x[i]! - x[i - 1]!;
    const b = x[i + 1]! - x[i]!;
    m[i] = (3 * (a + b)) / ((2 * b + a) / before + (b + 2 * a) / after);
  }
  return (p: number) => {
    if (p <= x[0]!) return y[0]!;
    if (p >= x[n - 1]!) return y[n - 1]!;
    let i = 0;
    while (p > x[i + 1]!) i++;
    const h = x[i + 1]! - x[i]!;
    const t = (p - x[i]!) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * y[i]! +
      (t3 - 2 * t2 + t) * h * m[i]! +
      (3 * t2 - 2 * t3) * y[i + 1]! +
      (t3 - t2) * h * m[i + 1]!
    );
  };
}

/** 0 before `a`, rising to 1 at `b`, holding until `c`, falling to 0 at `d`: when a label is shown. */
export function shown(p: number, a: number, b: number, c: number, d: number): number {
  if (p <= a || p >= d) return 0;
  if (p < b) return smooth((p - a) / (b - a));
  if (p <= c) return 1;
  return smooth(1 - (p - c) / (d - c));
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * The story's four steps and where each rests (D-031: the fibre film's beats). The scene and the page's text read
 * the same list, so a headline is on screen exactly while its part of the film plays.
 */
export const STEPS = ['watch', 'read', 'score', 'alert'] as const;
export type Step = (typeof STEPS)[number];
export const RESTS: Record<Step, number> = { watch: 0, read: 0.28, score: 0.67, alert: 1 };

/** The step whose rest is nearest to `p`. */
export function stepAt(p: number): Step {
  let best: Step = 'watch';
  for (const s of STEPS) if (Math.abs(RESTS[s] - p) < Math.abs(RESTS[best] - p)) best = s;
  return best;
}
