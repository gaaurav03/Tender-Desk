import { describe, expect, it } from 'vitest';
import {
  addWorkingHours,
  availableActions,
  checkTransition,
  completedFinancialYears,
  csvCell,
  deliveryTime,
  duplicateVerdict,
  reissueOf,
  findTerms,
  formatINR,
  formatINRCompact,
  formatIST,
  fromIST,
  lakh,
  makeSendKey,
  parseIndianAmount,
  parseIndianDateTime,
  planReminders,
  verifyEvidence,
} from './index';

describe('money', () => {
  it('parses Indian grouping, lakh and crore without floats', () => {
    expect(parseIndianAmount('₹38,00,000')).toMatchObject({ ok: true, paise: 380_000_000 });
    expect(parseIndianAmount('Rs. 1.52 Crore')).toMatchObject({ ok: true, paise: 1_520_000_000 });
    expect(parseIndianAmount('38 lakh')).toMatchObject({ ok: true, paise: lakh(38) });
    expect(parseIndianAmount('INR 1,90,000/-')).toMatchObject({ ok: true, paise: 19_000_000 });
    expect(parseIndianAmount('12.5 thousand')).toMatchObject({ ok: true, paise: 1_250_000 });
    expect(parseIndianAmount('0.1 lakh')).toMatchObject({ ok: true, paise: 1_000_000 });
  });
  it('EC-33: uses a unit stated only in the heading; unclear unit stays unknown', () => {
    expect(parseIndianAmount('38', { unitHint: 'Estimated value (₹ in lakh)' })).toMatchObject({
      ok: true,
      paise: lakh(38),
    });
    expect(parseIndianAmount('38')).toMatchObject({ ok: false, reason: 'unit unclear' });
  });
  it('EC-32: value hidden or "refer to document" is unknown, not zero', () => {
    expect(parseIndianAmount('Refer to bid document').ok).toBe(false);
    expect(parseIndianAmount('').ok).toBe(false);
  });
  it('explicit "not required" is zero', () => {
    expect(parseIndianAmount('Not required')).toMatchObject({ ok: true, paise: 0 });
  });
  it('formats with Indian grouping', () => {
    expect(formatINR(380_000_000)).toBe('₹38,00,000');
    expect(formatINR(2_500_000_050)).toBe('₹2,50,00,000.50');
    expect(formatINR(null)).toBe('Not stated');
    expect(formatINRCompact(lakh(38))).toBe('₹38 lakh');
    expect(formatINRCompact(1_520_000_000)).toBe('₹1.52 crore');
    expect(formatINRCompact(4_500_000)).toBe('₹45,000');
  });
});

describe('dates', () => {
  it('EC-22: 04-01-2027 is 4 January, never US order', () => {
    const r = parseIndianDateTime('04-01-2027 15:00:00');
    expect(r.ok && r.at.toISOString()).toBe('2027-01-04T09:30:00.000Z');
  });
  it('reads IST and stores UTC', () => {
    const r = parseIndianDateTime('21-08-2026 11:00 AM');
    expect(r.ok && r.at.toISOString()).toBe('2026-08-21T05:30:00.000Z');
    const m = parseIndianDateTime('21 Aug 2026, 11:00 AM');
    expect(m.ok && m.at.toISOString()).toBe('2026-08-21T05:30:00.000Z');
  });
  it('EC-21: 24:00 is the end of that day; 00:00 is flagged', () => {
    const r = parseIndianDateTime('24-12-2026 24:00');
    expect(r.ok && r.at.toISOString()).toBe(fromIST(2026, 12, 25).toISOString());
    expect(r.ok && r.flags).toContain('end_of_day_2400');
    const z = parseIndianDateTime('24-12-2026 00:00');
    expect(z.ok && z.flags).toContain('midnight_needs_confirmation');
  });
  it('a date without a time is stored with the time unknown', () => {
    const r = parseIndianDateTime('21-08-2026');
    expect(r.ok && r.timeStated).toBe(false);
    expect(formatIST(fromIST(2026, 8, 21), false)).toBe('21 Aug 2026 (time not stated)');
  });
  it('accepts the separators and time suffixes the portals use', () => {
    const at = (s: string) => {
      const r = parseIndianDateTime(s);
      return r.ok ? r.at.toISOString() : r.reason;
    };
    const want = '2026-08-20T11:00:00.000Z'; // 16:30 IST
    expect(at('20-08-2026, 16:30')).toBe(want);
    expect(at('20/08/2026 16:30 hrs')).toBe(want);
    expect(at('20.08.2026 4:30 PM IST')).toBe(want);
    expect(at('2026-08-20T16:30')).toBe(want);
    expect(at('20 Aug 2026 16:30hrs')).toBe(want);
    expect(at('20-Aug-2026, 04:30 p.m.')).toBe(want);
  });
  it('a crafted long date string is handled quickly (no ReDoS)', () => {
    const inputs = [
      // On their own, the patterns before the fix took 1.8 s on the first string (48 s at five times the size).
      // The parser collapses whitespace first, which hid the problem; this guards both layers.
      `20-08-2026${' ,'.repeat(10_000)}\n`,
      `20 Aug 2026${' ,'.repeat(10_000)}\n`,
      `20-08-2026 16:30${' '.repeat(10_000)}x`,
    ];
    for (const s of inputs) {
      const started = performance.now();
      parseIndianDateTime(s);
      expect(performance.now() - started).toBeLessThan(100);
    }
  });
  it('rejects impossible dates', () => {
    expect(parseIndianDateTime('31-02-2026').ok).toBe(false);
    expect(parseIndianDateTime('tomorrow').ok).toBe(false);
  });
  it('formats as "24 Dec 2026, 3:00 PM"', () => {
    expect(formatIST(fromIST(2026, 12, 24, 15))).toBe('24 Dec 2026, 3:00 PM');
  });
  it('financial years', () => {
    expect(completedFinancialYears(fromIST(2026, 8, 21), 3)).toEqual(['2025-26', '2024-25', '2023-24']);
    expect(completedFinancialYears(fromIST(2026, 2, 1), 1)).toEqual(['2024-25']);
  });
  it('working hours: 4 working hours from 5 PM Saturday lands on Monday', () => {
    const sat5pm = fromIST(2026, 12, 26, 17); // 26 Dec 2026 is a Saturday
    expect(addWorkingHours(sat5pm, 4).toISOString()).toBe(fromIST(2026, 12, 28, 12).toISOString());
  });
  it('quiet hours hold until 8 AM, except tenders closing before noon next day', () => {
    const tenPm = fromIST(2026, 12, 24, 22);
    expect(deliveryTime(tenPm).toISOString()).toBe(fromIST(2026, 12, 25, 8).toISOString());
    expect(deliveryTime(tenPm, { closingAt: fromIST(2026, 12, 25, 11) }).toISOString()).toBe(tenPm.toISOString());
    expect(deliveryTime(tenPm, { urgent: true }).toISOString()).toBe(tenPm.toISOString()); // EC-15
  });
});

describe('term matching', () => {
  it('matches whole words only; short terms never match inside longer words', () => {
    expect(findTerms('Supply of ERPNext licences', ['ERP'])).toEqual([]);
    expect(findTerms('Implementation of ERP for university', ['ERP'])).toEqual(['ERP']);
    expect(findTerms('Dismissal records', ['MIS'])).toEqual([]);
  });
  it('folds spelling variants', () => {
    expect(findTerms('Antivirus license renewal', ['licence renewal'])).toEqual(['licence renewal']);
    expect(findTerms('Web site development', ['website development'])).toEqual(['website development']);
    expect(findTerms('E Office implementation', ['e-office'])).toEqual(['e-office']);
  });
  it('EC-12: keeps Hindi text intact', () => {
    expect(findTerms('वेब पोर्टल का विकास (web portal development)', ['web portal'])).toEqual(['web portal']);
  });
});

describe('team status', () => {
  const now = fromIST(2026, 12, 24, 12);
  const open = new Date(now.getTime() + 5 * 86_400_000);
  const ctx = { actor: { role: 'reviewer' as const }, channel: 'dashboard' as const, closingAt: open, now };
  it('follows the transition table', () => {
    expect(checkTransition({ ...ctx, from: 'new', to: 'interested' }).ok).toBe(true);
    expect(checkTransition({ ...ctx, from: 'new', to: 'approved' })).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
  });
  it('skip needs a reason; preparing needs an assignee; approval is admin only', () => {
    expect(checkTransition({ ...ctx, from: 'reviewing', to: 'skipped' })).toMatchObject({
      ok: false,
      code: 'REASON_REQUIRED',
    });
    expect(checkTransition({ ...ctx, from: 'interested', to: 'preparing' })).toMatchObject({
      ok: false,
      code: 'ASSIGNEE_REQUIRED',
    });
    expect(checkTransition({ ...ctx, from: 'ready_for_approval', to: 'approved' })).toMatchObject({
      ok: false,
      code: 'ADMIN_ONLY',
    });
    expect(checkTransition({ ...ctx, actor: { role: 'admin' }, from: 'ready_for_approval', to: 'approved' }).ok).toBe(
      true,
    );
  });
  it('ready for approval needs the checklist done; submitted needs a reference', () => {
    expect(
      checkTransition({ ...ctx, from: 'preparing', to: 'ready_for_approval', openRequiredItems: 2 }),
    ).toMatchObject({ code: 'CHECKLIST_OPEN' });
    expect(checkTransition({ ...ctx, from: 'approved', to: 'submitted' })).toMatchObject({
      code: 'SUBMISSION_REF_REQUIRED',
    });
  });
  it('WhatsApp can never approve or submit; members cannot change status', () => {
    expect(
      checkTransition({
        ...ctx,
        actor: { role: 'admin' },
        channel: 'whatsapp',
        from: 'ready_for_approval',
        to: 'approved',
      }),
    ).toMatchObject({ code: 'DASHBOARD_ONLY' });
    expect(checkTransition({ ...ctx, actor: { role: 'member' }, from: 'new', to: 'interested' })).toMatchObject({
      code: 'FORBIDDEN',
    });
  });
  it('EC-16: Missed or Skipped reopens only while open', () => {
    expect(checkTransition({ ...ctx, from: 'missed', to: 'reviewing' }).ok).toBe(true);
    expect(
      checkTransition({ ...ctx, from: 'skipped', to: 'reviewing', closingAt: new Date(now.getTime() - 1000) }),
    ).toMatchObject({ code: 'CLOSED' });
  });
  it('Missed is system-only', () => {
    expect(checkTransition({ ...ctx, from: 'preparing', to: 'missed' })).toMatchObject({ code: 'SYSTEM_ONLY' });
    expect(checkTransition({ ...ctx, actor: 'system', channel: 'system', from: 'preparing', to: 'missed' }).ok).toBe(
      true,
    );
  });
  it('EC-50: admin can reverse a mistaken submission with a reason', () => {
    expect(checkTransition({ ...ctx, actor: { role: 'admin' }, from: 'submitted', to: 'approved' })).toMatchObject({
      code: 'REASON_REQUIRED',
    });
    expect(
      checkTransition({
        ...ctx,
        actor: { role: 'admin' },
        from: 'submitted',
        to: 'approved',
        reason: 'Clicked by mistake',
      }).ok,
    ).toBe(true);
  });
  it('disabled actions explain why', () => {
    const a = availableActions({ ...ctx, from: 'interested' });
    expect(a.find((x) => x.to === 'preparing')).toMatchObject({
      allowed: false,
      message: 'Assign someone before preparing',
    });
  });
});

describe('reminders', () => {
  const now = fromIST(2026, 12, 24, 12);
  it('plans 3d / 1d / 4h closing reminders only for active pursuit', () => {
    const closingAt = new Date(now.getTime() + 10 * 86_400_000);
    expect(planReminders({ teamStatus: 'new', closingAt, now })).toEqual([]);
    const r = planReminders({ teamStatus: 'preparing', closingAt, now });
    expect(r.map((x) => x.type)).toEqual(['closing_3d', 'closing_1d', 'closing_4h', 'not_approved_1d']);
  });
  it('passed reminder times collapse into one "Closing soon"', () => {
    const r = planReminders({ teamStatus: 'interested', closingAt: new Date(now.getTime() + 20 * 3_600_000), now });
    expect(r.map((x) => x.type)).toEqual(['closing_4h', 'closing_soon']);
    expect(
      planReminders({
        teamStatus: 'interested',
        closingAt: new Date(now.getTime() + 20 * 3_600_000),
        now,
        closingReminderAlreadySent: true,
      }).map((x) => x.type),
    ).toEqual(['closing_4h']);
  });
  it('EC-14: a changed date produces reminders from the new date only', () => {
    const newClose = new Date(now.getTime() + 15 * 86_400_000);
    const r = planReminders({ teamStatus: 'preparing', closingAt: newClose, now });
    expect(r[0]!.dueAt.toISOString()).toBe(new Date(newClose.getTime() - 3 * 86_400_000).toISOString());
  });
  it('send keys differ by slot so two reminders of one type never collide', () => {
    const a = makeSendKey({
      channel: 'whatsapp',
      tenderId: 't',
      version: 1,
      type: 'closing',
      recipientId: 'u',
      slot: new Date(1),
    });
    const b = makeSendKey({
      channel: 'whatsapp',
      tenderId: 't',
      version: 1,
      type: 'closing',
      recipientId: 'u',
      slot: new Date(2),
    });
    expect(a).not.toBe(b);
  });
});

describe('duplicates and safety', () => {
  const base = {
    tenderNumber: 'GEM/2026/B/7704518',
    buyer: 'General Insurance Corporation of India',
    title: 'Application development staff',
    closingAt: fromIST(2026, 8, 21),
    valuePaise: lakh(38),
    sourceId: 'gem',
  };
  it('same number and buyer on two sources join; EC-13 number alone is never enough', () => {
    expect(duplicateVerdict(base, { ...base, tenderNumber: 'gem/2026/b/ 7704518', sourceId: 'email' })).toBe('same');
    expect(duplicateVerdict(base, { ...base, buyer: 'Indian Railways', sourceId: 'email' })).toBe('different');
  });
  it('similar title, dates and value → suggest to a reviewer, never join', () => {
    expect(
      duplicateVerdict(base, {
        ...base,
        tenderNumber: 'MH/2026/123',
        title: 'Application development staff hiring',
        sourceId: 'mh',
      }),
    ).toBe('suggest');
  });
  it('CSV cells are protected against formula injection', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+91 98')).toBe("'+91 98");
    expect(csvCell('plain')).toBe('plain');
  });
  it('evidence must exist on the page and contain the value', () => {
    const page = 'EMD Amount   1,90,000\nBid End Date/Time 21-08-2026 11:00:00';
    expect(verifyEvidence(page, 'EMD Amount 1,90,000', '1,90,000')).toBe(true);
    expect(verifyEvidence(page, 'EMD Amount 2,00,000', '2,00,000')).toBe(false);
    expect(verifyEvidence(page, 'Bid End Date/Time 21-08-2026 11:00:00', '22-08-2026')).toBe(false);
  });
});

describe('EC-20 cancelled, then reissued', () => {
  const now = new Date('2027-01-10T06:00:00Z');
  const old = {
    id: 'old',
    tenderNumber: 'GEM/2026/B/7700001',
    buyer: 'Pune Municipal Corporation',
    title: 'Development of citizen grievance portal and mobile app',
    cancelledAt: new Date('2026-12-20T06:00:00Z'),
  };
  const fresh = {
    tenderNumber: 'GEM/2027/B/7800002',
    buyer: 'Pune Municipal Corporation Ltd',
    title: 'Re-tender: Development of citizen grievance portal and mobile app (2nd call)',
  };

  it('EC-20 links a new tender to the cancelled one it reissues, ignoring words like re-tender', () => {
    expect(reissueOf(fresh, [old], now)?.id).toBe('old');
  });

  it('EC-20 never links across buyers, on the same number, on a different title, or after 180 days', () => {
    expect(reissueOf({ ...fresh, buyer: 'Nagpur Municipal Corporation' }, [old], now)).toBeNull();
    expect(reissueOf({ ...fresh, tenderNumber: old.tenderNumber }, [old], now)).toBeNull();
    expect(reissueOf({ ...fresh, title: 'Supply of desktop computers and printers' }, [old], now)).toBeNull();
    expect(reissueOf(fresh, [{ ...old, cancelledAt: new Date('2026-06-01T06:00:00Z') }], now)).toBeNull();
  });

  it('EC-20 picks the closest title when the buyer cancelled several', () => {
    const other = { ...old, id: 'other', title: 'Development of citizen grievance portal' };
    expect(reissueOf(fresh, [other, old], now)?.id).toBe('old');
  });
});
