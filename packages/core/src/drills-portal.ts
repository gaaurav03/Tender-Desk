import { db, one, q } from '@tf/db';
import { normalizeTenderNumber } from '@tf/domain';
import { svc } from './infra';
import { runSourceCheck } from './ingest';
import { activeUsers } from './notify';
import { snapshot, control, SOURCE, GEM, sleep, report } from './drill-kit';

export async function failureDrill(mode: 'captcha' | 'login' | 'empty' | 'error') {
  const before = await snapshot();
  if (before.source?.status !== 'active') {
    console.log(
      `The GeM source is ${before.source?.status} (${before.source?.paused_reason ?? 'no reason'}). Resume it on the Sources page first.`,
    );
    return false;
  }
  await control('scenario', { mode });
  try {
    await runSourceCheck(SOURCE, 'manual');
  } finally {
    await control('scenario', { mode: 'normal' });
  }
  const after = await snapshot();
  console.log(JSON.stringify({ before, after }, null, 2));

  const checks: [string, boolean][] = [
    ['run marked failed', after.lastRun?.status === 'failed'],
    ['no open tender was closed', after.openTenders === before.openTenders],
  ];
  if (mode === 'captcha' || mode === 'login') {
    checks.push(['source paused', after.source?.status === 'paused']);
    checks.push(['admin alerted', after.adminAlertsLastHour > 0]);
  }
  for (const [label, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  return checks.every(([, ok]) => ok);
}

/**
 * The nightly check rereads all open service bids and all keyword results, then looks up every open
 * tender that has disappeared from the listing on its own page. A disappearance is never assumed to
 * be a cancellation (EC-08): the status comes from the tender's page, or becomes Unknown.
 */
export async function nightlyDrill() {
  const pool = db();
  const target = await one<{ id: string; tender_number: string; title: string; followers: number }>(
    pool,
    `select t.id, t.tender_number, t.title, (select count(*)::int from tender_followers f
      where f.tender_id = t.id) as followers
       from tenders t join tender_sightings s on s.tender_id = t.id and s.source_id = $1
      where t.portal_status = 'open' and t.closing_at > now() + interval '1 day' and not t.is_reverse_auction
      order by (select count(*) from tender_followers f where f.tender_id = t.id) desc, t.first_seen_at limit 1`,
    [SOURCE],
  );
  if (!target) {
    console.log('No open GeM tender to cancel. Run "npm run drill -- reset" and reseed.');
    return false;
  }
  const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(pool, sql, params))!.n;
  const openBefore = await count(`select count(*)::int n from tenders where portal_status in ('open','upcoming')`);
  const alertsBefore = await count(`select count(*)::int n from messages where type = 'new_tender'`);
  const pendingBefore = await count(
    `select count(*)::int n from reminders where tender_id = $1 and state = 'pending'`,
    [target.id],
  );
  console.log(
    `Cancelling ${target.tender_number} on the portal (${target.followers} followers, ${pendingBefore} pending reminders)`,
  );
  await control('cancel', { bid: target.tender_number });

  const started = Date.now();
  const r = await runSourceCheck(SOURCE, 'nightly');
  const run = await one<{ status: string; pages: number; rows: number; new_count: number; changed_count: number }>(
    pool,
    `select status, pages, rows, new_count, changed_count from source_runs where source_id = $1
      and check_type = 'nightly' order by id desc limit 1`,
    [SOURCE],
  );
  const after = (await one<{ portal_status: string; version: number }>(
    pool,
    'select portal_status, version from tenders where id = $1',
    [target.id],
  ))!;
  const pendingAfter = await count(`select count(*)::int n from reminders where tender_id = $1 and state = 'pending'`, [
    target.id,
  ]);
  const told = await count(`select count(*)::int n from messages where tender_id = $1 and type = 'cancelled'`, [
    target.id,
  ]);
  const openAfter = await count(`select count(*)::int n from tenders where portal_status in ('open','upcoming')`);
  const alertsAfter = await count(`select count(*)::int n from messages where type = 'new_tender'`);
  const history = await one<{ reason: string }>(
    pool,
    `select reason from tender_versions where tender_id = $1 order by version desc limit 1`,
    [target.id],
  );
  console.log(
    JSON.stringify(
      {
        result: r.status,
        run,
        seconds: Math.round((Date.now() - started) / 1000),
        tender: after,
        history: history?.reason,
        pendingAfter,
        followersTold: told,
        openBefore,
        openAfter,
      },
      null,
      2,
    ),
  );

  const checks: [string, boolean][] = [
    ['nightly run succeeded', run?.status === 'succeeded'],
    ['it reread more than the fast check (service list plus every keyword)', (run?.pages ?? 0) > 2],
    ['the missing tender was looked up on its own page and is Cancelled', after.portal_status === 'cancelled'],
    ['recorded as a new version: disappeared_from_listing', history?.reason === 'disappeared_from_listing'],
    ['its pending reminders were cancelled', pendingAfter === 0],
    ['everyone following it was told', target.followers === 0 || told >= target.followers],
    ['only that tender left the open list', openAfter === openBefore - 1],
    ['no flood of new-tender alerts', alertsAfter - alertsBefore <= 10],
  ];
  for (const [label, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  return checks.every(([, ok]) => ok);
}

/**
 * PRD drill: "Stop the worker for 6 hours. It catches up without flooding the team."
 * Six hours cannot pass in a drill, so the source's last successful check is moved back 6 hours,
 * which is exactly what the system sees after a real outage, while the portal publishes new bids.
 * The worker must be running: it reads and scores the new bids as usual.
 */
export async function catchupDrill() {
  const pool = db();
  const started = new Date();
  const st = (await (await fetch(`${GEM}/__control/state`)).json()) as { queued: { bidNumber: string }[] };
  if (st.queued.length < 2) {
    console.log('The fake portal has no queued bids left. Run npm run demo:reset first.');
    return false;
  }
  const published: string[] = [];
  for (let i = 0; i < st.queued.length; i++) published.push(String((await control('publish')).published));
  console.log('Published while "off":', published.join(', '));
  console.log('(A laptop product bid is among them: it matches no software search term, so it is never collected.)');
  await pool.query(`update sources set last_success_at = now() - interval '6 hours' where id = $1`, [SOURCE]);

  // The worker's own per-minute check may take the lock first; either way one run must be a catch-up.
  for (let i = 0; i < 3; i++) {
    await runSourceCheck(SOURCE, 'fast');
    if (
      await one(
        pool,
        `select 1 from source_runs where source_id = $1 and check_type = 'catchup' and started_at >= $2`,
        [SOURCE, started],
      )
    )
      break;
    await sleep(5000);
  }
  const norms = published.map(normalizeTenderNumber);
  console.log('Waiting for the worker to read and score the new bids...');
  for (let i = 0; i < 60; i++) {
    const left = await one<{ n: number }>(
      pool,
      `select count(*)::int n from tenders where tender_number_norm = any($1)
        and pipeline_stage not in ('assessed','rejected')`,
      [norms],
    );
    if (left?.n === 0) break;
    await sleep(2000);
  }
  await sleep(3000); // alerts are queued in the same step that saves the assessment
  const tenders = await q<{
    id: string;
    tender_number: string;
    quiet_import: boolean;
    closing_at: Date;
    alert_level: string | null;
    pipeline_stage: string;
  }>(
    pool,
    `select id, tender_number, quiet_import, closing_at, alert_level, pipeline_stage from tenders
      where tender_number_norm = any($1) order by closing_at`,
    [norms],
  );
  const alerts = await q<{ tender_id: string; n: number }>(
    pool,
    `select tender_id, count(*)::int n from messages where type = 'new_tender' and channel = 'whatsapp'
      and created_at >= $1 and tender_id = any($2) group by tender_id`,
    [started, tenders.map((t) => t.id)],
  );
  const admins = await activeUsers(pool, ['admin']);
  const summaries = await one<{ n: number }>(
    pool,
    `select count(*)::int n from messages where type = 'import_summary' and created_at >= $1`,
    [started],
  );
  const soonMs = 5 * 86_400_000;
  console.table(
    tenders.map((t) => ({
      tender: t.tender_number,
      stage: t.pipeline_stage,
      level: t.alert_level,
      quiet: t.quiet_import,
      closesInDays: ((t.closing_at.getTime() - Date.now()) / 86_400_000).toFixed(1),
      instantAlerts: alerts.find((a) => a.tender_id === t.id)?.n ?? 0,
    })),
  );
  const soon = tenders.filter((t) => t.closing_at.getTime() - Date.now() < soonMs);
  const later = tenders.filter((t) => t.closing_at.getTime() - Date.now() >= soonMs);
  return report([
    [
      'the run after the outage became a catch-up run',
      !!(await one(
        pool,
        `select 1 from source_runs where source_id = $1 and check_type = 'catchup' and started_at >= $2`,
        [SOURCE, started],
      )),
    ],
    // The fast check reads service bids and the keyword check software terms, so a plain laptop
    // purchase listed as a product is never collected: that is the design, not a miss.
    [
      'every collected bid was read and scored',
      tenders.length > 0 && tenders.every((t) => ['assessed', 'rejected'].includes(t.pipeline_stage)),
    ],
    ['bids closing in 5 days or more were imported quietly', later.length > 0 && later.every((t) => t.quiet_import)],
    [
      'no individual alert for bids closing in 5 days or more',
      later.every((t) => !alerts.some((a) => a.tender_id === t.id)),
    ],
    [
      'a bid closing within 5 days still alerts individually',
      soon.some((t) => !t.quiet_import && alerts.some((a) => a.tender_id === t.id)),
    ],
    [`one summary per admin (${admins.length}), not one message per bid`, summaries?.n === admins.length],
  ]);
}

/**
 * PRD §4, NIC approach step 1: a home page feed shows only the latest 10 tenders, and a busy portal can
 * replace all ten between two checks. Two checks with no rows in common record a possible gap. The gap
 * count is what decides whether a licensed data feed is worth buying, and the daily manual sweep covers
 * what the feed cannot see.
 */
export async function gapDrill() {
  const pool = db();
  // A source that lists as a short feed (a NIC home page), where a gap between two checks can happen.
  const src = Object.values(svc().sources).find((s) => s.listing === 'feed')?.id;
  if (!src) throw new Error('No source lists as a feed; the gap drill needs one.');
  const s = await one<{ status: string; paused_reason: string | null }>(
    pool,
    'select status, paused_reason from sources where id = $1',
    [src],
  );
  if (s?.status !== 'active') {
    console.log(
      `The Maharashtra source is ${s?.status ?? 'missing'} (${s?.paused_reason ?? 'no reason'}). Resume it on the Sources page first.`,
    );
    return false;
  }
  const before = await runSourceCheck(src, 'manual'); // a fresh check to compare with
  const published = (await control('state-publish', { portal: src, count: 12 })).published as {
    id: string;
    title: string;
  }[];
  console.log(`Published ${published.length} tenders on the sample Maharashtra portal between two checks.`);
  const after = await runSourceCheck(src, 'manual');
  const run = (await one<{ possible_gap: boolean; warnings: string[]; new_count: number; rows: number }>(
    pool,
    `select possible_gap, warnings, new_count, rows from source_runs where source_id = $1 and check_type = 'manual'
      order by id desc limit 1`,
    [src],
  ))!;
  const pushedOff: { id: string; title: string }[] = [];
  for (const p of published)
    if (!(await one(pool, 'select 1 from tender_sightings where source_id = $1 and source_ref = $2', [src, p.id])))
      pushedOff.push(p);
  const gapsShown = (await one<{ n: number }>(
    pool,
    `select count(*)::int n from source_runs where source_id = $1 and possible_gap
      and started_at > now() - interval '7 days'`,
    [src],
  ))!.n;
  console.log(run.warnings.join('\n'));
  console.log(
    'Published and pushed off before the feed saw them:',
    pushedOff.map((p) => `${p.id} ${p.title}`),
  );
  return report([
    ['both checks succeeded', before.status === 'succeeded' && after.status === 'succeeded'],
    ['the second check found a full page of new tenders', run.new_count === 10],
    ['a possible gap was recorded on that run', run.possible_gap && run.warnings.some((w) => /possible gap/i.test(w))],
    ['tenders pushed off the home page were not invented or guessed', pushedOff.length === published.length - 10],
    [
      'a software tender among them is exactly what the gap warns about',
      pushedOff.some((p) => /grievance/i.test(p.title)),
    ],
    ['the Sources page counts the gap (last 7 days)', gapsShown >= 1],
  ]);
}
