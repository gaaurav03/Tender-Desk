import { existsSync } from 'node:fs';
import { z } from 'zod';

/** Validated settings. Secrets come from the environment (a secret manager in production), never from code. */
// z.coerce.boolean() would read the string 'false' as true; parse flags explicitly.
const flag = (dflt: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? dflt : v === 'true' || v === '1'));

/** An optional text setting where an empty value (`KEY=` in a compose file) means not set. */
const optionalText = () => z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional());

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().default('postgres://tender:tender@localhost:5433/tender_finder'),
  API_PORT: z.coerce.number().default(4300),
  WEB_URL: z
    .string()
    .default('http://localhost:3000')
    .transform((u) => u.replace(/\/+$/, '')), // links add their own '/'
  SESSION_SECRET: z.string().min(16).default('dev-only-session-secret-change-me'), // see productionProblems
  STORAGE_DIR: z.string().default('./var/storage'),
  /**
   * Where documents and uploads live. 'db' keeps them in PostgreSQL, for hosts whose disk is wiped on
   * restart (a free Render instance). Raw portal pages stay on the local disk either way: they are only
   * debugging copies, and keeping them in the database would fill a free plan's storage in days.
   */
  FILE_STORE: z.enum(['local', 'db', 's3']).default('local'),
  /** FILE_STORE=s3: any S3-compatible service (T-05, D-015). Path style for MinIO and most non-AWS services. */
  S3_ENDPOINT: optionalText(),
  S3_REGION: z.string().default('ap-south-1'),
  S3_BUCKET: optionalText(),
  S3_ACCESS_KEY_ID: optionalText(),
  S3_SECRET_ACCESS_KEY: optionalText(),
  S3_PATH_STYLE: flag(false),
  /** Email: the dashboard outbox, or a mail server over SMTP (T-04, D-015). */
  EMAIL_MODE: z.enum(['outbox', 'smtp']).default('outbox'),
  SMTP_HOST: optionalText(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  /** TLS from the first byte (port 465). Otherwise STARTTLS is required. */
  SMTP_SECURE: flag(false),
  SMTP_USER: optionalText(),
  SMTP_PASS: optionalText(),
  SMTP_FROM: optionalText(),
  /** The alert mailbox source: alert emails the portals send us, read over IMAP, read-only (T-05). */
  MAILBOX_HOST: optionalText(),
  MAILBOX_PORT: z.coerce.number().int().min(1).max(65535).default(993),
  /** TLS from the first byte. Plain IMAP only to this machine or a private address, outside production. */
  MAILBOX_TLS: flag(true),
  MAILBOX_USER: optionalText(),
  MAILBOX_PASS: optionalText(),
  MAILBOX_FOLDER: z.string().default('INBOX'),
  /** Sender domains whose alerts count; anything else in the inbox is ignored. */
  MAILBOX_SENDERS: z.string().default('gem.gov.in,eprocure.gov.in,nic.in'),
  /** A licensed tender data feed (T-05): the provider's API address and key, under a signed licence. */
  FEED_URL: optionalText(),
  FEED_API_KEY: optionalText(),
  /** Virus scanning of uploads and downloaded documents through clamd (T-05, D-015). */
  VIRUS_SCAN: z.enum(['off', 'clamav']).default('off'),
  CLAMAV_HOST: optionalText(),
  CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  /** Largest file a person may upload (S-04). Uploads go to a temporary folder on disk, never memory. */
  UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(200).default(25),
  /** Connections per process. A hosted pooler (Supabase's free session pooler) allows only about 15 in all. */
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  PGBOSS_POOL_MAX: z.coerce.number().int().min(1).max(20).default(5),
  /**
   * TLS to the database (S-07). off; require = encrypted; verify = encrypted and the server's certificate checked
   * against DATABASE_CA_CERT (PEM text) or the system's list. When set, it replaces any sslmode in DATABASE_URL.
   */
  DATABASE_SSL: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['off', 'require', 'verify']).optional()),
  DATABASE_CA_CERT: optionalText(),
  /** A query running longer than this is cancelled by the server. */
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600_000).default(30_000),
  /** Small-host mode for the worker: run this many jobs at a time (0 = the normal per-queue concurrency). */
  WORKER_SLOTS: z.coerce.number().int().min(0).max(16).default(0),
  /**
   * Small-host mode: the longest an idle slot waits before it looks for work again. A new job waits at most this
   * long; once a job runs, the slot looks again after 1 second.
   */
  WORKER_IDLE_MAX_SECONDS: z.coerce.number().int().min(1).max(60).default(10),
  /** Comma-separated host names documents may be downloaded from. */
  APPROVED_DOCUMENT_HOSTS: z.string().default('localhost,127.0.0.1,bidplus.gem.gov.in'),
  GEM_BASE_URL: z.string().default('http://localhost:4100'),
  // Phase 2 portals. Like GEM_BASE_URL, these point at the local sample server until each portal's policy review.
  MAHATENDERS_BASE_URL: z.string().default('http://localhost:4100/nic/mahatenders'),
  NPROCURE_BASE_URL: z.string().default('http://localhost:4100/nprocure'),
  CONTACT_EMAIL: z.string().default('tenders-bot@example.com'),
  /** Set true only after a policy review allows automated reading of a private-network host (the fake GeM server). */
  ALLOW_PRIVATE_HOSTS: flag(true),
  /** OCR for scanned pages and images (Tesseract, English and Hindi, local). */
  OCR_ENABLED: flag(true),
  WHATSAPP_MODE: z.enum(['simulator', 'cloud']).default('simulator'),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().default('dev-whatsapp-app-secret'),
  WHATSAPP_VERIFY_TOKEN: z.string().default('dev-verify-token'),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-sonnet-5-5'),
  /** Speeds up schedules for local demos: the fast check every minute instead of every 5. */
  DEMO_FAST_SCHEDULES: flag(true),
  /** The person-picker sign-in, for local development and tests only. Production refuses it (S-03, D-013). */
  DEMO_SIGN_IN: z.enum(['true', 'false', '1', '0']).optional(),
  /** Google sign-in (OpenID Connect) for invited people. Off until both are set. */
  GOOGLE_CLIENT_ID: optionalText(),
  GOOGLE_CLIENT_SECRET: optionalText(),
  /** Only accept accounts on this Google Workspace domain, when set (the `hd` claim). */
  GOOGLE_ALLOWED_DOMAIN: optionalText(),
  /** Google's endpoints. Tests point them at a stand-in identity provider. */
  GOOGLE_ISSUER: z.string().url().default('https://accounts.google.com'),
  GOOGLE_AUTH_URL: z.string().url().default('https://accounts.google.com/o/oauth2/v2/auth'),
  GOOGLE_TOKEN_URL: z.string().url().default('https://oauth2.googleapis.com/token'),
  GOOGLE_JWKS_URL: z.string().url().default('https://www.googleapis.com/oauth2/v3/certs'),
  /** Read-only guest entry for a public demo: no personal data, no actions. Off unless set (D-013). */
  GUEST_ACCESS: flag(false),
});
export type Env = z.infer<typeof Env>;

const DEFAULT_SESSION_SECRET = 'dev-only-session-secret-change-me';

/** Whether the person-picker sign-in is allowed. Never in production; elsewhere on unless turned off. */
export function demoSignIn(e: Env = env()): boolean {
  if (e.NODE_ENV === 'production') return false;
  if (e.DEMO_SIGN_IN !== undefined) return e.DEMO_SIGN_IN === 'true' || e.DEMO_SIGN_IN === '1';
  return true;
}

/** An outside service switched on without the settings it needs. Checked everywhere, not only in production. */
export function adapterProblems(e: Env): string[] {
  const missing = (keys: (keyof Env)[]) => keys.filter((k) => !e[k]);
  const problems: string[] = [];
  const s3 = missing(['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']);
  if (e.FILE_STORE === 's3' && s3.length) problems.push(`FILE_STORE is s3 but ${s3.join(', ')} not set.`);
  const smtp = missing(['SMTP_HOST', 'SMTP_FROM']);
  if (e.EMAIL_MODE === 'smtp' && smtp.length) problems.push(`EMAIL_MODE is smtp but ${smtp.join(', ')} not set.`);
  if (e.EMAIL_MODE === 'smtp' && Boolean(e.SMTP_USER) !== Boolean(e.SMTP_PASS))
    problems.push('Set both SMTP_USER and SMTP_PASS, or neither.');
  if (e.VIRUS_SCAN === 'clamav' && !e.CLAMAV_HOST) problems.push('VIRUS_SCAN is clamav but CLAMAV_HOST is not set.');
  const mailbox = missing(['MAILBOX_USER', 'MAILBOX_PASS']);
  if (e.MAILBOX_HOST && mailbox.length) problems.push(`MAILBOX_HOST is set but ${mailbox.join(', ')} not set.`);
  if (Boolean(e.FEED_URL) !== Boolean(e.FEED_API_KEY)) problems.push('Set both FEED_URL and FEED_API_KEY, or neither.');
  return problems;
}

/** Settings a production server must not start with (S-03, S-10, C-10). Empty when all is well. */
export function productionProblems(e: Env): string[] {
  if (e.NODE_ENV !== 'production') return [];
  const problems: string[] = [];
  if (e.DEMO_SIGN_IN === 'true' || e.DEMO_SIGN_IN === '1') {
    problems.push('DEMO_SIGN_IN is on: anyone could sign in as anyone. Remove it; use Google sign-in or guest access.');
  }
  if (e.SESSION_SECRET === DEFAULT_SESSION_SECRET || e.SESSION_SECRET.length < 32) {
    problems.push('SESSION_SECRET is the development default or shorter than 32 characters.');
  }
  if (e.WHATSAPP_APP_SECRET === 'dev-whatsapp-app-secret' && e.WHATSAPP_MODE === 'cloud') {
    problems.push('WHATSAPP_APP_SECRET is the development default.');
  }
  if (Boolean(e.GOOGLE_CLIENT_ID) !== Boolean(e.GOOGLE_CLIENT_SECRET)) {
    problems.push('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither.');
  }
  if (!e.WEB_URL.startsWith('https://')) problems.push('WEB_URL must be https in production.');
  else if (isPrivateHost(e.WEB_URL)) {
    problems.push('WEB_URL must be the public address people open; links in messages are built from it.');
  }
  if (e.FILE_STORE === 's3' && e.S3_ENDPOINT && !e.S3_ENDPOINT.startsWith('https://'))
    problems.push('S3_ENDPOINT must be https in production.');
  if (e.FEED_URL && !e.FEED_URL.startsWith('https://')) problems.push('FEED_URL must be https in production.');
  if (e.MAILBOX_HOST && !e.MAILBOX_TLS) problems.push('MAILBOX_TLS must be on in production.');
  if (!isPrivateHost(e.DATABASE_URL) && !['require', 'verify'].includes(databaseTls(e))) {
    problems.push('The database is on another network but DATABASE_SSL is not require or verify.');
  }
  return problems;
}

/**
 * How the connection is encrypted: DATABASE_SSL when set, otherwise what the URL's sslmode asks for. A URL that
 * says prefer, allow or nothing counts as off: the connection may silently fall back to plain text.
 */
export function databaseTls(e: Pick<Env, 'DATABASE_SSL' | 'DATABASE_URL'>): 'off' | 'require' | 'verify' {
  if (e.DATABASE_SSL) return e.DATABASE_SSL;
  const mode = urlParam(e.DATABASE_URL, 'sslmode');
  if (mode === 'verify-ca' || mode === 'verify-full') return 'verify';
  // no-verify is node-postgres's name for require: encrypted, certificate not checked.
  return mode === 'require' || mode === 'no-verify' ? 'require' : 'off';
}

/**
 * This machine, a private address, or a bare service name (Docker Compose `db`, a Render private host). Used for
 * the database, a local mail catcher, and links shown to people (browserLink).
 */
export function isPrivateHost(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return false;
  }
  if (host === 'localhost' || host === '::1') return true;
  if (host.includes(':')) return false; // any other IPv6 address counts as remote
  if (!host.includes('.')) return true; // a bare service name only resolves inside a private network
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (!ip) return false;
  const [a, b] = [Number(ip[1]), Number(ip[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * U-03: a link as a person's browser should get it. A link to a private address (the sample portal running inside
 * the hosted demo) would open the visitor's own machine, so it is withheld unless the dashboard itself runs on a
 * private address, as in development, where the same address works. Anything but http(s) is withheld too.
 */
export function browserLink(url: string | null | undefined, webUrl: string): string | null {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return isPrivateHost(url) && !isPrivateHost(webUrl) ? null : url;
}

function urlParam(url: string, name: string): string | null {
  try {
    return new URL(url).searchParams.get(name);
  } catch {
    return null;
  }
}

let cached: Env | null = null;
/** Reads the settings again on the next env() call. For tests that change process.env. */
export function resetEnv() {
  cached = null;
}
/** Validates settings without caching them. For tests and the start script. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  return Env.parse(source);
}
export function env(): Env {
  if (!cached) {
    // Local development reads .env from the repo root (Node 22 built-in). Production uses a secret manager.
    if (existsSync('.env')) process.loadEnvFile('.env');
    const parsed = Env.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(
        `Invalid configuration: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
      );
    }
    const adapters = adapterProblems(parsed.data);
    if (adapters.length) throw new Error(`Invalid configuration: ${adapters.join(' ')}`);
    const problems = productionProblems(parsed.data);
    if (problems.length) throw new Error(`Refusing to start in production: ${problems.join(' ')}`);
    cached = parsed.data;
  }
  return cached;
}
