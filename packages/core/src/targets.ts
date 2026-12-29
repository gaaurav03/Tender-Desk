import { db, q, QUEUE_SCHEMA } from '@tf/db';
import { sourcesWith } from './sources';

// ---------- targets and monitoring (PRD §1, §12) ----------

export interface DelayStat {
  n: number;
  p95Seconds: number | null;
  withinTarget: number | null;
  targetMinutes: number;
}

export interface TargetsReport {
  discovery: DelayStat & { note: string };
  alert: DelayStat & { heldForQuietHours: number };
  precision: { alerts: number; marked: number; relevant: number; share: number | null };
  recall: {
    sampleId: number | null;
    closedAt: string | null;
    labelledRelevant: number;
    caught: number;
    share: number | null;
    open: { id: number; labelled: number; total: number } | null;
  };
  closingDates: { correctedByPerson: number; openConflicts: number; remindersOnOutdatedVersion: number };
  silentFailures: { sourcesFailingWithoutAlarm: string[]; alarmsRaised: number };
  operations: {
    runFailures24h: number;
    possibleGaps7d: number;
    oldestQueuedJobSeconds: number | null;
    queuedJobs: number;
    reviewQueueOpen: number;
    oldestReviewItemHours: number | null;
    aiCostTodayPaise: number;
    aiCost7dPaise: number;
    messageFailures24h: number;
  };
}

const share = (part: number, whole: number) => (whole ? part / whole : null);

/**
 * The PRD's targets, measured the way §1 says they are measured, plus the §12 monitoring list.
 * Discovery and alert delays count only tenders found by a normal check: a first import or a catch-up
 * finds tenders published before the system was looking (flags.foundInImport), so their delay says nothing about the
 * checks.
 */
export async function targetsReport(days = 7): Promise<TargetsReport> {
  const pool = db();
  const since = `now() - ($1 || ' days')::interval`;
  // GeM: start time to first seen, relevant (software) bids only. GeM's own search can lag up to 15
  // minutes behind the start time; that is outside our control, so the 10-minute target allows for it.
  const disc = (
    await q<{ n: number; p95: number | null; within_share: number | null }>(
      pool,
      `select count(*)::int n,
            percentile_cont(0.95) within group (order by extract(epoch from t.first_seen_at - t.start_at)) p95,
            avg((t.first_seen_at - t.start_at <= interval '25 minutes')::int)::float within_share
       from tenders t
      where exists (select 1 from tender_sightings s where s.tender_id = t.id and s.source_id = any($2))
        and t.first_seen_at > ${since} and t.flags->>'foundInImport' is null and not t.is_reverse_auction
        and t.start_at is not null and t.start_at <= t.first_seen_at
        and t.work_type in ('custom_build','support','testing_integration','staffing','mixed')`,
      [days, sourcesWith('listsStartTime')],
    )
  )[0]!;
  // First seen to the first WhatsApp alert the provider accepted. Alerts held for quiet hours are counted apart.
  const alerts = await q<{ delay: number; held: boolean }>(
    pool,
    `select extract(epoch from min(m.sent_at) - t.first_seen_at)::float delay, bool_or(m.not_before > m.created_at +
      interval '1 minute') held
       from tenders t join messages m on m.tender_id = t.id and m.type = 'new_tender' and m.channel = 'whatsapp'
         and m.sent_at is not null
      where t.first_seen_at > ${since} and t.flags->>'foundInImport' is null group by t.id`,
    [days],
  );
  const timely = alerts
    .filter((a) => !a.held)
    .map((a) => a.delay)
    .sort((a, b) => a - b);
  const p95 = (xs: number[]) => (xs.length ? xs[Math.min(xs.length - 1, Math.ceil(xs.length * 0.95) - 1)]! : null);

  const prec = (
    await q<{ alerts: number; marked: number; relevant: number }>(
      pool,
      `select count(*)::int alerts, count(f.relevant)::int marked, count(*) filter (where f.relevant)::int relevant
       from tenders t left join lateral (select relevant from feedback where tender_id = t.id order by created_at desc
         limit 1) f on true
      where t.alert_level = 'instant' and t.first_seen_at > now() - interval '30 days'`,
    )
  )[0]!;

  const closed = (
    await q<{ id: number; closed_at: Date; relevant: number; caught: number }>(
      pool,
      `select s.id, s.closed_at, count(*) filter (where i.label)::int relevant, count(*) filter (where i.label
        and i.system_verdict <> 'rejected')::int caught
       from recall_samples s join recall_sample_items i on i.sample_id = s.id where s.closed_at is not null
         group by s.id order by s.closed_at desc limit 1`,
    )
  )[0];
  const open =
    (
      await q<{ id: number; labelled: number; total: number }>(
        pool,
        `select s.id, count(i.label)::int labelled, count(*)::int total from recall_samples s
          join recall_sample_items i on i.sample_id = s.id
      where s.closed_at is null group by s.id order by s.id desc limit 1`,
      )
    )[0] ?? null;

  const dates = (
    await q<{ corrected: number; conflicts: number; outdated: number }>(
      pool,
      `select (select count(*)::int from facts where field = 'closing_at' and method = 'person'
        and created_at > now() - interval '30 days') corrected,
            (select count(*)::int from tenders where closing_conflict and closing_at > now()) conflicts,
            -- A reminder must be checked against the current date just before sending (PRD §9): none may go out for an older version.
            (select count(*)::int from reminders r join tender_versions v on v.tender_id = r.tender_id
              and v.version > r.tender_version
              where r.state = 'sent' and r.handled_at > v.seen_at and v.changes::text like '%closing_at%') outdated`,
    )
  )[0]!;

  // Zero silent failures: an active source with no success for 30 minutes (or two of its own intervals) must have
  // raised an alarm.
  const silent = await q<{ name: string }>(
    pool,
    `select s.name from sources s
      where s.status = 'active' and s.type = 'portal' and s.last_success_at is not null
        and s.last_success_at < now() - greatest(interval '30 minutes', (coalesce((s.check_intervals->>'fast')::int,
          5) * 2 || ' minutes')::interval)
        and not exists (select 1 from messages m where m.type in ('source_failure') and m.created_at > s.last_success_at
          and m.body::text like '%' || s.name || '%')`,
  );
  const alarms = (
    await q<{ n: number }>(
      pool,
      `select count(distinct created_at)::int n from messages where type = 'source_failure' and created_at > ${since}`,
      [days],
    )
  )[0]!.n;

  const ops = (
    await q<TargetsReport['operations']>(
      pool,
      `select (select count(*)::int from source_runs where status = 'failed'
        and started_at > now() - interval '24 hours') "runFailures24h",
            (select count(*)::int from source_runs where possible_gap
              and started_at > now() - interval '7 days') "possibleGaps7d",
            (select extract(epoch from now() - min(created_on))::int from ${QUEUE_SCHEMA}.job
              where state in ('created','retry') and start_after <= now()) "oldestQueuedJobSeconds",
            (select count(*)::int from ${QUEUE_SCHEMA}.job where state in ('created','retry')
              and start_after <= now()) "queuedJobs",
            (select count(*)::int from review_items where state = 'open') "reviewQueueOpen",
            (select round(extract(epoch from now() - min(created_at)) / 3600, 1)::float from review_items
              where state = 'open') "oldestReviewItemHours",
            (select coalesce(sum(cost_paise), 0)::int from ai_calls
              where created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
              "aiCostTodayPaise",
            (select coalesce(sum(cost_paise), 0)::int from ai_calls
              where created_at > now() - interval '7 days') "aiCost7dPaise",
            (select count(*)::int from messages where state in ('failed','uncertain')
              and created_at > now() - interval '24 hours') "messageFailures24h"`,
    )
  )[0]!;

  return {
    discovery: {
      n: disc.n,
      p95Seconds: disc.p95 === null ? null : Math.round(disc.p95),
      withinTarget: disc.within_share,
      targetMinutes: 10,
      note: 'From the GeM start time, allowing GeM’s own search delay of up to 15 minutes',
    },
    alert: {
      n: timely.length,
      p95Seconds: p95(timely) === null ? null : Math.round(p95(timely)!),
      withinTarget: share(timely.filter((d) => d <= 300).length, timely.length),
      targetMinutes: 5,
      heldForQuietHours: alerts.length - timely.length,
    },
    precision: { ...prec, share: share(prec.relevant, prec.marked) },
    recall: {
      sampleId: closed?.id ?? null,
      closedAt: closed?.closed_at.toISOString() ?? null,
      labelledRelevant: closed?.relevant ?? 0,
      caught: closed?.caught ?? 0,
      share: closed ? share(closed.caught, closed.relevant) : null,
      open,
    },
    closingDates: {
      correctedByPerson: dates.corrected,
      openConflicts: dates.conflicts,
      remindersOnOutdatedVersion: dates.outdated,
    },
    silentFailures: { sourcesFailingWithoutAlarm: silent.map((s) => s.name), alarmsRaised: alarms },
    operations: ops,
  };
}
