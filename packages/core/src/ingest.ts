import { db, one, q, tx, withLease } from '@tf/db';
import { formatIST } from '@tf/domain';
import {
  isPossibleGap,
  PortalBlockedError,
  RateLimitedError,
  type PageRequest,
  type RawPage,
  type TenderSource,
} from '@tf/connectors';
import { applyTenderChanges } from './changes';
import { currentRules, enqueue, JOBS, svc } from './infra';
import { getSettings } from './settings';
import { notifyAdmins } from './notify';
import { saveListing } from './listing';

export type CheckType = 'fast' | 'keyword' | 'nightly' | 'catchup' | 'manual';

interface SourceRow {
  id: string;
  name: string;
  status: 'active' | 'paused' | 'disabled';
  paused_reason: string | null;
  consecutive_failures: number;
  last_success_at: Date | null;
  last_portal_total: number | null;
  check_intervals: Record<string, number>;
}

interface RunTotals {
  pages: number;
  rows: number;
  new: number;
  changed: number;
  rejected: number;
  portalTotal: number | null;
  warnings: string[];
  newTenderIds: string[];
  refs: string[];
}

class RunFailure extends Error {
  constructor(
    message: string,
    readonly pause: boolean = false,
  ) {
    super(message);
  }
}

/**
 * One run of one check against one source (PRD §5 "Steps for one run").
 * Takes a lock so runs never overlap; a skipped run is still recorded.
 */
export async function runSourceCheck(sourceId: string, checkType: CheckType, opts: { keywordBatch?: string[] } = {}) {
  const pool = db();
  // One lock per source and check type, so the same run never overlaps itself. Keyword batches are
  // separate pieces of work (different search terms), so each batch has its own key; requests to the
  // portal are still one at a time, because the HTTP client serialises them per host.
  const lockKey = `source:${sourceId}:${checkType}${opts.keywordBatch ? ':' + opts.keywordBatch.join('|') : ''}`;
  const lock = await withLease(lockKey, 2 * 60_000, async () => {
    const source = await one<SourceRow>(pool, 'select * from sources where id = $1', [sourceId]);
    if (!source) throw new Error(`Unknown source ${sourceId}`);
    if (source.status !== 'active' && checkType !== 'manual') {
      await pool.query(
        `insert into source_runs (source_id, check_type, status, ended_at, error) values ($1,$2,'skipped',now(),$3)`,
        [sourceId, checkType, `Source ${source.status}${source.paused_reason ? `: ${source.paused_reason}` : ''}`],
      );
      return { status: 'skipped' as const };
    }
    const connector = svc().sources[sourceId];
    if (!connector) throw new Error(`No connector for ${sourceId}`);
    // EC-09: the server (or the worker) was off. A fast check that finds the last success too old
    // becomes a full catch-up: every open bid and keyword is reread and older finds arrive quietly.
    const downtimeMinutes = (await getSettings()).health.catchupAfterMinutes;
    if (
      checkType === 'fast' &&
      source.last_success_at &&
      Date.now() - source.last_success_at.getTime() > downtimeMinutes * 60_000
    )
      checkType = 'catchup';
    const run = (await one<{ id: number; started_at: Date }>(
      pool,
      `insert into source_runs (source_id, check_type, status) values ($1,$2,'running') returning id, started_at`,
      [sourceId, checkType],
    ))!;
    const totals: RunTotals = {
      pages: 0,
      rows: 0,
      new: 0,
      changed: 0,
      rejected: 0,
      portalTotal: null,
      warnings: [],
      newTenderIds: [],
      refs: [],
    };
    const started = Date.now();
    // First run ever, or a catch-up after downtime: import quietly and send one summary (EC-09, EC-10).
    const quiet = !source.last_success_at || checkType === 'catchup';
    try {
      const settings = await getSettings();
      const requests = await planRequests(connector, checkType, opts.keywordBatch);
      for (const plan of requests) {
        let req: PageRequest | null = plan;
        let unchangedPagesInRow = 0;
        while (req) {
          if (
            totals.pages >=
            settings.health.maxPagesPerRun * (checkType === 'fast' || checkType === 'manual' ? 1 : 4)
          ) {
            totals.warnings.push(`Page cap of ${settings.health.maxPagesPerRun} reached; catch-up run started`);
            await enqueue(
              null,
              JOBS.sourceCheck,
              { sourceId, checkType: 'catchup' },
              { singletonKey: `catchup:${sourceId}` },
            );
            break;
          }
          const page = await fetchAndStore(connector, sourceId, run.id, req);
          totals.pages++;
          if (totals.pages === 1) {
            const drift = await checkClock(sourceId, page, settings.health.maxClockDriftSeconds);
            if (drift) totals.warnings.push(drift);
          }
          const health = connector.checkHealth(page);
          if (!health.ok)
            throw new RunFailure(health.message, health.problem === 'captcha' || health.problem === 'login');
          const parsed = connector.parsePage(page, req);
          if (plan.page === req.page && parsed.portalTotal !== null && !plan.keyword)
            totals.portalTotal = parsed.portalTotal;
          totals.rows += parsed.tenders.length + parsed.rejectedRows.length;
          totals.rejected += parsed.rejectedRows.length;
          let pageAllUnchanged = parsed.tenders.length > 0;
          totals.refs.push(...(parsed.feedRefs ?? parsed.tenders.map((t) => t.sourceRef)));
          for (const listed of parsed.tenders) {
            const r = await saveListing(sourceId, listed, { quiet, runStartedAt: run.started_at });
            if (r.outcome === 'new') {
              totals.new++;
              totals.newTenderIds.push(r.tenderId);
            }
            if (r.outcome === 'changed') totals.changed++;
            if (r.outcome !== 'unchanged') pageAllUnchanged = false;
          }
          // Stop rule: two full pages in a row where every bid is stored and unchanged. Never stop at the
          // first known bid: future start dates and reverse auctions disturb the order.
          unchangedPagesInRow = pageAllUnchanged ? unchangedPagesInRow + 1 : 0;
          if ((checkType === 'fast' || checkType === 'manual') && unchangedPagesInRow >= 2) break;
          req = parsed.nextPage;
        }
      }
      // Silent breakage: a normal-looking page with nothing usable is a failure, not "no tenders today".
      if (totals.rows === 0 && checkType !== 'keyword' && connector.listing !== 'stream')
        throw new RunFailure('Zero rows on a source that normally has rows (EC-06)');
      if (totals.rows > 0 && (totals.rejected / totals.rows) * 100 > settings.health.maxRejectedPercent) {
        throw new RunFailure(
          `${totals.rejected} of ${totals.rows} rows failed validation (more than ${settings.health.maxRejectedPercent}%)`,
        );
      }
      if (totals.portalTotal !== null && source.last_portal_total && checkType !== 'keyword') {
        const change = (Math.abs(totals.portalTotal - source.last_portal_total) / source.last_portal_total) * 100;
        if (change > settings.health.maxTotalChangePercent)
          throw new RunFailure(
            `Portal total changed by ${change.toFixed(0)}% (from ${source.last_portal_total} to ${totals.portalTotal})`,
          );
      }
      // A feed shows only the latest rows. Two checks with nothing in common means rows may have been
      // published and pushed off in between: record a possible gap (PRD §4). The gap count decides whether
      // a licensed feed is worth buying, so it is recorded openly and never hidden.
      let possibleGap = false;
      if (connector.listing === 'feed') {
        const prev = await one<{ row_refs: string[] | null; started_at: Date }>(
          pool,
          `select row_refs, started_at from source_runs where source_id = $1 and status = 'succeeded'
            and row_refs is not null and id <> $2 order by started_at desc limit 1`,
          [sourceId, run.id],
        );
        possibleGap = isPossibleGap(prev?.row_refs, totals.refs);
        if (possibleGap)
          totals.warnings.push(
            `Possible gap: no rows in common with the previous check at ${formatIST(prev!.started_at)}. Tenders published in between may have been pushed off the home page.`,
          );
      }
      // Move the "last successful run" marker only if the whole run succeeded.
      await tx(async (c) => {
        await c.query('update source_runs set row_refs = $2, possible_gap = $3 where id = $1', [
          run.id,
          connector.listing === 'feed' ? totals.refs : null,
          possibleGap,
        ]);
        await c.query(
          `update source_runs set status = 'succeeded', ended_at = now(), pages = $2, rows = $3, new_count = $4,
            changed_count = $5, rejected_count = $6, duration_ms = $7, portal_total = $8, warnings = $9 where id = $1`,
          [
            run.id,
            totals.pages,
            totals.rows,
            totals.new,
            totals.changed,
            totals.rejected,
            Date.now() - started,
            totals.portalTotal,
            JSON.stringify(totals.warnings),
          ],
        );
        await c.query(
          `update sources set last_success_at = now(), consecutive_failures = 0, last_error = null,
             last_portal_total = coalesce($2, last_portal_total), last_new_tender_at = case when $3 > 0 then now()
               else last_new_tender_at end,
             status = case when status = 'paused' and paused_reason like 'Auto:%' then 'active' else status end,
             paused_reason = case when status = 'paused' and paused_reason like 'Auto:%' then null
               else paused_reason end
           where id = $1`,
          [sourceId, checkType === 'keyword' ? null : totals.portalTotal, totals.new],
        );
      });
      if (quiet && totals.new > 0) await sendImportSummary(sourceId, totals.newTenderIds, checkType, run.id);
      // Rows leaving a feed is normal, so only full lists check for tenders that disappeared (EC-08).
      if (checkType === 'nightly' && connector.listing === 'paged') await checkDisappeared(sourceId, run.started_at);
      return { status: 'succeeded' as const, ...totals };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      const pause = (e instanceof RunFailure && e.pause) || e instanceof PortalBlockedError;
      await recordFailure(
        source,
        run.id,
        totals,
        started,
        message,
        pause,
        e instanceof RateLimitedError ? e.retryAfterMs : null,
      );
      return { status: 'failed' as const, error: message };
    }
  });
  if (!lock.ran) {
    // The previous run is still going: skip this one and log it.
    await pool.query(
      `insert into source_runs (source_id, check_type, status, ended_at, error)
        values ($1,$2,'skipped',now(),'Previous run still in progress')`,
      [sourceId, checkType],
    );
    return { status: 'skipped' as const };
  }
  return lock.value;
}

/** Each connector plans its own pages; search terms come from the current rules version, never from code. */
async function planRequests(
  connector: TenderSource,
  checkType: CheckType,
  keywordBatch?: string[],
): Promise<PageRequest[]> {
  const terms =
    checkType === 'fast' || checkType === 'manual'
      ? []
      : (keywordBatch ?? Object.values((await currentRules()).terms.software).flat());
  return connector.planRequests(checkType, terms);
}

/**
 * EC-24: the server clock decides reminders and "Missed". Compare it with the portal's Date header and
 * alert the admin (once a day) if they differ by more than the limit. The run itself still succeeds.
 */
export async function checkClock(sourceId: string, page: RawPage, maxSeconds: number): Promise<string | null> {
  if (!page.serverDate) return null;
  const driftSeconds = Math.round((page.fetchedAt.getTime() - page.serverDate.getTime()) / 1000);
  await db().query(
    `insert into settings (key, value)
      values ('clock', jsonb_build_object('sourceId', $1::text, 'driftSeconds', $2::int, 'checkedAt', now()))
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [sourceId, driftSeconds],
  );
  if (Math.abs(driftSeconds) <= maxSeconds) return null;
  const msg = `Server clock differs from ${sourceId} by ${Math.abs(driftSeconds)} seconds (${driftSeconds > 0 ? 'ahead' : 'behind'}). Reminders and closing times depend on it: check time sync on the server.`;
  await tx((t) =>
    notifyAdmins(t, {
      tenderId: null,
      type: 'clock_drift',
      version: 0,
      slot: `clock:${new Date().toISOString().slice(0, 10)}`,
      text: `*Clock drift*\n${msg}`,
    }),
  );
  return msg;
}

async function fetchAndStore(
  connector: TenderSource,
  sourceId: string,
  runId: number,
  req: PageRequest,
): Promise<RawPage> {
  const page = await connector.fetchPage(req);
  const key = `raw/${sourceId}/${new Date().toISOString().slice(0, 10)}/${runId}-${req.keyword ? encodeURIComponent(req.keyword).slice(0, 40) : 'list'}-p${req.page}.html`;
  await svc().files.put(key, page.body);
  await db().query(
    'insert into raw_pages (source_id, run_id, url, status_code, content_hash, storage_key, bytes) values ($1,$2,$3,$4,$5,$6,$7)',
    [sourceId, runId, page.url, page.status, page.hash, key, page.body.length],
  );
  return page;
}

async function recordFailure(
  source: SourceRow,
  runId: number,
  totals: RunTotals,
  started: number,
  message: string,
  pause: boolean,
  retryAfterMs: number | null,
) {
  const settings = await getSettings();
  await tx(async (c) => {
    await c.query(
      `update source_runs set status = 'failed', ended_at = now(), pages = $2, rows = $3, new_count = $4, changed_count
        = $5, rejected_count = $6, duration_ms = $7, error = $8 where id = $1`,
      [runId, totals.pages, totals.rows, totals.new, totals.changed, totals.rejected, Date.now() - started, message],
    );
    const s = (await one<{ consecutive_failures: number }>(
      c,
      `update sources set consecutive_failures = consecutive_failures + 1, last_failure_at = now(), last_error = $2
        where id = $1 returning consecutive_failures`,
      [source.id, message],
    ))!;
    // Captcha, login or 403: do not retry. Pause the connector and alert the admin (never bypass).
    const autoPause = !pause && s.consecutive_failures >= settings.health.consecutiveFailuresToPause;
    if (pause || autoPause) {
      const reason = pause
        ? `Blocked: ${message}`
        : `Auto: ${s.consecutive_failures} failed runs in a row; testing every 15 minutes`;
      await c.query(`update sources set status = 'paused', paused_reason = $2 where id = $1`, [source.id, reason]);
    }
    if (retryAfterMs)
      await c.query(`update sources set next_run_at = now() + ($2 || ' milliseconds')::interval where id = $1`, [
        source.id,
        retryAfterMs,
      ]);
    // At most one source-failure message per source per hour.
    await notifyAdmins(c, {
      tenderId: null,
      type: 'source_failure',
      version: 0,
      slot: new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000),
      text: `*Source failing: ${source.name}*\n${message}\n${pause ? 'The source is paused. Resuming needs a written reason.' : `Failed runs in a row: ${s.consecutive_failures}`}\n${svc().webUrl}/sources`,
      urgent: true,
    });
  });
}

async function sendImportSummary(sourceId: string, tenderIds: string[], checkType: CheckType, runId: string | number) {
  await tx(async (c) => {
    const days = (await getSettings(c)).alerts.catchupInstantDays;
    const name =
      (await one<{ name: string }>(c, 'select name from sources where id = $1', [sourceId]))?.name ?? sourceId;
    await notifyAdmins(c, {
      tenderId: null,
      type: 'import_summary',
      version: 0,
      slot: `${sourceId}:run:${runId}`,
      text: `*${checkType === 'catchup' ? 'Catch-up' : 'First import'} finished*\n${tenderIds.length} open tenders were imported quietly from ${name}. Software matches appear in the dashboard and the next digest; only tenders closing within ${days} days alert individually.\n${svc().webUrl}/tenders`,
    });
  });
}

/** EC-08: a tender that disappears before closing is checked on its own page, never assumed cancelled. */
async function checkDisappeared(sourceId: string, runStartedAt: Date) {
  const missing = await q<{ tender_id: string; source_ref: string; url: string | null }>(
    db(),
    `select s.tender_id, s.source_ref, s.url from tender_sightings s join tenders t on t.id = s.tender_id
      where s.source_id = $1 and s.last_seen_at < $2 and t.closing_at > now() and t.portal_status in ('open','upcoming')
        limit 50`,
    [sourceId, runStartedAt],
  );
  const connector = svc().sources[sourceId]!;
  for (const m of missing) {
    let status: string = 'unknown';
    try {
      const detail = connector.parseDetail(await connector.fetchDetail({ sourceRef: m.source_ref, url: null }));
      status = detail.portalStatus;
    } catch {
      status = 'unknown';
    }
    await tx((c) => applyTenderChanges(c, m.tender_id, { portal_status: status }, 'disappeared_from_listing'));
  }
}
