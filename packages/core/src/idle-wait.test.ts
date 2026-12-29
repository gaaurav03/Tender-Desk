import { describe, expect, it } from 'vitest';
import { idleWaitMs } from './infra';

describe('D-027 an idle worker slot waits longer each empty round', () => {
  it('D-027 waits 1, 2, 4, 8 seconds, then holds at the cap', () => {
    expect([1, 2, 3, 4, 5, 6, 20].map((r) => idleWaitMs(r, 10))).toEqual([
      1000, 2000, 4000, 8000, 10_000, 10_000, 10_000,
    ]);
  });

  it('D-027 a cap of 1 second keeps the old once-a-second rhythm', () => {
    expect([1, 2, 9].map((r) => idleWaitMs(r, 1))).toEqual([1000, 1000, 1000]);
  });

  it('D-027 a round that just ran a job (0 empty rounds) waits the shortest time', () => {
    expect(idleWaitMs(0, 10)).toBe(1000);
  });
});
