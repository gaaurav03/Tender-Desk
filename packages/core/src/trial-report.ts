/**
 * T-05: the daily trial report. During the trial run (docs/plan/trial-run.md) the team reads one page a day: what
 * each source found, what was matched, which alerts went out or failed, what is waiting for a person, and what the
 * AI cost. Gathering reads the database only; rendering is plain text, so it can be tested without one.
 */
import { DAY, formatINR, formatIST, startOfISTDay, fromIST } from '@tf/domain';
import { db, q, one } from '@tf/db';
import { getSettings } from './settings';

export interface TrialSourceDay {
  id: string;
  name: string;
  status: string;
  runs: number;
  failed: number;
  skipped: number;
  rows: number;
  newTenders: number;
  possibleGaps: number;
  consecutiveFailures: number;
  lastError: string | null;
}

export interface TrialDay {
  /** Start of the IST day reported on. */
  day: Date;
  generatedAt: Date;
  sources: TrialSourceDay[];
  tenders: { new: number; scored: number; rejected: number; toReview: number; notAssessed: number };
  alertLevels: Record<string, number>;
  messages: { channel: string; state: string; count: number }[];
  review: { openedByKind: Record<string, number>; resolved: number; openNow: number };
  decisions: { toStatus: string; channel: string; count: number }[];
  ai: { calls: number; failed: number; costPaise: number; capPaise: number };
}

/** "2026-12-30" → start of that IST day. Anything else is refused, so a typo never reports on the wrong day. */
export function parseTrialDate(text: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) throw new Error(`Give the day as YYYY-MM-DD, for example 2026-12-30 (got "${text}").`);
  const day = fromIST(Number(m[1]), Number(m[2]), Number(m[3]));
  if (Number.isNaN(day.getTime()) || isoDay(day) !== text) throw new Error(`There is no day ${text}.`);
  return day;
}

/** The IST calendar day of a day start, as YYYY-MM-DD. */
export function isoDay(dayStart: Date): string {
  return new Date(dayStart.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

const n = (v: unknown) => Number(v ?? 0);

export async function gatherTrialDay(at: Date, now = new Date()): Promise<TrialDay> {
  const from = startOfISTDay(at);
  const to = new Date(from.getTime() + DAY);
  const span = [from, to];
  const sources = await q<{
    id: string;
    name: string;
    status: string;
    consecutive_failures: number;
    last_error: string | null;
    runs: string;
    failed: string;
    skipped: string;
    rows: string;
    new_count: string;
    gaps: string;
  }>(
    db(),
    `select s.id, s.name, s.status, s.consecutive_failures, s.last_error,
            count(r.id) as runs,
            count(r.id) filter (where r.status = 'failed') as failed,
            count(r.id) filter (where r.status = 'skipped') as skipped,
            coalesce(sum(r.rows), 0) as rows,
            coalesce(sum(r.new_count), 0) as new_count,
            count(r.id) filter (where r.possible_gap) as gaps
       from sources s
       left join source_runs r on r.source_id = s.id and r.started_at >= $1 and r.started_at < $2
      group by s.id order by s.id`,
    span,
  );
  const tenders = await one<{ total: string; scored: string; rejected: string; review: string; none: string }>(
    db(),
    `select count(*) as total,
            count(*) filter (where a.work_type_status = 'score') as scored,
            count(*) filter (where a.work_type_status = 'reject') as rejected,
            count(*) filter (where a.work_type_status = 'review') as review,
            count(*) filter (where a.id is null) as none
       from tenders t left join assessments a on a.id = t.latest_assessment_id
      where t.first_seen_at >= $1 and t.first_seen_at < $2`,
    span,
  );
  const levels = await q<{ level: string; count: string }>(
    db(),
    `select coalesce(alert_level, 'none') as level, count(*) as count from tenders
      where first_seen_at >= $1 and first_seen_at < $2 group by 1 order by 1`,
    span,
  );
  const messages = await q<{ channel: string; state: string; count: string }>(
    db(),
    `select channel, state, count(*) as count from messages
      where created_at >= $1 and created_at < $2 group by 1, 2 order by 1, 2`,
    span,
  );
  const opened = await q<{ kind: string; count: string }>(
    db(),
    `select kind, count(*) as count from review_items where created_at >= $1 and created_at < $2
      group by 1 order by 1`,
    span,
  );
  const review = await one<{ resolved: string; open_now: string }>(
    db(),
    `select count(*) filter (where resolved_at >= $1 and resolved_at < $2) as resolved,
            count(*) filter (where state = 'open') as open_now from review_items`,
    span,
  );
  const decisions = await q<{ to_status: string; channel: string; count: string }>(
    db(),
    `select to_status, channel, count(*) as count from decisions where created_at >= $1 and created_at < $2
      group by 1, 2 order by 1, 2`,
    span,
  );
  const ai = await one<{ calls: string; failed: string; cost: string }>(
    db(),
    `select count(*) as calls, count(*) filter (where not ok) as failed, coalesce(sum(cost_paise), 0) as cost
       from ai_calls where created_at >= $1 and created_at < $2`,
    span,
  );
  const settings = await getSettings();
  return {
    day: from,
    generatedAt: now,
    sources: sources.map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      runs: n(s.runs),
      failed: n(s.failed),
      skipped: n(s.skipped),
      rows: n(s.rows),
      newTenders: n(s.new_count),
      possibleGaps: n(s.gaps),
      consecutiveFailures: n(s.consecutive_failures),
      lastError: s.last_error,
    })),
    tenders: {
      new: n(tenders?.total),
      scored: n(tenders?.scored),
      rejected: n(tenders?.rejected),
      toReview: n(tenders?.review),
      notAssessed: n(tenders?.none),
    },
    alertLevels: Object.fromEntries(levels.map((l) => [l.level, n(l.count)])),
    messages: messages.map((m) => ({ channel: m.channel, state: m.state, count: n(m.count) })),
    review: {
      openedByKind: Object.fromEntries(opened.map((o) => [o.kind, n(o.count)])),
      resolved: n(review?.resolved),
      openNow: n(review?.open_now),
    },
    decisions: decisions.map((d) => ({ toStatus: d.to_status, channel: d.channel, count: n(d.count) })),
    ai: { calls: n(ai?.calls), failed: n(ai?.failed), costPaise: n(ai?.cost), capPaise: settings.ai.dailyCapPaise },
  };
}

/** Message states that mean the provider took the message. */
const SENT = new Set(['accepted', 'delivered', 'read']);
/** States a person should look at: the alert may not have reached anyone. */
const TROUBLE = new Set(['failed', 'uncertain', 'held']);

/** Text for a Markdown table cell: backslashes first, then pipes, so neither can end the cell early. */
const cell = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ');

/** Things the reader should act on today, worst first. Empty means a quiet day. */
export function trialWarnings(d: TrialDay): string[] {
  const out: string[] = [];
  for (const s of d.sources.filter((x) => x.status === 'active')) {
    if (s.runs === 0) out.push(`${s.name} did not run at all.`);
    else if (s.failed === s.runs) out.push(`Every check of ${s.name} failed: ${s.lastError ?? 'no error recorded'}.`);
    else if (s.failed > 0) out.push(`${s.name}: ${s.failed} of ${s.runs} checks failed.`);
    if (s.possibleGaps > 0) out.push(`${s.name}: ${s.possibleGaps} possible gap(s); tenders may have been missed.`);
  }
  const trouble = d.messages.filter((m) => TROUBLE.has(m.state)).reduce((a, m) => a + m.count, 0);
  if (trouble > 0) out.push(`${trouble} message(s) failed, are uncertain or are held: check who missed an alert.`);
  if (d.tenders.notAssessed > 0) out.push(`${d.tenders.notAssessed} new tender(s) have no assessment yet.`);
  if (d.ai.capPaise > 0 && d.ai.costPaise >= d.ai.capPaise) out.push('The daily AI limit was reached.');
  return out;
}

export function renderTrialDay(d: TrialDay): string {
  const lines: string[] = [];
  const push = (...l: string[]) => lines.push(...l);
  const sent = d.messages.filter((m) => SENT.has(m.state)).reduce((a, m) => a + m.count, 0);
  const totalMessages = d.messages.reduce((a, m) => a + m.count, 0);
  const warnings = trialWarnings(d);

  push(`# Trial report: ${isoDay(d.day)}`, '', `Made ${formatIST(d.generatedAt)} IST. Times are IST.`, '');
  push('## Needs a look', '');
  push(
    ...(warnings.length ? warnings.map((w) => `- ${w}`) : ['- Nothing: every active source ran and no alert failed.']),
  );
  push('', '## Summary', '');
  push(
    `- **${d.tenders.new}** new tenders: ${d.tenders.scored} scored, ${d.tenders.rejected} not software, ` +
      `${d.tenders.toReview} sent to review${d.tenders.notAssessed ? `, ${d.tenders.notAssessed} not assessed yet` : ''}.`,
    `- **${sent}** of ${totalMessages} messages taken by WhatsApp or email.`,
    `- **${Object.values(d.review.openedByKind).reduce((a, b) => a + b, 0)}** review items opened, ` +
      `${d.review.resolved} resolved, ${d.review.openNow} open now.`,
    `- **${d.decisions.reduce((a, x) => a + x.count, 0)}** status changes by people and the system.`,
    `- AI: ${d.ai.calls} calls (${d.ai.failed} failed), ${formatINR(d.ai.costPaise)} of ` +
      `${formatINR(d.ai.capPaise)} a day.`,
  );
  push('', '## Sources', '', '| Source | Status | Checks | Failed | Rows read | New | Possible gaps | Last error |');
  push('|---|---|--:|--:|--:|--:|--:|---|');
  for (const s of d.sources) {
    push(
      `| ${cell(s.name)} | ${s.status} | ${s.runs}${s.skipped ? ` (${s.skipped} skipped)` : ''} | ${s.failed} | ` +
        `${s.rows} | ${s.newTenders} | ${s.possibleGaps} | ${s.lastError ? cell(s.lastError) : ''} |`,
    );
  }
  push('', '## Alert levels of new tenders', '');
  const levels = Object.entries(d.alertLevels);
  push(...(levels.length ? levels.map(([k, v]) => `- ${k}: ${v}`) : ['- No new tenders.']));
  push('', '## Messages', '');
  if (!d.messages.length) push('- None.');
  else {
    push('| Channel | State | Count |', '|---|---|--:|');
    for (const m of d.messages) push(`| ${m.channel} | ${m.state} | ${m.count} |`);
  }
  push('', '## Review items opened', '');
  const kinds = Object.entries(d.review.openedByKind);
  push(...(kinds.length ? kinds.map(([k, v]) => `- ${k.replace(/_/g, ' ')}: ${v}`) : ['- None.']));
  push('', '## Status changes', '');
  if (!d.decisions.length) push('- None.');
  else {
    push('| To | Channel | Count |', '|---|---|--:|');
    for (const x of d.decisions) push(`| ${x.toStatus} | ${x.channel} | ${x.count} |`);
  }
  push(
    '',
    '## For the team to fill in',
    '',
    '- Tenders found by hand on the portals today that the tool missed (with links):',
    '- Alerts that should not have been sent, and why:',
    '- Facts read wrong (tender, field, what the document says):',
    '',
  );
  return lines.join('\n');
}
