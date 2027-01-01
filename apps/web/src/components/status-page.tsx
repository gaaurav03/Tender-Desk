import type { ReactNode } from 'react';
import { Logo } from './brand';

/**
 * A whole page for "not found" and "something went wrong": the logo, a plain sentence, and a way on. Phase 9b gives
 * it the landing page's dark room and a small stack of pages drawn in CSS 3D (no script, so it works even when the
 * app around it has failed).
 */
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
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#0a0d1f] px-5 py-12 text-white">
      <div aria-hidden="true" className="landing-backdrop absolute inset-0" />
      <div className="relative grid w-full max-w-[880px] items-center gap-12 md:grid-cols-[minmax(0,1fr)_240px]">
        <div className="min-w-0">
          <Logo className="mb-10 [&>span:first-child]:ring-1 [&>span:first-child]:ring-white/25" />
          <p className="landing-eyebrow">{code}</p>
          <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.02em] sm:text-[34px]">{title}</h1>
          <div className="mt-3 max-w-[480px] text-[15px] leading-relaxed text-[#b8bedf]">{children}</div>
          <div className="mt-8 flex flex-wrap gap-2.5">{actions}</div>
          {reference && (
            <p className="mt-8 max-w-[480px] border-t border-white/10 pt-4 text-[12.5px] text-[#8e95bd]">
              If this keeps happening, send this reference to your admin:{' '}
              <span className="select-all font-mono text-white">{reference}</span>
            </p>
          )}
        </div>
        <PaperStack code={code} />
      </div>
    </main>
  );
}

/** Three sheets floating in perspective; the front one carries the code. Decoration only. */
function PaperStack({ code }: { code: string }) {
  return (
    <div aria-hidden="true" className="paper-stack mx-auto hidden h-[300px] w-[214px] md:block">
      <div className="paper-stack-inner">
        <div className="paper paper-back" />
        <div className="paper paper-mid" />
        <div className="paper paper-front">
          <span className="paper-lines" />
          <span className="paper-code">{code}</span>
          <span className="paper-mark" />
        </div>
      </div>
    </div>
  );
}
