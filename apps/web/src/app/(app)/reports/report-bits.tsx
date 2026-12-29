'use client';

export type Outcome = 'correct_alert' | 'false_alert' | 'missed' | 'correct_reject' | 'in_review';

interface Cause {
  key: string;
  kind: string;
  label: string;
  wrong: number;
  right: number;
  suggestion: string;
  examples: { tenderId: string; title: string; reason: string | null; outcome: Outcome }[];
}

export interface Reports {
  days: number;
  feedback: {
    days: number;
    counts: Record<Outcome, number> & { total: number };
    instantPrecision: number | null;
    instantWithFeedback: number;
    causes: Cause[];
    workTypeCorrections: { from: string; to: string; count: number }[];
  };
  sources: {
    sourceId: string;
    name: string;
    status: string;
    listings: number;
    software: number;
    surfaced: number;
    interested: number;
    submitted: number;
    won: number;
  }[];
  skips: { reason: string; count: number }[];
  results: { byStatus: Record<string, number>; won: number; lost: number; submitted: number; winRate: number | null };
  accuracy: {
    week: string;
    alerts: number;
    withFeedback: number;
    relevant: number;
    precision: number | null;
    reviewItems: number;
    missedAdded: number;
  }[];
}

export const PRECISION_TARGET = 0.8;

// PRD §1: at least 80% of instant alerts are marked relevant

export const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);

export const weekLabel = (iso: string) =>
  new Date(`${iso}T00:00:00+05:30`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });

// ---------- shared pieces ----------

/** One ratio against its whole on a same-hue track, with an optional target tick. The figure is printed beside it. */
export function Meter({ value, max, target, label }: { value: number; max: number; target?: number; label: string }) {
  const share = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className="relative h-2 w-full rounded-full bg-brand-soft" role="img" aria-label={label} title={label}>
      <div className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${share * 100}%` }} />
      {target !== undefined && (
        <div
          className="absolute -inset-y-1 w-0.5 rounded bg-ink-2"
          style={{ left: `calc(${target * 100}% - 1px)` }}
          aria-hidden
        />
      )}
    </div>
  );
}

/** Ranked horizontal bars, one hue, largest first, each with its name and figure. */
export function RankedBars({ rows, unit }: { rows: { label: string; value: number }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li
          key={r.label}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[180px_minmax(0,1fr)_40px]"
        >
          <span className="truncate text-[13px] text-ink-2" title={r.label}>
            {r.label}
          </span>
          <span className="text-right text-[13px] font-medium tabular-nums text-ink sm:order-last">{r.value}</span>
          <div className="col-span-2 sm:col-span-1">
            <div
              className="h-2.5 rounded-r bg-brand"
              style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }}
              title={`${r.label}: ${r.value} ${unit}`}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---------- feedback review ----------

export const OUTCOME_LABEL: Record<Outcome, string> = {
  correct_alert: 'Right alert',
  false_alert: 'False alert',
  missed: 'Relevant, but rejected',
  correct_reject: 'Right rejection',
  in_review: 'Still in review',
};
