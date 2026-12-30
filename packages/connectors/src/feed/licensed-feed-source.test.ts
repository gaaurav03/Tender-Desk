import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PoliteClient, type RawPage } from '../http';
import { LicensedFeedSource } from './licensed-feed-source';

// T-05: a licensed tender feed, on sample answers and against a local stand-in for the provider's API.

const sample = (name: string) => readFileSync(join(__dirname, 'samples', name));
const page = (body: Buffer, status = 200, contentType = 'application/json'): RawPage => ({
  url: 'https://feed.example.com/v1/tenders',
  status,
  fetchedAt: new Date(),
  contentType,
  body,
  hash: 'x',
});
const http = new PoliteClient({ userAgent: 'test', approvedHosts: ['feed.example.com'], allowPrivateHosts: false });
const source = new LicensedFeedSource('feed', { url: 'https://feed.example.com/v1/tenders', apiKey: 'k' }, http);

describe('T-05 the licensed feed on sample answers', () => {
  it('T-05 maps open items to listings and follows the next page', () => {
    const r = source.parsePage(page(sample('feed-page-1.json')), { checkType: 'fast', page: 1 });
    expect(r.tenders.map((t) => t.tenderNumber)).toEqual(['KA/DPAR/2027/118', 'TN/ELCOT/2027/77']);
    expect(r.nextPage).toEqual({ checkType: 'fast', page: 2 });
    expect(r.portalTotal).toBeNull();
    const first = r.tenders[0]!;
    expect(first).toMatchObject({
      sourceRef: 'LF-2027-000118',
      buyer: 'Department of Personnel and Administrative Reforms, Karnataka',
      state: 'Karnataka',
      closingTimeStated: true,
      url: 'https://kppp.karnataka.gov.in/tender/118',
      documentUrl: 'https://feed.example.com/v1/tenders/LF-2027-000118/document.pdf',
      listedValue: { paise: 450_000_000, text: 'Rs 45,00,000 (licensed feed)' },
    });
    expect(first.closingAt.toISOString()).toBe('2027-01-20T09:30:00.000Z');
    // A day-month-year time is read as IST, like every other source.
    expect(r.tenders[1]!.closingAt.toISOString()).toBe('2027-01-22T11:30:00.000Z');
  });

  it('PRD §4 a document link to a portal is not followed: documents come from the provider only', () => {
    const r = source.parsePage(page(sample('feed-page-1.json')), { checkType: 'fast', page: 1 });
    expect(r.tenders[1]!.documentUrl).toBeNull();
    expect(r.tenders[1]!.url).toBe('https://tntenders.gov.in/77');
  });

  it('T-05 a cancelled item is not new work; a row with no tender number is rejected with the reason', () => {
    const r = source.parsePage(page(sample('feed-page-1.json')), { checkType: 'fast', page: 1 });
    expect(r.tenders.some((t) => t.sourceRef === 'LF-2027-000120')).toBe(false);
    expect(r.rejectedRows).toEqual([expect.objectContaining({ reason: 'missing tenderNumber' })]);
  });

  it('T-05 the last page has no next page, and a runaway "next page" stops at 50', () => {
    expect(source.parsePage(page(sample('feed-page-2.json')), { checkType: 'fast', page: 2 }).nextPage).toBeNull();
    const loop = Buffer.from(JSON.stringify({ items: [], nextPage: 51 }));
    expect(source.parsePage(page(loop), { checkType: 'fast', page: 50 }).nextPage).toBeNull();
  });

  it('T-05 an answer that is not JSON is a health problem, not an empty check', () => {
    const html = page(Buffer.from('<html><body>Sign in</body></html>'), 200, 'text/html');
    expect(source.checkHealth(html)).toMatchObject({ ok: false, problem: 'markers_missing' });
    expect(() => source.parsePage(html, { checkType: 'fast', page: 1 })).toThrow('did not answer with JSON');
  });

  it('T-05 not set up: a clear message instead of a request', async () => {
    const off = new LicensedFeedSource('feed', null, http);
    expect(() => off.fetchPage({ checkType: 'fast', page: 1 })).toThrow('set FEED_URL and FEED_API_KEY');
  });

  it('T-05 the detail answer gives status and closing time', () => {
    const one = Buffer.from(
      JSON.stringify({ id: 'LF-1', status: 'cancelled', closingAt: '2027-01-05T15:00:00+05:30' }),
    );
    expect(source.parseDetail(page(one))).toEqual({
      sourceRef: 'LF-1',
      portalStatus: 'cancelled',
      closingAt: new Date('2027-01-05T09:30:00.000Z'),
    });
    expect(source.parseDetail(page(Buffer.from(''), 404)).portalStatus).toBe('unknown');
  });
});

describe('T-05 the licensed feed against a local stand-in', () => {
  let server: Server;
  let base = '';
  const seen: { url: string; auth: string | undefined }[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      seen.push({ url: req.url!, auth: req.headers.authorization });
      if (req.url!.startsWith('/elsewhere')) return void res.writeHead(200).end('{"items":[]}');
      if (req.url!.startsWith('/moved')) {
        // A redirect to another host must not carry the key.
        return void res.writeHead(302, { location: `http://localhost:${port()}/elsewhere` }).end();
      }
      if (req.headers.authorization !== 'Bearer secret-key') return void res.writeHead(401).end();
      res.writeHead(200, { 'content-type': 'application/json' }).end(sample('feed-page-2.json'));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${port()}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));
  const port = () => (server.address() as AddressInfo).port;
  const client = () =>
    new PoliteClient({
      userAgent: 'test',
      approvedHosts: ['127.0.0.1', 'localhost'],
      allowPrivateHosts: true,
      policy: { minGapMs: 0, jitterMs: 0, retryDelaysMs: [] },
    });
  const now = () => new Date('2026-12-30T06:00:00Z');

  it('T-05 asks for changes since the check window with the key, and reads the answer', async () => {
    const feed = new LicensedFeedSource('feed', { url: `${base}/v1/tenders`, apiKey: 'secret-key' }, client(), now);
    const p = await feed.fetchPage({ checkType: 'fast', page: 1 });
    expect(seen.at(-1)).toEqual({
      url: '/v1/tenders?changedSince=2026-12-30T00%3A00%3A00.000Z&page=1',
      auth: 'Bearer secret-key',
    });
    expect(feed.parsePage(p, { checkType: 'fast', page: 1 }).tenders[0]!.tenderNumber).toBe('GEM/2026/B/7790011');
  });

  it('T-05 a wrong key is refused access, which marks the source failing', async () => {
    const feed = new LicensedFeedSource('feed', { url: `${base}/v1/tenders`, apiKey: 'wrong' }, client(), now);
    await expect(feed.fetchPage({ checkType: 'fast', page: 1 })).rejects.toThrow('refused access (401)');
  });

  it('S-08 the key is not sent on to another host after a redirect', async () => {
    const feed = new LicensedFeedSource('feed', { url: `${base}/moved`, apiKey: 'secret-key' }, client(), now);
    await feed.fetchPage({ checkType: 'fast', page: 1 });
    expect(seen.at(-1)).toEqual({ url: '/elsewhere', auth: undefined });
  });
});
