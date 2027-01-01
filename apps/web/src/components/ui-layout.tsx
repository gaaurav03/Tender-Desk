'use client';

import Link from 'next/link';
import { type ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { cx, useCountUp } from './ui-base';

// ---------- Surfaces ----------

export function Card({
  children,
  className,
  as: As = 'section',
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}) {
  return <As className={cx('card-surface rounded-[var(--radius-card)] border border-line', className)}>{children}</As>;
}

export function CardHeader({
  title,
  description,
  actions,
  icon,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          {icon && (
            <span className="icon-chip h-6 w-6">
              <Icon name={icon} size={13} />
            </span>
          )}
          {title}
        </h2>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <div className="page-eyebrow mb-1.5 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-muted">
            {eyebrow}
          </div>
        )}
        <h1 className="text-[23px] font-semibold tracking-[-0.02em] text-ink sm:text-[27px]">{title}</h1>
        <span className="page-title-line" aria-hidden="true" />
        {description && <p className="mt-2.5 max-w-2xl text-[13.5px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// ---------- Misc ----------

export function Stat({
  label,
  value,
  sub,
  href,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  href?: string;
  tone?: 'bad' | 'warn';
}) {
  const inner = (
    <>
      <div className="text-[12.5px] font-medium text-muted">{label}</div>
      <div
        className={cx(
          'num mt-1 text-[26px] font-semibold leading-none tracking-[-0.02em]',
          tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-ink',
        )}
      >
        {typeof value === 'number' ? <CountUp to={value} /> : value}
      </div>
      {sub && <div className="mt-1.5 text-[12px] text-faint">{sub}</div>}
    </>
  );
  const cls =
    'card-surface stat-tile group block rounded-[var(--radius-card)] border border-line p-4 transition-[border-color,box-shadow,transform] duration-200';
  return href ? (
    <Link
      href={href}
      className={cx(cls, 'hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[var(--shadow-lift)]')}
    >
      {inner}
      <span className="sr-only">Open filtered list</span>
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/** A number that counts up to its value when it first shows, and moves to a new value when it changes. */
function CountUp({ to }: { to: number }) {
  return <>{useCountUp(to)}</>;
}

export function DefinitionList({
  items,
  cols = 2,
}: {
  items: { label: string; value: ReactNode; wide?: boolean }[];
  cols?: 2 | 3;
}) {
  return (
    <dl className={cx('grid gap-x-6 gap-y-3.5', cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
      {items.map((i) => (
        <div key={i.label} className={cx('min-w-0', i.wide && 'sm:col-span-full')}>
          <dt className="text-[12px] font-medium text-muted">{i.label}</dt>
          <dd className="mt-0.5 break-words text-[13.5px] text-ink">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
