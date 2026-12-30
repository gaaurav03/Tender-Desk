import { createHash } from 'node:crypto';
import type { RawPage } from '../http';
import type { CheckType, HealthResult, PageRequest, ParseResult, TenderDetail, TenderSource } from '../types';
import { alertsToListings, readAlertEmail, type AlertEmail } from './alert-email';
import type { MailMessage } from './imap';

/**
 * The alert mailbox (T-05): tender alert emails that portals send to an account we registered with them. CPPP's
 * full lists sit behind a captcha, but its alert emails come to us, so this is how CPPP tenders arrive without
 * reading the portal. Off until MAILBOX_HOST, MAILBOX_USER and MAILBOX_PASS are set and it is turned on.
 */
export interface Mailbox {
  reader: { fetchSince(since: Date, max: number): Promise<MailMessage[]> };
  folder: string;
  /** Sender domains whose alerts count (gem.gov.in, eprocure.gov.in, nic.in). */
  senders: string[];
}

/** Each check reads the last few days again: listings already stored are recognised and left alone. */
const DAYS: Record<CheckType, number> = { fast: 2, keyword: 2, manual: 3, nightly: 3, catchup: 14 };
const MAX_MESSAGES = 200;

export class AlertMailboxSource implements TenderSource {
  readonly listing = 'stream' as const;

  constructor(
    readonly id: string,
    private mailbox: Mailbox | null,
    private now: () => Date = () => new Date(),
  ) {}

  planRequests(checkType: CheckType): PageRequest[] {
    return [{ checkType, page: 1 }];
  }

  /** Reads and decodes the recent emails. The page is their decoded form, so parsing needs no network. */
  async fetchPage(req: PageRequest): Promise<RawPage> {
    if (!this.mailbox)
      throw new Error('The alert mailbox is not set up: set MAILBOX_HOST, MAILBOX_USER and MAILBOX_PASS.');
    const since = new Date(this.now().getTime() - DAYS[req.checkType] * 86_400_000);
    const messages = await this.mailbox.reader.fetchSince(since, MAX_MESSAGES);
    const emails: AlertEmail[] = [];
    for (const m of messages) emails.push(await readAlertEmail(m.uid, m.raw));
    const body = Buffer.from(JSON.stringify(emails));
    return {
      url: `imap:${this.mailbox.folder}`,
      status: 200,
      fetchedAt: new Date(),
      contentType: 'application/json',
      body,
      hash: createHash('sha256').update(body).digest('hex'),
    };
  }

  parsePage(page: RawPage): ParseResult {
    return alertsToListings(JSON.parse(page.body.toString('utf8')) as AlertEmail[], this.mailbox?.senders ?? []);
  }

  /** An alert has no page of its own to recheck: the status stays as the other sources report it. */
  async fetchDetail(): Promise<RawPage> {
    return {
      url: 'imap:none',
      status: 404,
      fetchedAt: new Date(),
      contentType: 'text/plain',
      body: Buffer.alloc(0),
      hash: '',
    };
  }

  parseDetail(): TenderDetail {
    return { sourceRef: null, portalStatus: 'unknown', closingAt: null };
  }

  checkHealth(): HealthResult {
    return { ok: true };
  }

  fetchDocument(): Promise<RawPage> {
    throw new Error("Alert emails link to the portal; its documents are read by that portal's connector.");
  }
}
