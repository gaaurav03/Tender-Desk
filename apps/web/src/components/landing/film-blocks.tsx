import type { ReactNode } from 'react';
import { RESTS, type Step } from '@/lib/motion';
import { EXAMPLE, SCORE_PARTS } from './example';
import { FilmDashboard } from './film-dashboard';

/**
 * The four text blocks of the landing page's film (D-031), as plain HTML. They are the page's content: the fibres
 * behind them only act them out, and without the film they read as ordinary sections.
 */
export function FilmBlocks({ signedIn }: { signedIn: boolean }) {
  return (
    <>
      <Block step="watch" eyebrow="For bid teams at software companies">
        <h1 className="film-h1">
          <Words text="Find the government software tenders worth bidding on." />
        </h1>
        <p className="film-copy mt-6 max-w-[520px]">
          Tender Desk watches GeM and state portals, reads each tender&apos;s documents, scores how well it fits your
          company, and alerts your bid team on WhatsApp. Every fact shows the page and the words it came from.
        </p>
        <div className="mt-9 flex flex-wrap items-center gap-3">
          {signedIn ? (
            <a href="/home" className="film-pill film-pill-light">
              Open the dashboard <span className="film-pill-disc">→</span>
            </a>
          ) : (
            <>
              {/* The sign-in page offers what this deployment has switched on: Google, guest access, or both. */}
              <a href="/login" className="film-pill film-pill-light">
                Try the demo <span className="film-pill-disc">→</span>
              </a>
              <a href="#how-it-works" className="film-pill film-pill-dark">
                How it works
              </a>
            </>
          )}
        </div>
        <p className="mt-5 max-w-[460px] text-[13px] leading-relaxed text-white/45">
          The demo runs on stand-in portals with sample tenders. Guests can read everything and change nothing.
        </p>
        <p className="film-scroll" aria-hidden="true">
          <span className="film-scroll-line" /> Scroll to open a tender
        </p>
      </Block>

      <Block step="read" eyebrow="02 · Read">
        <h2 className="film-h2">
          <Words text="Every fact comes with its page and its words." />
        </h2>
        <p className="film-copy mt-5 max-w-[480px]">
          The documents are read page by page, scanned ones included. A value, deposit or deadline counts only when the
          quote is found on the page it names. Otherwise it stays &ldquo;not stated&rdquo;, never zero.
        </p>
        <figure className="film-glass film-rise mt-8 max-w-[440px] p-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#ffd89a]">
            Page {EXAMPLE.quotePage} · Financial terms
          </p>
          <blockquote className="mt-2.5 text-[15px] leading-relaxed text-white">
            &ldquo;The estimated value of the bid is <mark className="film-mark">Rs. 45,00,000</mark> (inclusive of
            GST).&rdquo;
          </blockquote>
          <figcaption className="mt-4 flex items-center gap-2 border-t border-white/10 pt-3 text-[13px] text-white/60">
            <span className="h-1.5 w-1.5 rounded-full bg-[#3ddc84] shadow-[0_0_10px_#3ddc84]" /> Read as value:{' '}
            <b className="font-medium text-white">{EXAMPLE.value}</b>
          </figcaption>
        </figure>
      </Block>

      <Block step="score" eyebrow="03 · Score" centred>
        <h2 className="film-h2 mx-auto">
          <Words text="A fit score out of 100, in plain arithmetic." />
        </h2>
        <p className="film-copy mx-auto mt-4 max-w-[560px]">
          AI reads the documents and must quote them. The score is worked out in code from your skills, turnover, states
          and value range, by rules your team can read and change.
        </p>
        <div className="film-glass film-rise mx-auto mt-7 flex max-w-[760px] flex-col items-stretch gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
          <ul className="grid flex-1 grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-6">
            {SCORE_PARTS.map((part) => (
              <li key={part.label} className="min-w-0 text-left">
                <span className="block truncate text-[11.5px] text-white/55">{part.label}</span>
                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-white/10">
                  <span
                    className="film-bar block h-full rounded-full"
                    style={{ width: `${(part.points / part.max) * 100}%`, background: hex(part.color) }}
                  />
                </span>
                <span className="mt-1 block font-mono text-[12px] text-white/85">
                  {part.points}/{part.max}
                </span>
              </li>
            ))}
          </ul>
          <p className="flex items-baseline justify-between gap-2 border-t border-white/10 pt-3 sm:block sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5 sm:text-right">
            <span className="block text-[11.5px] text-white/55">Fit score</span>
            <span className="font-mono text-white">
              <b className="text-[30px] font-medium leading-none">{EXAMPLE.score}</b>
              <span className="text-white/50"> / 100</span>
            </span>
          </p>
        </div>
      </Block>

      <Block step="alert" eyebrow="04 · Alert" centred wide>
        <h2 className="film-h2 mx-auto">
          <Words text="Good matches reach your team on WhatsApp." />
        </h2>
        <p className="film-copy film-alert-copy mx-auto mt-3 max-w-[600px]">
          A tender above your threshold reaches the bid team with Interested and Skip buttons, then it is followed until
          a person decides.
        </p>
        <FilmDashboard signedIn={signedIn} />
      </Block>
    </>
  );
}

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

function Block(props: { step: Step; eyebrow: string; centred?: boolean; wide?: boolean; children: ReactNode }) {
  const { step, eyebrow, centred, wide, children } = props;
  return (
    <div
      data-step={step}
      data-rest={RESTS[step]}
      className={`film-block film-block-${step} ${centred ? 'film-centred' : ''}`}
    >
      <div className={`film-inner ${wide ? 'film-inner-wide' : ''}`}>
        <p className="film-eyebrow">
          <span className="sr-only">{eyebrow}</span>
          <span aria-hidden="true" data-text={eyebrow.toUpperCase()}>
            {eyebrow.toUpperCase()}
          </span>
        </p>
        {children}
      </div>
    </div>
  );
}

/** A heading split into words that slide up one after another when its block comes on. It reads as one line. */
function Words({ text }: { text: string }) {
  const words = text.split(' ');
  return words.map((w, i) => (
    <span key={i}>
      <span className="film-w">
        <span style={{ transitionDelay: `${i * 45}ms` }}>{w}</span>
      </span>
      {i < words.length - 1 ? ' ' : null}
    </span>
  ));
}
