import { simpleParser } from 'mailparser';
import { parseIndianDateTime } from '@tf/domain';
import type { ListedTender, ParseResult } from '../types';

/** One email from the alert mailbox, decoded: who sent it, when, its text, and whether the sender is forged. */
export interface AlertEmail {
  uid: number;
  from: string;
  subject: string;
  date: string | null;
  text: string;
  /** The receiving server checked the sender's domain and it failed (DMARC). */
  forged: boolean;
}

/** Decodes a raw message (quoted-printable, base64, multipart, HTML-only) into the parts the alert reader needs. */
export async function readAlertEmail(uid: number, raw: Buffer): Promise<AlertEmail> {
  const m = await simpleParser(raw, { skipImageLinks: true, skipTextLinks: true });
  const auth = m.headerLines.find((h) => h.key === 'authentication-results')?.line ?? '';
  return {
    uid,
    from: m.from?.value[0]?.address?.toLowerCase() ?? '',
    subject: m.subject ?? '',
    date: m.date ? m.date.toISOString() : null,
    text: m.text ?? '',
    forged: /\bdmarc=fail\b/i.test(auth),
  };
}

/**
 * The labels portals use in alert emails, by field. The sample alerts (samples/) follow the GeM and CPPP emails as
 * the PRD describes them; real ones are checked during the trial run and new labels added here.
 */
const LABELS: Record<'number' | 'title' | 'buyer' | 'closing' | 'link' | 'state', RegExp> = {
  number: /^(bid (number|no\.?)|tender (id|reference number|ref\.? no\.?|no\.?))$/i,
  title: /^(item\/category|title|tender title|work description|items?)$/i,
  buyer: /^(department|organisation( chain)?|organization|buyer|ministry\/department)$/i,
  closing: /^(bid end date\/time|bid submission closing date|closing date|end date)$/i,
  link: /^(link|url|details)$/i,
  state: /^(state|location)$/i,
};

type Fields = Partial<Record<keyof typeof LABELS, string>>;

/** Splits an alert's text into one block of "Label: value" lines per tender. */
export function alertBlocks(text: string): Fields[] {
  const blocks: Fields[] = [];
  let cur: Fields = {};
  const flush = () => {
    if (Object.keys(cur).length) blocks.push(cur);
    cur = {};
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^[-=_*]{3,}$/.test(line)) {
      flush();
      continue;
    }
    // Split at the first colon with indexOf, not one regular expression: email text comes from outside, and a
    // pattern with optional spaces on both sides of a lazy group takes quadratic time on a line of spaces.
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const label = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (!value || !/^[A-Za-z][A-Za-z /.()-]{1,40}$/.test(label)) continue;
    const field = (Object.keys(LABELS) as (keyof typeof LABELS)[]).find((f) => LABELS[f].test(label));
    if (!field) continue;
    if (field === 'number' && cur.number) flush(); // a second tender in the same block
    cur[field] = value;
  }
  flush();
  return blocks;
}

const domainOf = (address: string) => address.split('@')[1] ?? '';
const fromAllowed = (address: string, senders: string[]) => {
  const d = domainOf(address);
  return senders.some((s) => d === s || d.endsWith(`.${s}`));
};

/**
 * Listings from alert emails. Only emails from the allowed sender domains count, and never one whose domain check
 * failed: anyone can write to an inbox, so a forged alert must not become a tender. Alerts link to the portal; the
 * documents are not downloaded from here (that would be reading the portal, PRD §4), so `documentUrl` is empty.
 */
export function alertsToListings(emails: AlertEmail[], senders: string[]): ParseResult {
  const tenders: ListedTender[] = [];
  const rejectedRows: ParseResult['rejectedRows'] = [];
  for (const e of emails) {
    if (e.forged || !fromAllowed(e.from, senders)) continue;
    const blocks = alertBlocks(e.text).filter((b) => b.number || b.title);
    if (!blocks.length) rejectedRows.push({ reason: 'no tender found in the alert', raw: e.subject.slice(0, 200) });
    for (const b of blocks) {
      const missing = (['number', 'title', 'buyer', 'closing'] as const).filter((k) => !b[k]);
      if (missing.length) {
        rejectedRows.push({ reason: `missing ${missing.join(', ')}`, raw: JSON.stringify(b).slice(0, 500) });
        continue;
      }
      const closing = parseIndianDateTime(b.closing!);
      if (!closing.ok) {
        rejectedRows.push({ reason: `closing date not readable: ${b.closing}`, raw: JSON.stringify(b).slice(0, 500) });
        continue;
      }
      const number = b.number!.trim();
      tenders.push({
        sourceRef: number.toUpperCase(),
        tenderNumber: number,
        parentNumber: null,
        isReverseAuction: false,
        title: b.title!.trim(),
        fullTitle: null,
        buyer: b.buyer!.trim(),
        department: null,
        ministry: null,
        office: null,
        state: b.state?.trim() ?? null,
        bidType: null,
        quantity: null,
        startAt: e.date ? new Date(e.date) : null,
        closingAt: closing.at,
        closingTimeStated: closing.timeStated,
        url: b.link && /^https:\/\//.test(b.link) ? b.link.trim() : `https://${domainOf(e.from)}`,
        documentUrl: null,
        changeNoticeUrls: [],
      });
    }
  }
  return { tenders, rejectedRows, portalTotal: null, nextPage: null };
}
