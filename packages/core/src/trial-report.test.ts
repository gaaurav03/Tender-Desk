import { describe, expect, it } from 'vitest';
import { fromIST } from '@tf/domain';
import { isoDay, parseTrialDate, renderTrialDay, trialWarnings, type TrialDay } from './trial-report';

function day(patch: Partial<TrialDay> = {}): TrialDay {
  return {
    day: fromIST(2026, 12, 30),
    generatedAt: fromIST(2026, 12, 31, 7, 5),
    sources: [
      {
        id: 'p1',
        name: 'Portal One',
        status: 'active',
        runs: 96,
        failed: 0,
        skipped: 0,
        rows: 4800,
        newTenders: 12,
        possibleGaps: 0,
        consecutiveFailures: 0,
        lastError: null,
      },
      {
        id: 'p2',
        name: 'Feed | Two',
        status: 'disabled',
        runs: 0,
        failed: 0,
        skipped: 0,
        rows: 0,
        newTenders: 0,
        possibleGaps: 0,
        consecutiveFailures: 0,
        lastError: null,
      },
    ],
    tenders: { new: 12, scored: 3, rejected: 8, toReview: 1, notAssessed: 0 },
    alertLevels: { instant: 1, dashboard: 11 },
    messages: [
      { channel: 'whatsapp', state: 'delivered', count: 4 },
      { channel: 'email', state: 'accepted', count: 1 },
    ],
    review: { openedByKind: { unsure_work_type: 1 }, resolved: 2, openNow: 5 },
    decisions: [{ toStatus: 'reviewing', channel: 'whatsapp', count: 2 }],
    ai: { calls: 7, failed: 0, costPaise: 4_250, capPaise: 50_000 },
    ...patch,
  };
}

describe('T-05 daily trial report', () => {
  it('T-05 a quiet day says so, and counts what happened', () => {
    const text = renderTrialDay(day());
    expect(trialWarnings(day())).toEqual([]);
    expect(text).toContain('# Trial report: 2026-12-30');
    expect(text).toContain('Nothing: every active source ran and no alert failed.');
    expect(text).toContain('**12** new tenders: 3 scored, 8 not software, 1 sent to review.');
    expect(text).toContain('**5** of 5 messages taken by WhatsApp or email.');
    expect(text).toContain('unsure work type: 1');
    expect(text).toContain('| Feed \\| Two | disabled |'); // a pipe in a name does not break the table
  });

  it('T-05 a backslash before a pipe cannot undo the escaping (CodeQL incomplete-sanitization)', () => {
    const d = day({ sources: [{ ...day().sources[0]!, name: 'Odd \\', lastError: 'a\\|b' }] });
    expect(renderTrialDay(d)).toContain('| Odd \\\\ | active |');
    expect(renderTrialDay(d)).toContain('| a\\\\\\|b |');
  });

  it('T-05 failures, gaps, lost alerts and the AI limit come first, worst first', () => {
    const d = day({
      sources: [
        { ...day().sources[0]!, runs: 10, failed: 10, lastError: 'Portal answered 503' },
        { ...day().sources[0]!, id: 'p3', name: 'Portal Three', runs: 0 },
        { ...day().sources[0]!, id: 'p4', name: 'Portal Four', failed: 2, possibleGaps: 1 },
      ],
      messages: [
        { channel: 'whatsapp', state: 'failed', count: 2 },
        { channel: 'whatsapp', state: 'uncertain', count: 1 },
      ],
      tenders: { new: 2, scored: 0, rejected: 0, toReview: 0, notAssessed: 2 },
      ai: { calls: 40, failed: 1, costPaise: 50_000, capPaise: 50_000 },
    });
    expect(trialWarnings(d)).toEqual([
      'Every check of Portal One failed: Portal answered 503.',
      'Portal Three did not run at all.',
      'Portal Four: 2 of 96 checks failed.',
      'Portal Four: 1 possible gap(s); tenders may have been missed.',
      '3 message(s) failed, are uncertain or are held: check who missed an alert.',
      '2 new tender(s) have no assessment yet.',
      'The daily AI limit was reached.',
    ]);
  });

  it('T-05 a source that is off is not a warning', () => {
    expect(trialWarnings(day({ sources: [day().sources[1]!] }))).toEqual([]);
  });

  it('T-05 the day is an IST calendar day, and a typo is refused', () => {
    expect(isoDay(parseTrialDate('2026-12-30'))).toBe('2026-12-30');
    expect(parseTrialDate('2026-12-30').toISOString()).toBe('2026-12-29T18:30:00.000Z');
    expect(() => parseTrialDate('30-12-2026')).toThrow(/YYYY-MM-DD/);
    expect(() => parseTrialDate('2026-02-30')).toThrow(/no day 2026-02-30/);
  });
});
