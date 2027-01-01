'use client';

import { type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { Icon, type IconName } from './icons';
import { cx, Skeleton } from './ui-base';
import { Button } from './ui-buttons';

// ---------- Badges ----------

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'brand' | 'violet' | 'ink';

const TONE: Record<Tone, string> = {
  neutral: 'bg-sunken text-ink-2 ring-line',
  ok: 'bg-ok-soft text-ok ring-[#c6e6d3]',
  warn: 'bg-warn-soft text-warn ring-[#f1dcb2]',
  bad: 'bg-bad-soft text-bad ring-[#f3cbc6]',
  brand: 'bg-brand-soft text-brand-ink ring-[#d5dcf7]',
  violet: 'bg-violet-soft text-violet ring-[#e0d5f5]',
  ink: 'bg-ink text-white ring-ink',
};

const DOT: Record<Tone, string> = {
  neutral: 'bg-faint',
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
  brand: 'bg-brand',
  violet: 'bg-violet',
  ink: 'bg-white',
};

export function Badge({
  tone = 'neutral',
  children,
  dot,
  className,
  title,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 text-[12px] font-medium ring-1 ring-inset',
        TONE[tone],
        className,
      )}
    >
      {dot && <span className={cx('h-1.5 w-1.5 rounded-full', DOT[tone])} aria-hidden="true" />}
      {children}
    </span>
  );
}

export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-line" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4">
          <Skeleton className="h-9 w-9 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
          <Skeleton className="hidden h-6 w-20 sm:block" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon = 'inbox',
  title,
  children,
  action,
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="empty-chip mb-4">
        <div className="icon-chip relative h-11 w-11 rounded-xl">
          <Icon name={icon} size={19} />
        </div>
      </div>
      <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-[13px] text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  compact,
}: {
  error: ApiError | Error;
  onRetry?: () => void;
  compact?: boolean;
}) {
  const reqId = error instanceof ApiError ? error.requestId : null;
  return (
    <div
      role="alert"
      className={cx(
        'flex items-start gap-3 rounded-lg border border-[#f3cbc6] bg-bad-soft text-bad',
        compact ? 'p-3' : 'm-4 p-4',
      )}
    >
      <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 text-[13px]">
        <p className="font-medium">{error.message}</p>
        {reqId && <p className="mt-0.5 font-mono text-[11px] opacity-70">Request {reqId.slice(0, 8)}</p>}
      </div>
      {onRetry && (
        <Button size="sm" variant="danger" icon="refresh" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function Notice({
  tone = 'brand',
  icon = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: 'brand' | 'warn' | 'bad' | 'ok' | 'neutral';
  icon?: IconName;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const t = {
    brand: 'border-[#d5dcf7] bg-brand-soft text-brand-ink',
    warn: 'border-[#f1dcb2] bg-warn-soft text-warn',
    bad: 'border-[#f3cbc6] bg-bad-soft text-bad',
    ok: 'border-[#c6e6d3] bg-ok-soft text-ok',
    neutral: 'border-line bg-sunken text-ink-2',
  }[tone];
  return (
    <div
      className={cx('flex items-start gap-3 rounded-lg border px-3.5 py-3 text-[13px]', t, className)}
      role={tone === 'bad' ? 'alert' : undefined}
    >
      <Icon name={icon} size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx(title ? 'mt-0.5' : '', 'opacity-90')}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
