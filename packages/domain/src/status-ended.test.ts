import { describe, expect, it } from 'vitest';
import { availableActions, checkTransition, ENDED_PORTAL_STATUSES, endedReason } from './status';

const now = new Date('2026-12-30T06:00:00Z');
const later = new Date(now.getTime() + 5 * 86_400_000);
const earlier = new Date(now.getTime() - 60_000);
const reviewer = { actor: { role: 'reviewer' as const }, channel: 'dashboard' as const, now };

describe('U-05 a tender that takes no more bids', () => {
  it('U-05 the portal status wins over a closing date still in the future', () => {
    expect(endedReason({ closingAt: later, portalStatus: 'awarded' }, now)).toBe('awarded');
    expect(endedReason({ closingAt: later, portalStatus: 'under_evaluation' }, now)).toBe('under_evaluation');
    expect(endedReason({ closingAt: later, portalStatus: 'cancelled' }, now)).toBe('cancelled');
    expect(endedReason({ closingAt: earlier, portalStatus: 'open' }, now)).toBe('closed');
    expect(endedReason({ closingAt: later, portalStatus: 'open' }, now)).toBeNull();
    expect(endedReason({ closingAt: null, portalStatus: 'unknown' }, now)).toBeNull();
    expect(ENDED_PORTAL_STATUSES).toEqual(['closed', 'under_evaluation', 'awarded', 'cancelled']);
  });

  it('U-05 an awarded tender cannot be pursued, though its closing date is days away', () => {
    expect(
      checkTransition({ ...reviewer, from: 'new', to: 'interested', closingAt: later, portalStatus: 'awarded' }),
    ).toEqual({ ok: false, code: 'CLOSED', message: 'The tender has been awarded on the portal' });
    const actions = availableActions({ ...reviewer, from: 'new', closingAt: later, portalStatus: 'under_evaluation' });
    expect(actions.filter((a) => a.allowed).map((a) => a.to)).toEqual(['skipped']);
  });

  it('U-05 the outcome of a submitted bid can still be recorded after the portal closes', () => {
    const actions = availableActions({ ...reviewer, from: 'submitted', closingAt: earlier, portalStatus: 'awarded' });
    expect(actions.filter((a) => a.allowed).map((a) => a.to)).toEqual(['won', 'lost']);
  });

  it('U-05 a cancelled tender says it was cancelled, not just closed', () => {
    expect(
      checkTransition({ ...reviewer, from: 'skipped', to: 'reviewing', closingAt: earlier, portalStatus: 'cancelled' }),
    ).toMatchObject({ code: 'CANCELLED' });
  });
});
