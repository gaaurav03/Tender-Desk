import { z } from 'zod';
import { db, q, type Queryable } from '@tf/db';

/** Runtime settings an admin can change from the dashboard. */
export interface Settings {
  ai: {
    dailyCapPaise: number;
    warnPercent: number;
    pricePaisePerMTok: { input: number; output: number };
    paused: boolean;
  };
  whatsapp: { simulateOutage: boolean; fallbackAfterMinutes: number; deliveryTimeoutMinutes: number };
  schedules: { fastMinutes: number; keywordMinutes: number; followedMinutes: number; followedFinalMinutes: number };
  health: {
    maxRejectedPercent: number;
    maxTotalChangePercent: number;
    noNewTenderMinutes: number;
    maxPagesPerRun: number;
    consecutiveFailuresToPause: number;
    maxClockDriftSeconds: number;
    catchupAfterMinutes: number;
  };
  alerts: {
    alertWaitMinutes: number;
    manualReminderHours: number;
    helpEveryHours: number;
    reviewQueueAlertHours: number;
    catchupInstantDays: number;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  ai: { dailyCapPaise: 50_000, warnPercent: 80, pricePaisePerMTok: { input: 25_000, output: 125_000 }, paused: false },
  whatsapp: { simulateOutage: false, fallbackAfterMinutes: 10, deliveryTimeoutMinutes: 15 },
  schedules: { fastMinutes: 5, keywordMinutes: 30, followedMinutes: 30, followedFinalMinutes: 10 },
  health: {
    maxRejectedPercent: 5,
    maxTotalChangePercent: 40,
    noNewTenderMinutes: 60,
    maxPagesPerRun: 40,
    consecutiveFailuresToPause: 5,
    maxClockDriftSeconds: 120,
    catchupAfterMinutes: 60,
  },
  alerts: {
    alertWaitMinutes: 5,
    manualReminderHours: 2,
    helpEveryHours: 24,
    reviewQueueAlertHours: 4,
    catchupInstantDays: 5,
  },
};

/**
 * One schema per settings group (S-10). Every field has a real range, unknown fields are refused, and the same
 * schemas check what is stored when it is read back, so a bad row can never reach the scheduler or the alerts.
 */
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const percent = int(0, 100);
const minutes = (min: number) => int(min, 7 * 24 * 60);

export const SETTINGS_SCHEMAS = {
  ai: z
    .object({
      dailyCapPaise: int(0, 10_000_000), // up to ₹1,00,000 a day
      warnPercent: int(1, 100),
      pricePaisePerMTok: z.object({ input: int(0, 10_000_000), output: int(0, 10_000_000) }).strict(),
      paused: z.boolean(),
    })
    .strict(),
  whatsapp: z
    .object({ simulateOutage: z.boolean(), fallbackAfterMinutes: int(1, 1440), deliveryTimeoutMinutes: int(1, 1440) })
    .strict(),
  schedules: z
    .object({
      fastMinutes: int(1, 1440),
      keywordMinutes: int(5, 1440),
      followedMinutes: int(5, 1440),
      followedFinalMinutes: int(1, 1440),
    })
    .strict(),
  health: z
    .object({
      maxRejectedPercent: percent,
      maxTotalChangePercent: percent,
      noNewTenderMinutes: minutes(5),
      maxPagesPerRun: int(1, 500),
      consecutiveFailuresToPause: int(1, 100),
      maxClockDriftSeconds: int(1, 3600),
      catchupAfterMinutes: minutes(5),
    })
    .strict(),
  alerts: z
    .object({
      alertWaitMinutes: int(0, 1440),
      manualReminderHours: int(1, 168),
      helpEveryHours: int(1, 720),
      reviewQueueAlertHours: int(1, 168),
      catchupInstantDays: int(1, 60),
    })
    .strict(),
} satisfies { [K in keyof Settings]: z.ZodType<Settings[K]> };

export const SETTINGS_KEYS = Object.keys(SETTINGS_SCHEMAS) as (keyof Settings)[];

/** A change to one group: any of its fields, each checked; nothing else. */
export function settingsPatchSchema<K extends keyof Settings>(key: K) {
  return SETTINGS_SCHEMAS[key].partial();
}

/**
 * Stored values over the defaults, group by group. A group whose stored value fails its schema (an old row, a hand
 * edit) falls back to the defaults and is logged, rather than feeding a bad number to the scheduler.
 */
export async function getSettings(c: Queryable = db()): Promise<Settings> {
  const rows = await q<{ key: string; value: unknown }>(c, 'select key, value from settings');
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const r of rows) {
    if (!(SETTINGS_KEYS as string[]).includes(r.key)) continue;
    const key = r.key as keyof Settings;
    const merged = { ...DEFAULT_SETTINGS[key], ...(r.value as object) };
    const parsed = SETTINGS_SCHEMAS[key].safeParse(merged);
    if (parsed.success) (out as Record<keyof Settings, unknown>)[key] = parsed.data;
    else console.warn(`settings: stored "${key}" is invalid (${parsed.error.issues[0]?.message}); using defaults`);
  }
  return out;
}

export async function setSetting(c: Queryable, key: keyof Settings, value: object, userId: string | null) {
  await c.query(
    `insert into settings (key, value, updated_by, updated_at) values ($1, $2, $3, now())
     on conflict (key) do update set value = settings.value || excluded.value, updated_by = excluded.updated_by,
       updated_at = now()`,
    [key, JSON.stringify(value), userId],
  );
}
