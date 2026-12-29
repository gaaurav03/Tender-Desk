/**
 * Sample state portals for the Phase 2 connectors (PRD §4, §14):
 *  - Maharashtra on NIC software: the public home page shows the latest 10 tenders and 10 change notices;
 *    the full Active Tenders list asks for a captcha (as observed on 24 Dec 2026).
 *  - Gujarat nProcure: a public active-tender list, up to 150 rows a page, many rows with an estimated value.
 * Buyers are real public bodies; tender ids, values and texts are illustrative. Most rows are works and
 * goods, as on the real portals, with a few software tenders among them.
 */
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { Writer } from './pdf';
import { StateTender, Portal, STATE_TENDERS, D } from './state-portal-data';

export { STATE_TENDERS } from './state-portal-data';
export type { Portal, StateTender } from './state-portal-data';

// ---------- live view and pages ----------

const HOUR = 3_600_000;

const IST = 330 * 60_000;

export interface StateState {
  published: Record<string, string>;
}

export interface LiveTender extends StateTender {
  publishedAt: Date;
  closesAt: Date;
  originalCloseAt: Date;
}

export function liveTenders(st: StateState, dayStart: Date, portal: Portal): LiveTender[] {
  const out: LiveTender[] = [];
  for (const t of STATE_TENDERS) {
    if (t.portal !== portal) continue;
    const published = t.queued ? st.published[`${portal}:${t.id}`] : null;
    if (t.queued && !published) continue;
    const publishedAt = published ? new Date(published) : new Date(dayStart.getTime() + t.publishH * HOUR);
    const base = published ? new Date(published) : dayStart;
    const originalCloseAt = new Date(base.getTime() + t.closeH * HOUR);
    const closesAt = new Date(originalCloseAt.getTime() + (t.corrigendumShiftH ?? 0) * HOUR);
    out.push({ ...t, publishedAt, closesAt, originalCloseAt });
  }
  return out
    .filter((t) => t.closesAt.getTime() > Date.now())
    .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
}

/** Publishes the next queued tenders of one portal; returns what was published. */
export function publishQueued(st: StateState, portal: Portal, count: number): StateTender[] {
  const next = STATE_TENDERS.filter((t) => t.portal === portal && t.queued && !st.published[`${portal}:${t.id}`]).slice(
    0,
    count,
  );
  const now = Date.now();
  // A few seconds apart, so the newest-first order is stable.
  next.forEach((t, i) => (st.published[`${portal}:${t.id}`] = new Date(now + i * 1000).toISOString()));
  return next;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const p2 = (n: number) => String(n).padStart(2, '0');

function istParts(at: Date) {
  const t = new Date(at.getTime() + IST);
  return { d: t.getUTCDate(), mo: t.getUTCMonth(), y: t.getUTCFullYear(), h: t.getUTCHours(), mi: t.getUTCMinutes() };
}

/** NIC writes "05-Jan-2027 03:00 PM". */
export function nicDate(at: Date) {
  const x = istParts(at);
  const h12 = x.h % 12 === 0 ? 12 : x.h % 12;
  return `${p2(x.d)}-${MON[x.mo]}-${x.y} ${p2(h12)}:${p2(x.mi)} ${x.h < 12 ? 'AM' : 'PM'}`;
}

/** nProcure writes "05/01/2027 18:00". */
function gujDate(at: Date) {
  const x = istParts(at);
  return `${p2(x.d)}/${p2(x.mo + 1)}/${x.y} ${p2(x.h)}:${p2(x.mi)}`;
}

const inr = (n: number) => {
  const s = String(n);
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  return (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last3;
};

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3).trimEnd()}...` : s);

const MAHA = '/nic/mahatenders';

const GUJ = '/nprocure';

export function nicHomeHtml(tenders: LiveTender[]): string {
  const latest = tenders.slice(0, 10);
  const changes = tenders.filter((t) => t.corrigendumShiftH).slice(0, 10);
  const row = (t: LiveTender, i: number, kind: 'tender' | 'corrigendum') => `
      <tr class="${i % 2 ? 'odd' : 'even'}">
        <td><a class="tender-link" href="${MAHA}/${kind === 'tender' ? 'tender' : 'corrigendum'}/${t.id}${kind === 'corrigendum' ? '/1' : ''}" data-full-title="${esc(t.title)}">${kind === 'corrigendum' ? 'Corrigendum 1: ' : ''}${esc(cut(t.title, 60))}</a>
          <span class="org-chain">${esc(t.buyer)}||${esc(t.department)}||${esc(t.office)}</span></td>
        <td class="tender-id">${t.id}</td>
        <td class="ref-no">${esc(t.ref)}</td>
        <td class="closing-date">${nicDate(t.closesAt)}</td>
        <td class="opening-date">${nicDate(new Date(t.closesAt.getTime() + 2 * HOUR))}</td>
      </tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>eTenders | Government of Maharashtra (sample server)</title></head>
<body><div id="content" data-marker="nic-home">
  <h2>Latest Tenders</h2>
  <table id="activeTenders" class="list_table"><tr><th>Tender Title</th><th>Tender ID</th><th>Reference No</th><th>Closing Date</th><th>Bid Opening Date</th></tr>${latest.map((t, i) => row(t, i, 'tender')).join('')}
  </table>
  <p><a href="${MAHA}/active">More...</a> (full Active Tenders list)</p>
  <h2>Latest Corrigendum</h2>
  <table id="latestCorrigendum" class="list_table"><tr><th>Corrigendum Title</th><th>Tender ID</th><th>Reference No</th><th>Closing Date</th><th>Bid Opening Date</th></tr>${changes.map((t, i) => row(t, i, 'corrigendum')).join('')}
  </table>
  <p id="tendersClosingToday">Tenders closing today: ${tenders.filter((t) => t.closesAt.getTime() - Date.now() < D * HOUR).length}</p>
</div></body></html>`;
}

/** The full list sits behind a captcha (PRD §4). The connector never solves it: people use the daily sweep. */
export function nicCaptchaHtml(): string {
  return `<!doctype html><html><head><title>Active Tenders | eTenders</title></head><body><form id="captchaForm" action="${MAHA}/active" method="post"><p>Enter the characters shown in the captcha image.</p><img src="${MAHA}/captcha.png" alt="captcha"><input name="captchaText"><button>Search</button></form></body></html>`;
}

export function nprocureListHtml(tenders: LiveTender[], page: number, pageSize = 150): string {
  const rows = tenders.slice((page - 1) * pageSize, page * pageSize);
  const more = page * pageSize < tenders.length;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>nProcure | Active Tenders (sample server)</title></head>
<body><div class="content" data-marker="nprocure-list">
  <p id="totalTenders" data-total="${tenders.length}">Total Active Tenders : ${tenders.length}</p>
  <table id="tenderList"><thead><tr><th>Sr. No.</th><th>Tender Id</th><th>Department</th><th>Tender Name</th><th>Estimated Contract Value (Rs.)</th><th>Last Date of Submission</th><th>Document</th></tr></thead><tbody>${rows
    .map(
      (t, i) => `
    <tr><td>${(page - 1) * pageSize + i + 1}</td><td class="tid">${t.id}</td><td class="dept">${esc(t.department)}</td>
      <td class="desc"><a href="${GUJ}/tender/${t.id}">${esc(t.title)}</a><br><span class="org">${esc(t.buyer)}</span>, <span class="office">${esc(t.office)}</span></td>
      <td class="value">${t.valueRupees !== null ? `${inr(t.valueRupees)}.00` : '-'}</td><td class="lastdate">${gujDate(t.closesAt)}</td>
      <td><a class="doc" href="${GUJ}/tender/${t.id}/document.pdf">Download</a>${t.corrigendumShiftH ? ` <a class="corrigendum" href="${GUJ}/tender/${t.id}/corrigendum/1">Corrigendum</a>` : ''}</td></tr>`,
    )
    .join('')}
  </tbody></table>
  <div class="pager">${more ? `<a class="next" href="${GUJ}/tenders?page=${page + 1}">Next</a>` : ''}</div>
</div></body></html>`;
}

export function detailHtml(t: LiveTender | undefined, portal: Portal, cancelled: boolean): string {
  const marker = portal === 'mahatenders' ? 'nic-tender-detail' : 'nprocure-tender-detail';
  if (!t)
    return `<!doctype html><html><body><div data-marker="${marker}"><p class="tender-status">Not Found</p></div></body></html>`;
  const status = cancelled ? 'Cancelled' : t.closesAt.getTime() < Date.now() ? 'Closed' : 'Active';
  return `<!doctype html><html><body><div data-marker="${marker}"><span class="tender-id">${t.id}</span><span class="tender-status">${status}</span><span class="closing-date">${nicDate(t.closesAt)}</span></div></body></html>`;
}

/** A NIC-style "Tender Details" document. English labels, one label and value per line. */
export async function tenderPdf(t: LiveTender, dayStart: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Tender Document ${t.id}`);
  doc.setProducer('fake state portal sample server');
  doc.setCreationDate(dayStart);
  doc.setModificationDate(dayStart);
  const w = new Writer(
    doc,
    await doc.embedFont(StandardFonts.Helvetica),
    await doc.embedFont(StandardFonts.HelveticaBold),
    `Tender ID: ${t.id}   |   ${t.portal === 'mahatenders' ? 'eTenders, Government of Maharashtra' : 'nProcure, Government of Gujarat'} (sample)`,
  );
  w.heading('Tender Details');
  w.field('Organisation Chain', `${t.buyer}||${t.department}||${t.office}`);
  w.field('Tender Reference Number', t.ref);
  w.field('Tender ID', t.id);
  w.field('Tender Type', 'Open Tender');
  w.field('Published Date', nicDate(t.publishedAt));
  // A change notice moves the date on the portal; the original document keeps the original date (EC-23).
  w.field('Bid Submission End Date', nicDate(t.originalCloseAt));
  w.field('Bid Opening Date', nicDate(new Date(t.originalCloseAt.getTime() + 2 * HOUR)));
  w.field('Tender Value in Rs.', t.valueRupees !== null ? inr(t.valueRupees) : 'NA');
  w.field('EMD Amount in Rs.', t.emdRupees !== null ? inr(t.emdRupees) : 'NA');
  const s = t.software;
  if (s) {
    w.field('Period Of Work', `${s.contractMonths} Months`);
    if (s.prebidH !== undefined) {
      w.field(
        'Pre Bid Meeting Date',
        nicDate(new Date(t.publishedAt.getTime() - t.publishH * HOUR + s.prebidH * HOUR)),
      );
      w.field('Pre Bid Meeting Place', `${t.buyer}, ${t.office} (also online)`);
    }
    w.heading('Eligibility Criteria');
    w.field(
      'Minimum Average Annual Turnover of the bidder (For 3 Years)',
      s.turnoverLakh !== undefined ? `${s.turnoverLakh} Lakh (s)` : 'Not Applicable',
    );
    w.field(
      'Years of Past Experience Required for same/similar service',
      s.experienceYears !== undefined ? `${s.experienceYears} Year (s)` : 'Not Applicable',
    );
    w.field('Documents to be Uploaded', s.documents.join(', '));
    w.newPage();
    w.heading('Scope of Work');
    for (const p of s.scope) w.para(p);
  } else {
    w.heading('Scope of Work');
    w.para(`${t.title}, as per the specifications, drawings and bill of quantities in this tender.`);
  }
  return doc.save({ useObjectStreams: false });
}

export async function corrigendumPdf(t: LiveTender, dayStart: Date): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setCreationDate(dayStart);
  doc.setModificationDate(dayStart);
  const w = new Writer(
    doc,
    await doc.embedFont(StandardFonts.Helvetica),
    await doc.embedFont(StandardFonts.HelveticaBold),
    `Corrigendum 1 to Tender ID ${t.id}`,
  );
  w.heading('Corrigendum No. 1');
  w.field('Tender ID', t.id);
  w.para('The bid submission end date is extended as below. All other terms and conditions remain unchanged.');
  w.field('Bid Submission End Date', `${nicDate(t.closesAt)} (earlier ${nicDate(t.originalCloseAt)})`);
  w.field('Bid Opening Date', nicDate(new Date(t.closesAt.getTime() + 2 * HOUR)));
  return doc.save({ useObjectStreams: false });
}

export const STATE_PATHS = { MAHA, GUJ };
