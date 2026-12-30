/**
 * T-02: the Gujarat nProcure connector, on saved pages and small built ones. The list, the listed value (unknown is
 * never zero), rows it must refuse, change notices, captcha and login pages, a changed layout, and the detail page.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NprocureSource } from './nprocure-source';
import { PoliteClient, type RawPage } from '../http';

const FIX = join(__dirname, '..', '..', 'fixtures');
const BASE = 'http://localhost:4100/nprocure';
const raw = (body: string | Buffer, status = 200): RawPage => ({
  url: `${BASE}/tenders?page=1`,
  status,
  fetchedAt: new Date(),
  contentType: 'text/html',
  body: Buffer.from(body),
  hash: 'x',
});
const file = (f: string) => raw(readFileSync(join(FIX, f)));
const http = new PoliteClient({ userAgent: 't', approvedHosts: ['localhost'], allowPrivateHosts: true });
const guj = new NprocureSource('nprocure', BASE, http);
const req = { checkType: 'fast' as const, page: 1 };

/** A list page with the given rows, in the portal's markup. */
const list = (rows: string, extra = '') =>
  raw(`<html><body><div data-marker="nprocure-list"><p id="totalTenders" data-total="3"></p>
    <table id="tenderList"><tbody>${rows}</tbody></table>${extra}</div></body></html>`);
const row = (o: {
  id?: string;
  title?: string;
  org?: string;
  dept?: string;
  value?: string;
  last?: string;
  more?: string;
}) =>
  `<tr><td class="tid">${o.id ?? ''}</td><td class="dept">${o.dept ?? ''}</td>
    <td class="desc"><a href="/nprocure/tender/${o.id}">${o.title ?? ''}</a><br><span class="org">${o.org ?? ''}</span></td>
    <td class="value">${o.value ?? '-'}</td><td class="lastdate">${o.last ?? ''}</td>
    <td><a class="doc" href="/nprocure/tender/${o.id}/document.pdf">Download</a>${o.more ?? ''}</td></tr>`;
const good = { id: '600001', title: 'Supply and implementation of an HRMS', org: 'GIL', last: '04/01/2027 20:00' };

describe('T-02 Gujarat nProcure list (saved pages)', () => {
  it('reads 150 rows a page, the portal total and the next page', () => {
    const r = guj.parsePage(file('nprocure/list-page1.html'), req);
    expect(guj.checkHealth(file('nprocure/list-page1.html'))).toEqual({ ok: true });
    expect(r.tenders).toHaveLength(150);
    expect(r.rejectedRows).toHaveLength(0);
    expect(r.portalTotal).toBeGreaterThan(150);
    expect(r.nextPage).toMatchObject({ page: 2 });
    expect(guj.parsePage(file('nprocure/list-page2.html'), { ...req, page: 2 }).nextPage).toBeNull();
  });

  it('keeps the listed value as paise, and "-" as unknown rather than zero', () => {
    const all = [
      ...guj.parsePage(file('nprocure/list-page1.html'), req).tenders,
      ...guj.parsePage(file('nprocure/list-page2.html'), { ...req, page: 2 }).tenders,
    ];
    const ifms = all.find((t) => t.tenderNumber === '521407')!;
    expect(ifms.listedValue).toEqual({ paise: 24_000_000_00, text: '2,40,00,000.00' });
    expect(ifms).toMatchObject({ buyer: 'Gujarat Urban Development Mission', state: 'Gujarat' });
    const unstated = all.filter((t) => t.listedValue === null);
    expect(unstated.length).toBeGreaterThan(0);
  });

  it('T-02 links, document and buyer are read from the row, with addresses made absolute', () => {
    const [t] = guj.parsePage(list(row({ ...good, dept: 'Science and Technology' })), req).tenders;
    expect(t).toMatchObject({
      sourceRef: '600001',
      buyer: 'GIL',
      department: 'Science and Technology',
      url: 'http://localhost:4100/nprocure/tender/600001',
      documentUrl: 'http://localhost:4100/nprocure/tender/600001/document.pdf',
      closingTimeStated: true,
      listedValue: null,
    });
  });

  it('T-02 a row with no department-level buyer falls back to the department', () => {
    const [t] = guj.parsePage(list(row({ ...good, org: '', dept: 'Home Department' })), req).tenders;
    expect(t!.buyer).toBe('Home Department');
  });
});

describe('T-02 rows nProcure must refuse', () => {
  it('PRD §4 a row without an ID, title, buyer or closing date is rejected with the reason, never guessed', () => {
    const r = guj.parsePage(
      list(
        row({ ...good, id: '' }) +
          row({ ...good, id: '600002', title: '' }) +
          row({ ...good, id: '600003', org: '', dept: '' }) +
          row({ ...good, id: '600004', last: 'soon' }),
      ),
      req,
    );
    expect(r.tenders).toEqual([]);
    expect(r.rejectedRows.map((x) => x.reason.split(':')[0])).toEqual([
      'missing tender id',
      'missing title',
      'missing buyer',
      'closing date',
    ]);
  });

  it('EC-02 the same tender twice on one page is listed once', () => {
    const r = guj.parsePage(list(row(good) + row(good)), req);
    expect(r.tenders).toHaveLength(1);
    expect(r.rejectedRows).toHaveLength(0);
  });

  it('T-02 a change notice link on the row is kept with the tender', () => {
    const more = '<a class="corrigendum" href="/nprocure/tender/600001/corrigendum-1.pdf">Corrigendum</a>';
    const [t] = guj.parsePage(list(row({ ...good, more })), req).tenders;
    expect(t!.changeNoticeUrls).toEqual(['http://localhost:4100/nprocure/tender/600001/corrigendum-1.pdf']);
  });
});

describe('T-02 nProcure health', () => {
  it('EC-07 a captcha page is reported, never solved', () => {
    const r = guj.checkHealth(raw('<form id="captchaForm"><input name="captchaText"></form>'));
    expect(r).toMatchObject({ ok: false, problem: 'captcha' });
  });

  it('EC-07 a login page is reported as a login, not as an empty list', () => {
    expect(guj.checkHealth(raw('<form><input type="password"></form>'))).toMatchObject({ ok: false, problem: 'login' });
  });

  it('T-02 a changed layout is a failure, not an empty list', () => {
    expect(guj.checkHealth(raw('<html><body><table></table></body></html>'))).toMatchObject({
      ok: false,
      problem: 'markers_missing',
    });
  });
});

describe('T-02 nProcure detail page', () => {
  const detail = (status: string, closing = '10/01/2027 18:00') =>
    raw(`<div data-marker="nprocure-tender-detail"><span class="tender-id">600001</span>
      <span class="tender-status">${status}</span><span class="closing-date">${closing}</span></div>`);

  it('T-02 maps the portal status, and reads the closing date', () => {
    expect(guj.parseDetail(detail('Active'))).toMatchObject({ sourceRef: '600001', portalStatus: 'open' });
    expect(guj.parseDetail(detail('Closed')).portalStatus).toBe('closed');
    expect(guj.parseDetail(detail('Cancelled')).portalStatus).toBe('cancelled');
    expect(guj.parseDetail(detail('Active')).closingAt).toBeInstanceOf(Date);
  });

  it('T-02 a status it does not know, a missing page or no date is unknown, not a guess', () => {
    expect(guj.parseDetail(detail('Under evaluation')).portalStatus).toBe('unknown');
    expect(guj.parseDetail(raw('', 404))).toEqual({ sourceRef: null, portalStatus: 'unknown', closingAt: null });
    expect(guj.parseDetail(detail('Active', '')).closingAt).toBeNull();
  });
});

describe('T-02 nProcure requests', () => {
  it('T-02 reads the whole active list and never uses the portal search', () => {
    expect(guj.planRequests('fast')).toEqual([{ checkType: 'fast', page: 1 }]);
    expect(guj.planRequests('keyword')).toEqual([]);
  });

  it('T-02 asks for the list page, the detail page and documents at the portal address', async () => {
    const asked: string[] = [];
    const fake = { get: async (url: string) => (asked.push(url), raw('')) } as unknown as PoliteClient;
    const s = new NprocureSource('nprocure', BASE, fake);
    await s.fetchPage({ checkType: 'fast', page: 3 });
    await s.fetchDetail({ sourceRef: '600 001', url: null });
    await s.fetchDocument('/nprocure/tender/600001/document.pdf');
    expect(asked).toEqual([
      'http://localhost:4100/nprocure/tenders?page=3',
      'http://localhost:4100/nprocure/tender/600%20001',
      'http://localhost:4100/nprocure/tender/600001/document.pdf',
    ]);
  });
});
