import { isPrivateDatabaseHost, type Env } from '@tf/config';
import {
  AlertMailboxSource,
  GemSource,
  ImapReader,
  LicensedFeedSource,
  NicHomeSource,
  NprocureSource,
  type PoliteClient,
  type TenderSource,
} from '@tf/connectors';

/**
 * The source registry (C-09): the one place in the code that names a source. It says how to build each portal's
 * connector, what each can do, and the row the `sources` table starts with. Other code asks the registry ("the
 * sources with keyword search") instead of naming one. Adding a portal means adding its connector and an entry here.
 */

/** Tenders added by hand, from an email alert or a newspaper: not a portal, but a source like the others. */
export const MANUAL_SOURCE_ID = 'manual';

export interface SourceCapabilities {
  /** The portal can be searched by keyword, so the rules' search terms are sent to it in batches (PRD §5). */
  keywordSearch: boolean;
  /** It publishes all day, so a working hour with no new tender is worth an alarm (PRD §12). */
  quietAlarm: boolean;
  /** Its listing gives the time a tender was published, so the time to discovery can be measured (PRD §14). */
  listsStartTime: boolean;
}

/** The row a source starts with in the `sources` table. People change it later on the Sources page. */
export interface SourceRow {
  name: string;
  type: 'portal' | 'manual';
  /** Off until its permission review allows it, or for good when there is nothing to read automatically. */
  status: 'active' | 'disabled';
  checkIntervals?: Record<string, number | string>;
  requestLimits?: { minGapMs: number; jitterMs: number; oneAtATime: boolean };
  /** The Phase 0 review recorded with the row: whether it may be read, and why. */
  review: { decision: 'allowed' | 'pending'; notes: string } | null;
}

interface Portal {
  row: SourceRow;
  capabilities: SourceCapabilities;
  /** Where it is read from; null for a source that is off until it is set up. */
  baseUrl: (e: Env) => string | null;
  build: (id: string, e: Env, http: PoliteClient) => TenderSource;
}

const POLITE = { minGapMs: 2000, jitterMs: 1000, oneAtATime: true };
const NONE: SourceCapabilities = { keywordSearch: false, quietAlarm: false, listsStartTime: false };

const PORTALS: Record<string, Portal> = {
  gem: {
    row: {
      name: 'GeM bid listing',
      type: 'portal',
      status: 'active',
      checkIntervals: { fast: 5, keyword: 30, nightly: '01:00' },
      requestLimits: POLITE,
      review: {
        decision: 'allowed',
        notes:
          'Allowed for the fake GeM sample server only. Live GeM (bidplus.gem.gov.in) is pending the Phase 0 terms, website policy and robots.txt review.',
      },
    },
    capabilities: { keywordSearch: true, quietAlarm: true, listsStartTime: true },
    baseUrl: (e) => e.GEM_BASE_URL,
    build: (id, e, http) => new GemSource(id, e.GEM_BASE_URL, http),
  },
  mahatenders: {
    row: {
      name: 'Maharashtra tenders (NIC home page feed)',
      type: 'portal',
      status: 'active',
      checkIntervals: { fast: 5 },
      requestLimits: POLITE,
      review: {
        decision: 'allowed',
        notes:
          'Allowed for the sample server only. Public home page feed (latest 10 tenders and change notices); the full Active Tenders list asks for a captcha and is never requested. Live mahatenders.gov.in is pending its terms and robots.txt review.',
      },
    },
    capabilities: NONE,
    baseUrl: (e) => e.MAHATENDERS_BASE_URL,
    build: (id, e, http) => new NicHomeSource(id, e.MAHATENDERS_BASE_URL, 'Maharashtra', http),
  },
  nprocure: {
    row: {
      name: 'Gujarat nProcure',
      type: 'portal',
      status: 'active',
      checkIntervals: { fast: 15, nightly: '01:00' },
      requestLimits: POLITE,
      review: {
        decision: 'allowed',
        notes:
          'Allowed for the sample server only. Public active-tender list, no captcha. Live nprocure.com is pending its terms and robots.txt review.',
      },
    },
    capabilities: NONE,
    baseUrl: (e) => e.NPROCURE_BASE_URL,
    build: (id, e, http) => new NprocureSource(id, e.NPROCURE_BASE_URL, http),
  },
  'alert-mailbox': {
    row: {
      name: 'Alert mailbox (portal emails)',
      type: 'portal',
      status: 'disabled',
      checkIntervals: { fast: 15 },
      requestLimits: POLITE,
      review: {
        decision: 'allowed',
        notes:
          'Our own inbox: tender alert emails the portals send to an account we registered (CPPP, GeM). Reading it reads no portal. Off until MAILBOX_HOST, MAILBOX_USER and MAILBOX_PASS are set and it is turned on here.',
      },
    },
    capabilities: NONE,
    baseUrl: (e) => (e.MAILBOX_HOST ? `imap://${e.MAILBOX_HOST}/${e.MAILBOX_FOLDER}` : null),
    build: (id, e) => new AlertMailboxSource(id, mailbox(e)),
  },
  'licensed-feed': {
    row: {
      name: 'Licensed tender feed',
      type: 'portal',
      status: 'disabled',
      checkIntervals: { fast: 30, nightly: '01:00' },
      requestLimits: POLITE,
      review: {
        decision: 'pending',
        notes:
          "A provider's tender data, read with a key under a signed licence. Record the licence here, set FEED_URL and FEED_API_KEY, add the provider's host to APPROVED_DOCUMENT_HOSTS, then turn it on.",
      },
    },
    capabilities: NONE,
    baseUrl: (e) => e.FEED_URL ?? null,
    build: (id, e, http) =>
      new LicensedFeedSource(
        id,
        e.FEED_URL && e.FEED_API_KEY ? { url: e.FEED_URL, apiKey: e.FEED_API_KEY } : null,
        http,
      ),
  },
};

/** The alert mailbox's reader, or null until it is set up. Plain IMAP only to a private host outside production. */
function mailbox(e: Env) {
  if (!e.MAILBOX_HOST || !e.MAILBOX_USER || !e.MAILBOX_PASS) return null;
  const plainAllowed = e.NODE_ENV !== 'production' && isPrivateDatabaseHost(`imap://${e.MAILBOX_HOST}`);
  return {
    reader: new ImapReader({
      host: e.MAILBOX_HOST,
      port: e.MAILBOX_PORT,
      tls: e.MAILBOX_TLS || !plainAllowed,
      user: e.MAILBOX_USER,
      pass: e.MAILBOX_PASS,
      folder: e.MAILBOX_FOLDER,
    }),
    folder: e.MAILBOX_FOLDER,
    senders: e.MAILBOX_SENDERS.split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  };
}

/** Sources with a row but no connector: listed on the Sources page and never read automatically. */
const OTHER_SOURCES: Record<string, SourceRow> = {
  [MANUAL_SOURCE_ID]: { name: 'Added by hand', type: 'manual', status: 'disabled', review: null },
  cppp: {
    name: 'CPPP (central eProcure)',
    type: 'portal',
    status: 'disabled',
    review: {
      decision: 'pending',
      notes: 'Full lists sit behind a captcha and the old public list returns Not Found: daily manual sweep only.',
    },
  },
};

/**
 * The source the failure drills (`npm run drill`) and the demo story use: its stand-in portal answers their control
 * requests. Never a live portal.
 */
export const DRILL_SOURCE_ID = 'gem';

/** The connectors, keyed by source ID. */
export function buildSources(e: Env, http: PoliteClient): Record<string, TenderSource> {
  return Object.fromEntries(Object.entries(PORTALS).map(([id, p]) => [id, p.build(id, e, http)]));
}

/** The IDs of the portals that have a capability, for queries such as `source_id = any($1)`. */
export function sourcesWith(capability: keyof SourceCapabilities): string[] {
  return Object.entries(PORTALS)
    .filter(([, p]) => p.capabilities[capability])
    .map(([id]) => id);
}

/** Every source's starting row, with its base URL from the environment where it has one. */
export function sourceRows(e: Env): (SourceRow & { id: string; baseUrl: string | null })[] {
  return [
    ...Object.entries(PORTALS).map(([id, p]) => ({ id, ...p.row, baseUrl: p.baseUrl(e) })),
    ...Object.entries(OTHER_SOURCES).map(([id, row]) => ({ id, ...row, baseUrl: null })),
  ];
}
