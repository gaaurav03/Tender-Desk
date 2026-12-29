import { env } from '@tf/config';
import { db, one } from '@tf/db';
import { DRILL_SOURCE_ID } from './sources';

/** Shared by the drills: the stand-in portal address, its control endpoint, and run snapshots. */
export const GEM = env().GEM_BASE_URL;

export const SOURCE = DRILL_SOURCE_ID;

export async function control(path: string, body: object = {}) {
  const r = await fetch(`${GEM}/__control/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(`fake GeM ${path}: ${String(json.error ?? r.status)}`);
  return json;
}

export async function snapshot() {
  const pool = db();
  const source = await one<{ status: string; paused_reason: string | null; consecutive_failures: number }>(
    pool,
    `select status, paused_reason, consecutive_failures from sources where id = $1`,
    [SOURCE],
  );
  const openCount = await one<{ n: number }>(
    pool,
    `select count(*)::int n from tenders where portal_status in ('open','upcoming')`,
  );
  const lastRun = await one<{ status: string; error: string | null; rows: number; new_count: number }>(
    pool,
    `select status, error, rows, new_count from source_runs where source_id = $1 order by id desc limit 1`,
    [SOURCE],
  );
  const adminAlerts = await one<{ n: number }>(
    pool,
    `select count(*)::int n from messages where type = 'source_failure' and created_at > now() - interval '1 hour'`,
  );
  return { source, openTenders: openCount?.n ?? 0, lastRun, adminAlertsLastHour: adminAlerts?.n ?? 0 };
}

export const report = (checks: [string, boolean][]) => {
  for (const [label, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  return checks.every(([, ok]) => ok);
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
