import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import PgBoss from 'pg-boss';
import { env, isPrivateDatabaseHost, STARTER_GLOSSARY_HI, STARTER_RULES, type Env } from '@tf/config';
import { connectionOptions, db, one, q, QUEUE_SCHEMA, type Queryable } from '@tf/db';
import type { CompanyProfileData, RulesConfig } from '@tf/domain';
import {
  ClamdScanner,
  ClaudeReader,
  DeterministicReader,
  NoScanner,
  type AiReader,
  type VirusScanner,
} from '@tf/documents';
import { PoliteClient, type TenderSource } from '@tf/connectors';
import {
  CloudApiWhatsApp,
  OutboxEmail,
  SimulatorWhatsApp,
  SmtpEmail,
  type EmailProvider,
  type WhatsAppProvider,
} from '@tf/messaging';
import { getSettings } from './settings';
import { buildSources } from './sources';
import { S3FileStore } from './s3-store';

// ---------- queue ----------

/** Job names. Each job is safe to run twice and carries only record IDs (PRD §12). */
export const JOBS = {
  sourceCheck: 'source.check',
  classify: 'tender.classify',
  download: 'document.download',
  read: 'document.read',
  assess: 'tender.assess',
  alertDeadline: 'alert.deadline',
  messageSend: 'message.send',
  messageCheck: 'message.check',
  inbound: 'inbound.handle',
} as const;
export type JobName = (typeof JOBS)[keyof typeof JOBS];

let bossPromise: Promise<PgBoss> | null = null;

const JOB_EXPIRY_SECONDS: Record<string, number> = {
  'source.check': 15 * 60, // nightly and catch-up runs read many pages at the polite request rate
  'document.download': 5 * 60,
  'document.read': 5 * 60,
};

/** pg-boss on the same PostgreSQL. Workers run maintenance and schedules; the API only sends. */
export function boss(role: 'worker' | 'api' | 'script' = 'api'): Promise<PgBoss> {
  if (!bossPromise) {
    bossPromise = (async () => {
      const b = new PgBoss({
        ...connectionOptions(env()),
        schema: QUEUE_SCHEMA,
        application_name: `tender-finder-${role}`,
        supervise: role === 'worker',
        schedule: role === 'worker',
        max: env().PGBOSS_POOL_MAX,
        // Small-host mode: pg-boss's housekeeping runs a 4 KB statement per queue each minute, the largest
        // traffic left once the worker stopped fetching from empty queues. Every 5 minutes is enough there:
        // a crashed job is retried at most 5 minutes later, and a restart retries it at once (D-027).
        ...(env().WORKER_SLOTS > 0 && {
          superviseIntervalSeconds: 300,
          monitorIntervalSeconds: 300,
          cronWorkerIntervalSeconds: 15,
          // Keep connections open between those runs: each new one is a TLS handshake to the database.
          idleTimeoutMillis: 120_000,
        }),
      });
      b.on('error', (e) => console.error('[pg-boss]', e.message));
      await b.start();
      for (const name of Object.values(JOBS)) {
        // Expiry is how long a job may run before pg-boss treats its worker as gone and retries it. It
        // bounds the delay a crash adds, so it follows each job's real length (documents: the PRD's
        // 5-minute limit) instead of one long default that would hold an alert back for 15 minutes.
        const opts = {
          retryLimit: 5,
          retryDelay: 15,
          retryBackoff: true,
          expireInSeconds: JOB_EXPIRY_SECONDS[name] ?? 120,
        };
        // Each call gets its own copy: createQueue adds a default policy to the object, which updateQueue refuses.
        await b.createQueue(name, { ...opts }).catch(() => undefined); // no-op when it exists
        await b.updateQueue(name, { ...opts }); // so an existing queue also gets the current settings
      }
      return b;
    })();
  }
  return bossPromise;
}

/**
 * On worker start: a job still marked active was cut off by a worker that stopped mid-run (crash,
 * deploy, restart). The PRD runs exactly one worker process, so none of them can still be running.
 * Fail them now so pg-boss retries at once from the last saved step, instead of after their expiry.
 * Every job is safe to run twice, so a retry can never send a second alert.
 */
export async function recoverInterruptedJobs(): Promise<number> {
  const b = await boss('worker');
  const rows = await q<{ id: string; name: string }>(
    db(),
    `select id, name from ${QUEUE_SCHEMA}.job where state = 'active' and name = any($1::text[])`,
    [Object.values(JOBS)],
  );
  const byName = new Map<string, string[]>();
  for (const r of rows) byName.set(r.name, [...(byName.get(r.name) ?? []), r.id]);
  for (const [name, ids] of byName)
    for (const id of ids)
      await b.fail(name, id, {
        message: 'Worker restarted while this job was running; retried from the last saved step',
      });
  return rows.length;
}

/**
 * The queues that have a job ready now, in one short query. Small-host mode asks this before it fetches,
 * instead of one fetch per queue every second: on a host that bills outbound traffic (free Render, with the
 * database at another provider) those fetches were nearly all of it. Uses pg-boss's own index (D-027).
 */
export async function readyQueues(c: Queryable = db()): Promise<Set<string>> {
  const rows = await q<{ name: string }>(
    c,
    `select distinct name from ${QUEUE_SCHEMA}.job where state < 'active' and start_after < now()`,
  );
  return new Set(rows.map((r) => r.name));
}

/** How long an idle worker slot waits after `emptyRounds` rounds in a row found nothing: 1, 2, 4 ... up to the cap. */
export function idleWaitMs(emptyRounds: number, maxSeconds: number): number {
  return Math.min(1000 * 2 ** Math.max(0, emptyRounds - 1), maxSeconds * 1000);
}

export async function stopBoss() {
  if (bossPromise) {
    const b = await bossPromise;
    await b.stop({ graceful: true, wait: true, timeout: 10_000 });
    bossPromise = null;
  }
}

/**
 * Queue a job inside the caller's transaction when one is given, so saving a record and queueing
 * its next step succeed or fail together. `singletonKey` collapses duplicates of pending work.
 */
export async function enqueue(c: Queryable | null, name: JobName, data: object, opts: PgBoss.SendOptions = {}) {
  const b = await boss();
  const withDb = c ? { db: { executeSql: (text: string, values: unknown[]) => c.query(text, values) } } : {};
  return b.send(name, data, { ...opts, ...withDb } as PgBoss.SendOptions);
}

// ---------- settings ----------

/**
 * AI spend for the current IST calendar day, in paise. One definition for the cap, the warning and the screen.
 * A call still running, or one whose process died, counts at its reserved worst case (C-02).
 */
export async function aiSpentTodayPaise(c: Queryable = db()): Promise<number> {
  const r = await one<{ paise: string | number }>(
    c,
    `select coalesce(sum(case when state = 'done' then cost_paise
      else greatest(cost_paise, reserved_paise) end), 0)::bigint
       as paise
     from ai_calls where created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone
       'Asia/Kolkata'`,
  );
  return Number(r?.paise ?? 0);
}

// ---------- versioned rules and profile ----------

export async function currentRules(c: Queryable = db()): Promise<RulesConfig> {
  const r = await one<{ version: number; data: RulesConfig }>(
    c,
    'select version, data from rules_versions order by version desc limit 1',
  );
  return r ? { ...r.data, version: r.version } : STARTER_RULES;
}

export async function currentProfile(c: Queryable = db()): Promise<{ version: number; data: CompanyProfileData }> {
  const r = await one<{ version: number; data: CompanyProfileData }>(
    c,
    'select version, data from company_profiles order by version desc limit 1',
  );
  if (!r) throw new Error('No company profile. Run the seed.');
  return r;
}

// ---------- files ----------

/** S3-compatible storage in production; a private local folder in development. Same interface. */
export interface FileStore {
  put(key: string, body: Uint8Array | string): Promise<void>;
  get(key: string): Promise<Buffer>;
}
export class LocalFileStore implements FileStore {
  constructor(private root: string) {}
  /**
   * Keys are made by the server (content hashes and record IDs), never taken from a request. The check still
   * refuses any key that would leave the folder, including a sibling folder sharing its name (storage-old/).
   */
  private path(key: string) {
    const root = resolve(this.root);
    const p = resolve(root, key);
    if (!p.startsWith(root + sep) || !/^[\w./%-]+$/.test(key)) throw new Error('Invalid storage key');
    return p;
  }
  async put(key: string, body: Uint8Array | string) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }
  async get(key: string) {
    return readFile(this.path(key));
  }
}

/**
 * For hosts whose disk is wiped on restart: documents and uploads go to PostgreSQL (file_blobs), so the
 * tender page can still open them after a restart. Raw portal pages stay on local disk: they are debugging
 * copies only, never shown in the dashboard, and in the database they would fill a free plan in days.
 */
export class DbFileStore implements FileStore {
  constructor(private local: FileStore) {}
  private static onDisk(key: string) {
    return key.startsWith('raw/');
  }
  async put(key: string, body: Uint8Array | string) {
    if (DbFileStore.onDisk(key)) return this.local.put(key, body);
    const buf = typeof body === 'string' ? Buffer.from(body) : Buffer.from(body);
    // Keys are content-addressed (a hash), so a second put of the same key is the same bytes.
    await db().query('insert into file_blobs (key, body, bytes) values ($1, $2, $3) on conflict (key) do nothing', [
      key,
      buf,
      buf.length,
    ]);
  }
  async get(key: string) {
    if (DbFileStore.onDisk(key)) return this.local.get(key);
    const r = await one<{ body: Buffer }>(db(), 'select body from file_blobs where key = $1', [key]);
    if (!r) throw new Error(`File not found: ${key}`);
    return r.body;
  }
}

function fileStore(e: Env): FileStore {
  const local = new LocalFileStore(join(process.cwd(), e.STORAGE_DIR));
  if (e.FILE_STORE === 'db') return new DbFileStore(local);
  if (e.FILE_STORE === 's3')
    return new S3FileStore({
      endpoint: e.S3_ENDPOINT!,
      region: e.S3_REGION,
      bucket: e.S3_BUCKET!,
      accessKeyId: e.S3_ACCESS_KEY_ID!,
      secretAccessKey: e.S3_SECRET_ACCESS_KEY!,
      pathStyle: e.S3_PATH_STYLE,
    });
  return local;
}

// ---------- service registry ----------

export interface Services {
  files: FileStore;
  sources: Record<string, TenderSource>;
  ai: AiReader;
  fallbackAi: AiReader;
  whatsapp: WhatsAppProvider;
  email: EmailProvider;
  scanner: VirusScanner;
  webUrl: string;
}

let services: Services | null = null;
export function svc(): Services {
  if (!services) {
    const e = env();
    const http = new PoliteClient({
      userAgent: `TenderFinderBot/0.1 (internal tender monitoring; contact ${e.CONTACT_EMAIL})`,
      approvedHosts: e.APPROVED_DOCUMENT_HOSTS.split(',')
        .map((h) => h.trim())
        .filter(Boolean),
      allowPrivateHosts: e.ALLOW_PRIVATE_HOSTS,
      policy: e.DEMO_FAST_SCHEDULES ? { retryDelaysMs: [2_000, 5_000, 10_000], minGapMs: 300, jitterMs: 200 } : {},
    });
    const deterministic = new DeterministicReader(STARTER_GLOSSARY_HI);
    services = {
      files: fileStore(e),
      sources: buildSources(e, http),
      ai: e.ANTHROPIC_API_KEY
        ? new ClaudeReader(
            e.ANTHROPIC_API_KEY,
            e.AI_MODEL,
            async () => (await getSettings()).ai.pricePaisePerMTok, // the admin's prices, not the defaults (C-04)
            deterministic,
          )
        : deterministic,
      fallbackAi: deterministic,
      whatsapp:
        e.WHATSAPP_MODE === 'cloud' && e.WHATSAPP_TOKEN && e.WHATSAPP_PHONE_NUMBER_ID
          ? new CloudApiWhatsApp(e.WHATSAPP_TOKEN, e.WHATSAPP_PHONE_NUMBER_ID)
          : new SimulatorWhatsApp(async () => (await getSettings()).whatsapp.simulateOutage),
      // adapterProblems() has checked that each switched-on service has its settings.
      email:
        e.EMAIL_MODE === 'smtp'
          ? new SmtpEmail({
              host: e.SMTP_HOST!,
              port: e.SMTP_PORT,
              secure: e.SMTP_SECURE,
              user: e.SMTP_USER,
              pass: e.SMTP_PASS,
              from: e.SMTP_FROM!,
              // A mail catcher on this machine or a private network (Mailpit) may skip TLS; never in production.
              allowPlainText: e.NODE_ENV !== 'production' && isPrivateDatabaseHost(`smtp://${e.SMTP_HOST}`),
            })
          : new OutboxEmail(),
      scanner: e.VIRUS_SCAN === 'clamav' ? new ClamdScanner(e.CLAMAV_HOST!, e.CLAMAV_PORT) : new NoScanner(),
      webUrl: e.WEB_URL,
    };
  }
  return services;
}

/** Tests and drills only: swap a provider (for example a fake AI that fails) and get a function that puts it back. */
export function overrideServices(patch: Partial<Services>): () => void {
  const cur = svc();
  const prev = { ...cur };
  Object.assign(cur, patch);
  return () => void Object.assign(cur, prev);
}

export const tenderUrl = (id: string) => `${svc().webUrl}/tenders/${id}`;
