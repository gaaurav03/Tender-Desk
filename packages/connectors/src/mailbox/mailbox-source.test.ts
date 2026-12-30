import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { alertBlocks, alertsToListings, readAlertEmail } from './alert-email';
import { AlertMailboxSource } from './mailbox-source';

// T-05: the alert mailbox, on sample alert emails in the shapes GeM and CPPP send.

const SENDERS = ['gem.gov.in', 'eprocure.gov.in', 'nic.in'];
const raw = (name: string) => readFileSync(join(__dirname, 'samples', name));
const read = (name: string, uid = 1) => readAlertEmail(uid, raw(name));

describe('T-05 reading alert emails', () => {
  it('T-05 decodes a multipart quoted-printable alert, keeping its sender and text', async () => {
    const e = await read('gem-alert.eml');
    expect(e).toMatchObject({ from: 'noreply-alerts@gem.gov.in', forged: false });
    expect(e.subject).toBe('GeM Bid Alert: 2 new bids in your categories');
    expect(e.text).toContain('Supply of Laptops – Intel Core i7'); // the en dash survives quoted-printable
    expect(e.date).toBe('2026-12-29T04:45:00.000Z');
  });

  it('T-05 two tenders in one GeM alert become two listings, linked to the portal', async () => {
    const r = alertsToListings([await read('gem-alert.eml')], SENDERS);
    expect(r.rejectedRows).toEqual([]);
    expect(r.tenders.map((t) => t.tenderNumber)).toEqual(['GEM/2026/B/7790011', 'GEM/2026/B/7790054']);
    expect(r.tenders[0]).toMatchObject({
      sourceRef: 'GEM/2026/B/7790011',
      title: 'Custom Bid for Services - Development of Web Portal for Tribal Welfare Schemes',
      buyer: 'Department of Tribal Welfare, Ministry of Tribal Affairs',
      url: 'https://bidplus.gem.gov.in/showbidDocument/7790011',
      closingTimeStated: true,
    });
    expect(r.tenders[0]!.closingAt.toISOString()).toBe('2027-01-18T09:30:00.000Z');
  });

  it('PRD §4 an alert never leads to reading the portal: no document link, and the source refuses to fetch one', async () => {
    const r = alertsToListings([await read('gem-alert.eml')], SENDERS);
    expect(r.tenders.every((t) => t.documentUrl === null)).toBe(true);
    expect(() => new AlertMailboxSource('alerts', null).fetchDocument()).toThrow("that portal's connector");
  });

  it('T-05 a base64 CPPP alert with an AM/PM closing time and a state', async () => {
    const r = alertsToListings([await read('cppp-alert.eml')], SENDERS);
    expect(r.tenders).toHaveLength(1);
    expect(r.tenders[0]).toMatchObject({
      tenderNumber: '2026_NIC_123456_1',
      title: 'Annual Maintenance and Support of e-Office Software for Regional Offices',
      state: 'Delhi',
    });
    expect(r.tenders[0]!.closingAt.toISOString()).toBe('2027-01-20T09:30:00.000Z');
  });

  it('T-05 an email from a sender not on the list, or one whose domain check failed, is ignored', async () => {
    const r = alertsToListings([await read('other-sender.eml'), await read('forged-gem.eml')], SENDERS);
    expect(r).toEqual({ tenders: [], rejectedRows: [], portalTotal: null, nextPage: null });
    expect((await read('forged-gem.eml')).forged).toBe(true);
  });

  it('T-05 an alert from the portal with no tender in it is counted, so a format change shows up', async () => {
    const r = alertsToListings([await read('no-tender.eml')], SENDERS);
    expect(r.rejectedRows).toEqual([
      { reason: 'no tender found in the alert', raw: expect.stringContaining('password') },
    ]);
  });

  it('T-05 a block missing the closing date is rejected with the reason', () => {
    const r = alertsToListings(
      [
        {
          uid: 9,
          from: 'alerts@gem.gov.in',
          subject: 's',
          date: null,
          text: 'Bid Number: GEM/2026/B/1\nItem/Category: Development of a portal\nDepartment: X\n',
          forged: false,
        },
      ],
      SENDERS,
    );
    expect(r.rejectedRows[0]!.reason).toBe('missing closing');
  });

  it('T-05 a subdomain of an allowed sender counts; a look-alike domain does not', () => {
    const text = 'Bid Number: A1\nTitle: Software support\nDepartment: X\nClosing Date: 25-01-2027 15:00\n';
    const mail = (from: string) => ({ uid: 1, from, subject: '', date: null, text, forged: false });
    expect(alertsToListings([mail('a@alerts.nic.in')], SENDERS).tenders).toHaveLength(1);
    expect(alertsToListings([mail('a@fakenic.in')], SENDERS).tenders).toHaveLength(0);
  });

  it('T-05 splits blocks on separator lines and on a second tender number', () => {
    expect(alertBlocks('Bid No: 1\nTitle: A\nBid No: 2\nTitle: B\n=====\nTender ID: 3\n')).toEqual([
      { number: '1', title: 'A' },
      { number: '2', title: 'B' },
      { number: '3' },
    ]);
  });

  it('T-05 keeps colons inside a value and spaces around a label; ignores a line with no value', () => {
    expect(alertBlocks('  Bid No :  GEM/2026/B/1  \nLink: https://bidplus.gem.gov.in/x\nTitle:   \n')).toEqual([
      { number: 'GEM/2026/B/1', link: 'https://bidplus.gem.gov.in/x' },
    ]);
  });

  it('T-05 a hostile email with a very long line of spaces is read in linear time (CodeQL polynomial-redos)', () => {
    const hostile = ['A :' + ' '.repeat(200_000) + 'x', 'A :a' + ' '.repeat(200_000), 'Bid No: 9'].join('\n');
    const started = performance.now();
    expect(alertBlocks(hostile)).toEqual([{ number: '9' }]);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('T-05 the alert mailbox as a source', () => {
  it('T-05 reads the last two days on a fast check and turns the emails into listings', async () => {
    const asked: Date[] = [];
    const src = new AlertMailboxSource(
      'alerts',
      {
        reader: {
          fetchSince: async (since) => {
            asked.push(since);
            return [
              { uid: 1, raw: raw('gem-alert.eml') },
              { uid: 2, raw: raw('cppp-alert.eml') },
              { uid: 3, raw: raw('forged-gem.eml') },
            ];
          },
        },
        folder: 'INBOX',
        senders: SENDERS,
      },
      () => new Date('2026-12-30T06:00:00Z'),
    );
    expect(src.listing).toBe('stream');
    const page = await src.fetchPage({ checkType: 'fast', page: 1 });
    expect(asked[0]!.toISOString()).toBe('2026-12-28T06:00:00.000Z');
    expect(src.parsePage(page).tenders.map((t) => t.tenderNumber)).toEqual([
      'GEM/2026/B/7790011',
      'GEM/2026/B/7790054',
      '2026_NIC_123456_1',
    ]);
  });

  it('T-05 not set up: a clear message', async () => {
    await expect(new AlertMailboxSource('alerts', null).fetchPage({ checkType: 'fast', page: 1 })).rejects.toThrow(
      'set MAILBOX_HOST, MAILBOX_USER and MAILBOX_PASS',
    );
  });
});
