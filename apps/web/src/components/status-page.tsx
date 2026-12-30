import type { ReactNode } from 'react';
import { Logo } from './brand';

/** A whole page for "not found" and "something went wrong": the logo, a plain sentence, and a way on. */
export function StatusPage({
  code,
  title,
  children,
  actions,
  reference,
}: {
  code: string;
  title: string;
  children: ReactNode;
  actions: ReactNode;
  /** Shown so a person can quote it to the admin; the server log carries the same value. */
  reference?: string | null;
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-5 py-12">
      <div className="w-full max-w-[460px]">
        <Logo className="mb-10" />
        <p className="font-mono text-[12px] font-medium uppercase tracking-[0.08em] text-faint">{code}</p>
        <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.015em] text-ink">{title}</h1>
        <div className="mt-2 text-[14.5px] leading-relaxed text-muted">{children}</div>
        <div className="mt-7 flex flex-wrap gap-2.5">{actions}</div>
        {reference && (
          <p className="mt-8 border-t border-line pt-4 text-[12.5px] text-muted">
            If this keeps happening, send this reference to your admin:{' '}
            <span className="select-all font-mono text-ink-2">{reference}</span>
          </p>
        )}
      </div>
    </main>
  );
}
