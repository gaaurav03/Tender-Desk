'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={cx('animate-spin', className)}
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line-strong bg-surface px-1 font-mono text-[11px] text-muted shadow-[0_1px_0_var(--color-line-strong)]">
      {children}
    </kbd>
  );
}

/**
 * D-031: a whole number that runs up to `to` over 0.7 s when it first appears, and from the old value to the new one
 * when it changes. With reduced motion it shows the value at once. Server rendering shows the value itself.
 */
export function useCountUp(to: number): number {
  const [shown, setShown] = useState(to);
  const from = useRef(0);
  useEffect(() => {
    if (!Number.isFinite(to) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      from.current = to;
      setShown(to);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700);
      const eased = 1 - (1 - t) ** 3;
      setShown(Math.round(a + (to - a) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = to;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      from.current = to;
    };
  }, [to]);
  return shown;
}

// ---------- States ----------

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton h-4', className)} aria-hidden="true" />;
}

export function Avatar({ name, size = 24 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const hue = [...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 6;
  const bg = ['#e8ecfb', '#e7f4ec', '#fcf2df', '#f2edfb', '#fcebe9', '#e9f1f4'][hue];
  const fg = ['#2238a8', '#137447', '#9a5a06', '#6d3fc0', '#b42318', '#245a6b'][hue];
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: size * 0.4 }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
