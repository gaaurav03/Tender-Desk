import type { ReactNode } from 'react';
import { ButtonLink } from '@/components/ui-buttons';
import { EXAMPLE, SCORE_PARTS } from './example';

/**
 * The four steps of the landing page's story (D-030), as plain HTML. They are the page's content: the 3D scene
 * behind them only illustrates them, and without it they read as ordinary sections.
 */
export function StorySteps({ signedIn }: { signedIn: boolean }) {
  return (
    <>
      <Step id="watch" className="pt-24 lg:pt-20">
        <p className="landing-eyebrow">For bid teams at software companies</p>
        <h1 className="mt-3 text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] sm:text-[54px]">
          Find the government software tenders worth bidding on.
        </h1>
        <p className="landing-copy mt-5 max-w-[540px]">
          Tender Desk watches GeM and state portals, reads each tender&apos;s documents, scores how well it fits your
          company, and alerts your bid team on WhatsApp. Every fact shows the page and the words it came from.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          {signedIn ? (
            <ButtonLink href="/home" variant="brand" icon="home">
              Open the dashboard
            </ButtonLink>
          ) : (
            <>
              {/* The sign-in page offers what this deployment has switched on: Google, guest access, or both. */}
              <ButtonLink href="/login" variant="brand" icon="eye">
                Try the demo
              </ButtonLink>
              <ButtonLink href="#how-it-works">How it works</ButtonLink>
            </>
          )}
        </div>
        <p className="mt-4 text-[13px] text-[#8e95bd]">
          The demo runs on stand-in portals with sample tenders. Guests can read everything and change nothing.
        </p>
        <p className="landing-scroll mt-10 hidden items-center gap-2 font-mono text-[11.5px] uppercase tracking-[0.14em] text-[#8e95bd] lg:flex">
          <span className="landing-scroll-line" /> Scroll to open a tender
        </p>
      </Step>

      <Step id="read" eyebrow="02 · Read" title="Every fact comes with its page and its words.">
        <p className="landing-copy mt-4 max-w-[500px]">
          The documents are read page by page, scanned ones included. A value, deposit or deadline counts only when the
          quote is found on the page it names. Otherwise it stays &ldquo;not stated&rdquo;, never zero.
        </p>
        <figure className="landing-glass mt-7 max-w-[460px] p-5">
          <p className="font-mono text-[11.5px] uppercase tracking-[0.12em] text-[#f7c948]">
            Page {EXAMPLE.quotePage} · Financial terms
          </p>
          <blockquote className="mt-2 text-[15px] leading-relaxed text-white">&ldquo;{EXAMPLE.quote}&rdquo;</blockquote>
          <figcaption className="mt-3 flex items-center gap-2 border-t border-white/10 pt-3 text-[13.5px] text-[#b8bedf]">
            <span className="h-2 w-2 rounded-full bg-[#3ddc84]" /> Read as value:{' '}
            <b className="text-white">{EXAMPLE.value}</b>
          </figcaption>
        </figure>
      </Step>

      <Step id="score" eyebrow="03 · Score" title="A fit score out of 100, in plain arithmetic.">
        <p className="landing-copy mt-4 max-w-[500px]">
          AI reads the documents and must quote them. The score is worked out in code from your skills, turnover, states
          and value range, by rules your team can read and change.
        </p>
        <div className="landing-glass mt-7 max-w-[460px] p-5">
          <ul className="space-y-2.5">
            {SCORE_PARTS.map((part) => (
              <li key={part.label} className="grid grid-cols-[96px_1fr_52px] items-center gap-3 text-[13.5px]">
                <span className="text-[#c9cdea]">{part.label}</span>
                <span className="relative h-1.5 overflow-hidden rounded-full bg-white/10">
                  <span
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{ width: `${(part.points / part.max) * 100}%`, background: hex(part.color) }}
                  />
                </span>
                <span className="text-right font-mono text-white">
                  {part.points}/{part.max}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 flex items-baseline justify-between border-t border-white/10 pt-3">
            <span className="text-[13.5px] text-[#b8bedf]">Fit score</span>
            <span className="font-mono text-[15px] text-white">
              <b className="text-[24px]">{EXAMPLE.score}</b> / 100
            </span>
          </p>
        </div>
      </Step>

      <Step id="alert" wide>
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-14">
          <div className="min-w-0">
            <p className="landing-eyebrow">04 · Alert</p>
            <h2 className={TITLE}>Good matches reach your team on WhatsApp.</h2>
            <p className="landing-copy mt-4 max-w-[500px]">
              A tender above your threshold reaches the bid team with Interested and Skip buttons. Then it is followed
              until a person decides: new versions, the pre-bid meeting and the closing date.
            </p>
            {!signedIn && (
              <div className="mt-7">
                <ButtonLink href="/login" variant="brand" icon="eye">
                  Try the demo
                </ButtonLink>
              </div>
            )}
          </div>
          <AlertPreview />
        </div>
      </Step>
    </>
  );
}

const TITLE = 'mt-3 max-w-[560px] text-[28px] font-semibold leading-[1.1] tracking-[-0.025em] sm:text-[40px]';
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

function Step(props: {
  id: string;
  eyebrow?: string;
  title?: string;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { id, eyebrow, title, wide, className, children } = props;
  return (
    <div data-step={id} className={`story-step ${className ?? ''}`}>
      <div className="mx-auto w-full max-w-6xl px-5 sm:px-8">
        <div className={wide ? 'min-w-0' : 'min-w-0 lg:w-[46%]'}>
          {eyebrow && <p className="landing-eyebrow">{eyebrow}</p>}
          {title && <h2 className={TITLE}>{title}</h2>}
          {children}
        </div>
      </div>
    </div>
  );
}

/** An example alert, in the shape the bid team gets on WhatsApp. The tender is made up and says so. */
function AlertPreview() {
  const rows: [string, string][] = [
    ['Buyer', EXAMPLE.buyer],
    ['Value', `${EXAMPLE.value} (incl. GST)`],
    ['Deposit', '₹90,000'],
    ['Closes', '21 Aug 2026, 3:00 PM'],
    ['Eligibility', 'Likely eligible'],
  ];
  return (
    <figure className="landing-alert min-w-0">
      <div className="mx-auto max-w-[420px] rounded-[22px] border border-white/10 bg-[#e9e4da] p-3 text-ink shadow-[0_30px_80px_-20px_rgb(0_0_0/0.7)] sm:p-4">
        <div className="rounded-2xl rounded-tl-sm bg-surface p-4 text-[14px] leading-relaxed">
          <p className="font-semibold">New software tender · {EXAMPLE.score}/100</p>
          <p className="mt-1 text-ink-2">Development and maintenance of hospital management web application</p>
          <dl className="mt-3 space-y-0.5">
            {rows.map(([k, v]) => (
              <div key={k} className="flex flex-wrap gap-x-1.5">
                <dt className="font-semibold">{k}:</dt>
                <dd className="min-w-0 text-ink-2">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[12px] text-muted">On the dashboard, every figure shows the page it was read from.</p>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2" aria-hidden="true">
          {['Interested', 'Skip', 'Not relevant'].map((b) => (
            <span
              key={b}
              className="rounded-xl bg-surface px-2 py-2 text-center text-[13px] font-medium text-[#1f7a5c] shadow-[var(--shadow-card)]"
            >
              {b}
            </span>
          ))}
        </div>
      </div>
      <figcaption className="mt-3 text-center text-[12.5px] text-[#8e95bd]">
        An example alert. The tender is made up.
      </figcaption>
    </figure>
  );
}
