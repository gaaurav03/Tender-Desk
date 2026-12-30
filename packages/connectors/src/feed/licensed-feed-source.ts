import { parseIndianDateTime } from '@tf/domain';
import type { PoliteClient, RawPage } from '../http';
import type {
  CheckType,
  HealthResult,
  ListedTender,
  PageRequest,
  ParseResult,
  TenderDetail,
  TenderRef,
  TenderSource,
} from '../types';

/**
 * A licensed tender data feed (T-05): a provider's JSON API, read with a key under a signed licence. The contract
 * below is the one this connector expects; a real provider's fields are mapped in `toListing` and nowhere else.
 *
 *   GET {FEED_URL}?changedSince=<ISO time>&page=<n>      Authorization: Bearer <FEED_API_KEY>
 *   → { items: FeedItem[], nextPage: number | null }
 *   GET {FEED_URL}/{id}                                  → FeedItem
 *
 * Off until FEED_URL and FEED_API_KEY are set and the licence is recorded as its permission review.
 */
export interface FeedItem {
  id: string;
  tenderNumber: string;
  title: string;
  buyer: string;
  department?: string | null;
  state?: string | null;
  publishedAt?: string | null;
  closingAt: string;
  portalUrl?: string | null;
  documentUrl?: string | null;
  estimatedValueInr?: number | null;
  status?: 'open' | 'upcoming' | 'closed' | 'cancelled' | null;
}

/** How far back each kind of check asks for changes. A stream is read again from a little before the last check. */
const LOOKBACK_HOURS: Record<CheckType, number> = { fast: 6, keyword: 6, manual: 24, nightly: 48, catchup: 14 * 24 };
/** A runaway "next page" never turns into an endless check. */
const MAX_PAGES = 50;

export class LicensedFeedSource implements TenderSource {
  readonly listing = 'stream' as const;

  constructor(
    readonly id: string,
    private settings: { url: string; apiKey: string } | null,
    private http: PoliteClient,
    private now: () => Date = () => new Date(),
  ) {}

  private feed(): { url: string; apiKey: string } {
    if (!this.settings) throw new Error('The licensed feed is not set up: set FEED_URL and FEED_API_KEY.');
    return this.settings;
  }

  private auth() {
    return { authorization: `Bearer ${this.feed().apiKey}` };
  }

  planRequests(checkType: CheckType): PageRequest[] {
    return [{ checkType, page: 1 }];
  }

  fetchPage(req: PageRequest): Promise<RawPage> {
    const u = new URL(this.feed().url);
    const since = new Date(this.now().getTime() - LOOKBACK_HOURS[req.checkType] * 3_600_000);
    u.searchParams.set('changedSince', since.toISOString());
    u.searchParams.set('page', String(req.page));
    return this.http.get(u.toString(), 'page', this.auth());
  }

  parsePage(page: RawPage, req: PageRequest): ParseResult {
    const data = readJson(page) as { items?: unknown; nextPage?: unknown };
    if (!Array.isArray(data.items)) throw new Error('The licensed feed answer has no items list');
    const tenders: ListedTender[] = [];
    const rejectedRows: ParseResult['rejectedRows'] = [];
    for (const item of data.items as Partial<FeedItem>[]) {
      // Closed and cancelled tenders are not new work; a followed tender learns of them from its own recheck.
      if (item?.status === 'closed' || item?.status === 'cancelled') continue;
      const r = this.toListing(item);
      if ('reason' in r) rejectedRows.push({ reason: r.reason, raw: JSON.stringify(item).slice(0, 500) });
      else tenders.push(r);
    }
    const next = typeof data.nextPage === 'number' && data.nextPage > req.page && req.page < MAX_PAGES;
    // No portal total: a "changed since" list grows and shrinks with the hour, so it says nothing about health.
    return {
      tenders,
      rejectedRows,
      portalTotal: null,
      nextPage: next ? { ...req, page: data.nextPage as number } : null,
    };
  }

  /** One feed item as a listing, or the reason it cannot be one. The only place that knows the provider's fields. */
  toListing(item: Partial<FeedItem>): ListedTender | { reason: string } {
    for (const k of ['id', 'tenderNumber', 'title', 'buyer', 'closingAt'] as const)
      if (typeof item[k] !== 'string' || !item[k]!.trim()) return { reason: `missing ${k}` };
    const closing = parseIndianDateTime(item.closingAt!);
    if (!closing.ok) return { reason: `closingAt not a date: ${item.closingAt}` };
    const published = item.publishedAt ? parseIndianDateTime(item.publishedAt) : null;
    const value =
      typeof item.estimatedValueInr === 'number' && item.estimatedValueInr > 0 ? item.estimatedValueInr : null;
    const feedHost = new URL(this.feed().url).host;
    return {
      sourceRef: item.id!,
      tenderNumber: item.tenderNumber!.trim(),
      parentNumber: null,
      isReverseAuction: false,
      title: item.title!.trim(),
      fullTitle: null,
      buyer: item.buyer!.trim(),
      department: item.department ?? null,
      ministry: null,
      office: null,
      state: item.state ?? null,
      bidType: null,
      quantity: null,
      startAt: published?.ok ? published.at : null,
      closingAt: closing.at,
      closingTimeStated: closing.timeStated,
      url: item.portalUrl || `${this.feed().url.replace(/\/+$/, '')}/${encodeURIComponent(item.id!)}`,
      // Documents are read from the provider only: a link to a portal would mean reading that portal (Phase 0).
      documentUrl: item.documentUrl && sameHost(item.documentUrl, feedHost) ? item.documentUrl : null,
      changeNoticeUrls: [],
      listedValue: value
        ? { paise: Math.round(value * 100), text: `Rs ${value.toLocaleString('en-IN')} (licensed feed)` }
        : null,
    };
  }

  fetchDetail(ref: TenderRef): Promise<RawPage> {
    const base = this.feed().url.replace(/\/+$/, '');
    return this.http.get(`${base}/${encodeURIComponent(ref.sourceRef)}`, 'page', this.auth());
  }

  parseDetail(page: RawPage): TenderDetail {
    if (page.status === 404) return { sourceRef: null, portalStatus: 'unknown', closingAt: null };
    const item = readJson(page) as Partial<FeedItem>;
    const closing = item.closingAt ? parseIndianDateTime(item.closingAt) : null;
    const status = item.status ?? 'unknown';
    return {
      sourceRef: typeof item.id === 'string' ? item.id : null,
      portalStatus: ['open', 'upcoming', 'closed', 'cancelled'].includes(status)
        ? (status as TenderDetail['portalStatus'])
        : 'unknown',
      closingAt: closing?.ok ? closing.at : null,
    };
  }

  checkHealth(page: RawPage): HealthResult {
    // A sign-in page or an error page in place of JSON: the layout (contract) changed or the key is wrong.
    if (!/json/i.test(page.contentType) && !/^\s*[[{]/.test(page.body.toString('utf8', 0, 64)))
      return { ok: false, problem: 'markers_missing', message: 'The licensed feed did not answer with JSON' };
    return { ok: true };
  }

  fetchDocument(url: string): Promise<RawPage> {
    return this.http.get(url, 'document', this.auth());
  }
}

function readJson(page: RawPage): unknown {
  try {
    return JSON.parse(page.body.toString('utf8'));
  } catch {
    throw new Error('The licensed feed did not answer with JSON');
  }
}

function sameHost(url: string, host: string): boolean {
  try {
    return new URL(url).host === host;
  } catch {
    return false;
  }
}
