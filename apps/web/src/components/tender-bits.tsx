'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import {
  endedReason,
  formatINR,
  formatINRCompact,
  formatIST,
  formatTimeLeft,
  PORTAL_STATUS_LABEL,
  TEAM_STATUS_LABEL,
  WORK_TYPE_LABEL,
  type PortalStatus,
  type TeamStatus,
  type WorkType,
} from '@tf/domain';
import type { AlertLevel, Eligibility } from '@/lib/types';
import { Icon } from './icons';
import { Badge, cx, type Tone } from './ui';

/** Unknown is not zero: an empty value always reads "Not stated", never ₹0. */
export function NotStated({ children = 'Not stated' }: { children?: string }) {
  return <span className="text-faint italic">{children}</span>;
}

export function Money({ paise, compact }: { paise: number | null | undefined; compact?: boolean }) {
  if (paise === null || paise === undefined) return <NotStated />;
  if (paise === 0) return <span className="num">Not required</span>;
  return (
    <span className="num" title={formatINR(paise)}>
      {compact ? formatINRCompact(paise) : formatINR(paise)}
    </span>
  );
}

export function DateIST({ at, timeStated = true }: { at: string | null | undefined; timeStated?: boolean }) {
  if (!at) return <NotStated />;
  return <span className="num">{formatIST(at, timeStated)}</span>;
}

/** Re-renders every 30 s so countdowns stay honest. */
export function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * U-05: the countdown, or what ended the tender. A tender the portal has awarded, cancelled or put under evaluation
 * shows that in grey, never a red countdown, even when its closing date is still ahead.
 */
export function TimeLeft({
  at,
  className,
  portalStatus,
}: {
  at: string | null;
  className?: string;
  portalStatus?: string | null;
}) {
  const now = useNow();
  const ended = endedReason({ closingAt: at, portalStatus }, now);
  if (ended && ended !== 'closed')
    return (
      <span className={cx('font-medium text-faint', className)}>{PORTAL_STATUS_LABEL[ended as PortalStatus]}</span>
    );
  if (!at) return <NotStated>No closing date</NotStated>;
  const ms = new Date(at).getTime() - now.getTime();
  const tone =
    ms <= 0 ? 'text-faint' : ms < 2 * 86_400_000 ? 'text-bad' : ms < 5 * 86_400_000 ? 'text-warn' : 'text-ink-2';
  return <span className={cx('num font-medium', tone, className)}>{formatTimeLeft(at, now)}</span>;
}

/** Closing time with the countdown beneath it. Date-only values show "time not stated". */
export function Closing({
  at,
  timeStated,
  conflict,
  compact,
  portalStatus,
}: {
  at: string | null;
  timeStated: boolean;
  conflict?: boolean;
  compact?: boolean;
  portalStatus?: string | null;
}) {
  if (!at) return <NotStated>No closing date</NotStated>;
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <TimeLeft at={at} portalStatus={portalStatus} />
        {conflict && (
          <Badge tone="warn" title="Two official sources disagree; reminders use the earlier date">
            Conflict
          </Badge>
        )}
      </div>
      {!compact && <div className="num text-[12px] text-muted">{formatIST(at, timeStated)}</div>}
    </div>
  );
}

const LEVEL_TONE: Record<AlertLevel, { ring: string; text: string; bg: string }> = {
  instant: { ring: '#137447', text: 'text-ok', bg: 'bg-ok-soft' },
  closing_soon: { ring: '#b42318', text: 'text-bad', bg: 'bg-bad-soft' },
  digest: { ring: '#9a5a06', text: 'text-warn', bg: 'bg-warn-soft' },
  dashboard: { ring: '#9b9990', text: 'text-muted', bg: 'bg-sunken' },
};

/** Score out of 100 as a ring. Not-software tenders have no score, and say so. */
export function ScoreRing({
  score,
  level,
  size = 40,
  ended,
}: {
  score: number | null;
  level: AlertLevel | null;
  size?: number;
  /** U-05: an ended tender keeps its score but loses the alert colour. */
  ended?: boolean;
}) {
  if (score === null) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-[11px] text-faint"
        style={{ width: size, height: size }}
        title="Not scored"
      >
        —
      </span>
    );
  }
  const t = LEVEL_TONE[ended ? 'dashboard' : (level ?? 'dashboard')];
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      title={`Score ${score} of 100`}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#ecebe6" strokeWidth="3" />
        {/* D-031: the ring fills to the score when it first shows. */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={t.ring}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - score / 100)}
          className="ring-fill"
          style={{ '--ring-c': c } as CSSProperties}
        />
      </svg>
      <span className={cx('num absolute font-semibold', t.text)} style={{ fontSize: size * 0.33 }}>
        {score}
      </span>
      <span className="sr-only">Score {score} of 100</span>
    </span>
  );
}

export const ALERT_LABEL: Record<AlertLevel, string> = {
  instant: 'Instant alert',
  closing_soon: 'Closing soon',
  digest: 'Digest',
  dashboard: 'Dashboard only',
};
/** The alert level; hidden once the tender has ended, when an "Instant alert" or "Closing soon" label misleads (U-05). */
export function AlertBadge({ level, ended }: { level: AlertLevel | null; ended?: boolean }) {
  if (!level || ended) return null;
  const tone: Tone =
    level === 'instant' ? 'ok' : level === 'closing_soon' ? 'bad' : level === 'digest' ? 'warn' : 'neutral';
  return (
    <Badge tone={tone} dot>
      {ALERT_LABEL[level]}
    </Badge>
  );
}

const TEAM_TONE: Record<TeamStatus, Tone> = {
  new: 'brand',
  reviewing: 'brand',
  interested: 'violet',
  preparing: 'violet',
  ready_for_approval: 'warn',
  approved: 'ok',
  submitted: 'ok',
  won: 'ok',
  lost: 'neutral',
  skipped: 'neutral',
  missed: 'bad',
};
export function TeamStatusBadge({ status }: { status: TeamStatus }) {
  return (
    <Badge tone={TEAM_TONE[status]} dot>
      {TEAM_STATUS_LABEL[status]}
    </Badge>
  );
}

export function PortalStatusBadge({ status }: { status: PortalStatus }) {
  const tone: Tone =
    status === 'open'
      ? 'ok'
      : status === 'upcoming'
        ? 'brand'
        : status === 'cancelled'
          ? 'bad'
          : status === 'unknown'
            ? 'warn'
            : 'neutral';
  return <Badge tone={tone}>Portal: {PORTAL_STATUS_LABEL[status]}</Badge>;
}

export const ELIGIBILITY_LABEL: Record<Eligibility, string> = {
  pass: 'Appears eligible',
  pass_relaxation: 'Eligible via relaxation',
  fail: 'Appears not eligible',
  unknown: 'Needs checking',
};
export function EligibilityBadge({ value, short }: { value: Eligibility | null; short?: boolean }) {
  if (!value) return <NotStated>Not assessed</NotStated>;
  const tone: Tone = value === 'pass' ? 'ok' : value === 'pass_relaxation' ? 'ok' : value === 'fail' ? 'bad' : 'warn';
  const shortLabel = { pass: 'Eligible', pass_relaxation: 'Via relaxation', fail: 'Not eligible', unknown: 'Check' }[
    value
  ];
  return (
    <Badge tone={tone}>
      <Icon name={value === 'fail' ? 'x' : value === 'unknown' ? 'info' : 'check'} size={12} />
      {short ? shortLabel : ELIGIBILITY_LABEL[value]}
    </Badge>
  );
}

export function WorkTypeTag({ type }: { type: WorkType | null }) {
  if (!type) return <NotStated>Not classified</NotStated>;
  const rejected = ['hardware', 'licence_resale', 'other_services'].includes(type);
  return (
    <span
      className={cx(
        'text-[12.5px]',
        rejected ? 'text-faint line-through decoration-line-strong' : type === 'unsure' ? 'text-warn' : 'text-ink-2',
      )}
    >
      {WORK_TYPE_LABEL[type]}
    </span>
  );
}

export function SourceTag({ sources }: { sources: string | null }) {
  if (!sources) return null;
  return (
    <span className="inline-flex gap-1">
      {sources.split(',').map((s) => (
        <span key={s} className="rounded bg-sunken px-1.5 py-px font-mono text-[11px] uppercase text-muted">
          {s}
        </span>
      ))}
    </span>
  );
}

/** Text with the evidence quote highlighted (whitespace-insensitive match). */
export function Highlighted({ text, quote }: { text: string; quote: string | null }) {
  if (!quote) return <>{text}</>;
  const norm = (s: string) => s.replace(/\s+/g, ' ').toLowerCase();
  const flat = text.replace(/\s+/g, ' ');
  const i = norm(flat).indexOf(norm(quote).trim());
  if (i < 0) return <>{flat}</>;
  const q = quote.replace(/\s+/g, ' ').trim();
  return (
    <>
      {flat.slice(0, i)}
      <mark className="evidence" id="evidence-mark">
        {flat.slice(i, i + q.length)}
      </mark>
      {flat.slice(i + q.length)}
    </>
  );
}

/** U-05: whether a tender takes no more bids: the portal says so, or its closing time has passed. */
export function isEnded(t: { closing_at: string | null; portal_status?: string | null }, now = new Date()): boolean {
  return endedReason({ closingAt: t.closing_at, portalStatus: t.portal_status }, now) !== null;
}
