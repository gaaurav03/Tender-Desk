/** U-03: links the dashboard shows never point at the server's own private addresses on a public site. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, db } from '@tf/db';
import { GUEST_ID } from './http';
import { tenderDetail } from './queries';
import { setEnv } from './test-helpers';

const id = randomUUID();
const viewer = { id: GUEST_ID, name: 'Guest', role: 'guest' as const };
const before = process.env.WEB_URL;

beforeAll(async () => {
  await db().query(
    `insert into sources (id, name, type, status, policy_review) values ('itest-links', 'Links stub', 'portal',
      'active', '{"decision":"allowed"}') on conflict (id) do nothing`,
  );
  await db().query(
    `insert into tenders (id, tender_number, tender_number_norm, title, buyer, buyer_norm, closing_at,
        closing_time_stated, portal_status, portal_url)
      values ($1, $2, $2, 'Development of a land records portal', 'Links Test Office', 'links test office',
        now() + interval '20 days', true, 'open', 'http://localhost:4100/showbidDocument/1')`,
    [id, `ITEST/LINKS/${id.slice(0, 8)}`],
  );
  await db().query(
    `insert into tender_sightings (tender_id, source_id, source_ref, url) values
      ($1, 'itest-links', $2, 'http://localhost:4100/showbidDocument/1'),
      ($1, 'itest-links', $3, 'https://bidplus.gem.gov.in/showbidDocument/1')`,
    [id, `a-${id}`, `b-${id}`],
  );
  await db().query(
    `insert into documents (tender_id, kind, file_name, url) values
      ($1, 'bid', 'bid.pdf', 'http://localhost:4100/showbidDocument/1')`,
    [id],
  );
});
afterAll(async () => {
  setEnv({ WEB_URL: before });
  await closeDb();
});

describe('U-03 portal links', () => {
  it('U-03 on a public site a link into the server is withheld and said so; a real portal link stays', async () => {
    setEnv({ WEB_URL: 'https://desk.example.com' });
    const d = (await tenderDetail(id, viewer))!;
    expect(d.tender.portal_url).toBeNull();
    expect(d.tender.portal_url_withheld).toBe(true);
    // Both sightings were inserted together, so their order is not fixed.
    expect(d.sightings.map((s) => [s.url, s.url_withheld])).toEqual(
      expect.arrayContaining([
        [null, true],
        ['https://bidplus.gem.gov.in/showbidDocument/1', false],
      ]),
    );
    expect(d.sightings).toHaveLength(2);
  });

  it("U-03 on a public site a document's download address inside the server is not sent to the browser", async () => {
    setEnv({ WEB_URL: 'https://desk.example.com' });
    const d = (await tenderDetail(id, viewer))!;
    expect(d.documents.map((x) => [x.url, x.url_withheld])).toEqual([[null, true]]);
    expect(JSON.stringify(d)).not.toContain('localhost');
  });

  it('U-03 in development, where the sample portal opens in the same browser, the link is kept', async () => {
    setEnv({ WEB_URL: 'http://localhost:3000' });
    const d = (await tenderDetail(id, viewer))!;
    expect(d.tender.portal_url).toBe('http://localhost:4100/showbidDocument/1');
    expect(d.tender.portal_url_withheld).toBe(false);
    expect(d.documents.map((x) => x.url)).toEqual(['http://localhost:4100/showbidDocument/1']);
  });
});
