'use client';

import Link from 'next/link';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { cx, Spinner } from './ui-base';

// ---------- Button ----------

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'brand';

const VARIANT: Record<Variant, string> = {
  primary:
    'bg-[image:linear-gradient(180deg,var(--color-navy-2),var(--color-navy))] text-white hover:brightness-125 shadow-[0_1px_0_rgb(255_255_255/0.12)_inset,0_8px_18px_-8px_rgb(17_21_58/0.8)]',
  brand:
    'bg-[image:var(--gradient-brand)] text-white hover:brightness-110 shadow-[0_1px_0_rgb(255_255_255/0.18)_inset,0_8px_20px_-8px_rgb(46_71_201/0.7)]',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-sunken hover:border-[#c8c6bd]',
  ghost: 'text-ink-2 hover:bg-sunken hover:text-ink',
  danger: 'bg-surface text-bad border border-[#efc7c2] hover:bg-bad-soft',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md';
  icon?: IconName;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium select-none',
        'transition-[color,background-color,border-color,filter,transform] duration-100 active:translate-y-px',
        'disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9 px-3.5 text-sm',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner /> : icon ? <Icon name={icon} size={size === 'sm' ? 14 : 15} /> : null}
      {children}
    </button>
  );
});

export function ButtonLink({
  href,
  variant = 'secondary',
  size = 'md',
  icon,
  children,
  className,
}: {
  href: string;
  variant?: Variant;
  size?: 'sm' | 'md';
  icon?: IconName;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium',
        'transition-[color,background-color,border-color,filter,transform] duration-100 active:translate-y-px',
        size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-9 px-3.5 text-sm',
        VARIANT[variant],
        className,
      )}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 14 : 15} />}
      {children}
    </Link>
  );
}
