import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand';
import { Icon, type IconName } from '@/components/icons';
import { ButtonLink } from '@/components/ui-buttons';

export const metadata: Metadata = {
  title: { absolute: 'Tender Desk: government software tenders worth bidding on' },
  description:
    'Watches GeM and state portals, reads tender documents with the page and quote for every fact, scores fit out of 100 and alerts the bid team on WhatsApp.',
};

/**
 * U-01: the public landing page. It says what the tool does and how, then sends people to sign in or look around as
 * a guest. Static text only: no data, so nothing personal (CLAUDE.md, public routes).
 */
export default async function Landing() {
  const signedIn = (await cookies()).has('tf_session');
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Logo />
        <ButtonLink href={signedIn ? '/home' : '/login'} size="sm">
          {signedIn ? 'Open the dashboard' : 'Sign in'}
        </ButtonLink>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-8 sm:px-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-14 lg:pb-24 lg:pt-14">
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-brand">
              For bid teams at software companies
            </p>
            <h1 className="mt-3 text-[34px] font-semibold leading-[1.1] tracking-[-0.025em] sm:text-[46px]">
              Find the government software tenders worth bidding on.
            </h1>
            <p className="mt-5 max-w-[560px] text-[16px] leading-relaxed text-ink-2 sm:text-[17px]">
              Tender Desk watches GeM and state portals, reads each tender&apos;s documents, scores how well it fits
              your company, and alerts your bid team on WhatsApp. Every fact shows the page and the words it came from.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {signedIn ? (
                <ButtonLink href="/home" variant="primary" icon="home">
                  Open the dashboard
                </ButtonLink>
              ) : (
                <>
                  {/* The sign-in page offers what this deployment has switched on: Google, guest access, or both. */}
                  <ButtonLink href="/login" variant="primary" icon="eye">
                    Try the demo
                  </ButtonLink>
                  <ButtonLink href="#how-it-works">How it works</ButtonLink>
                </>
              )}
            </div>
            <p className="mt-4 text-[13px] text-muted">
              The demo runs on stand-in portals with sample tenders. Guests can read everything and change nothing.
            </p>
          </div>
          <AlertPreview />
        </section>

        <section className="border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-20">
            <h2 id="how-it-works" className="scroll-mt-6 text-[24px] font-semibold tracking-[-0.015em] sm:text-[28px]">
              How it works
            </h2>
            <ol className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <Step n={1} icon="pulse" title="Watch">
                Checks GeM every few minutes and state portals on their own schedule, and picks out software work from
                the rest.
              </Step>
              <Step n={2} icon="quote" title="Read">
                Reads the bid documents, scanned pages included. A value, deposit or deadline counts only with the page
                and quote it came from.
              </Step>
              <Step n={3} icon="target" title="Score">
                Works out a fit score out of 100 from your skills, turnover, states and value range, by rules your team
                can read and change.
              </Step>
              <Step n={4} icon="bell" title="Alert and track">
                Sends the good matches to WhatsApp with Interested and Skip buttons, then follows each tender until a
                person decides.
              </Step>
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-20">
          <h2 className="text-[24px] font-semibold tracking-[-0.015em] sm:text-[28px]">What it will not do</h2>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2">
            <Promise icon="shield" title="It never submits a bid">
              It finds, reads and reminds. A person approves and submits on the portal, every time.
            </Promise>
            <Promise icon="alert" title="It never guesses a number">
              A value it cannot find stays &ldquo;not stated&rdquo;. Unknown is never counted as zero.
            </Promise>
            <Promise icon="sparkle" title="AI never decides the score">
              AI reads documents and must quote them. The score is plain arithmetic in code.
            </Promise>
            <Promise icon="lock" title="It never forces its way into a portal">
              A portal is read only after its terms allow it, and a captcha is never solved or bypassed.
            </Promise>
          </ul>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-8 text-[13px] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>Check the official portal before acting. Dates and conditions can change.</p>
          <a
            href="https://github.com/gaaurav03/Tender-Desk"
            className="font-medium text-ink-2 underline-offset-2 hover:underline"
            rel="noopener noreferrer"
          >
            Source code on GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}

function Step({ n, icon, title, children }: { n: number; icon: IconName; title: string; children: ReactNode }) {
  return (
    <li className="rounded-[var(--radius-card)] border border-line bg-canvas p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink text-white">
          <Icon name={icon} size={15} />
        </span>
        <span className="font-mono text-[12px] text-faint">0{n}</span>
      </div>
      <h3 className="mt-4 text-[16px] font-semibold">{title}</h3>
      <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">{children}</p>
    </li>
  );
}

function Promise({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3.5 rounded-[var(--radius-card)] border border-line bg-surface p-5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas">
        <Icon name={icon} size={15} />
      </span>
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        <p className="mt-1 text-[14px] leading-relaxed text-ink-2">{children}</p>
      </div>
    </li>
  );
}

/** An example alert, in the shape the bid team gets on WhatsApp. The tender is made up and says so. */
function AlertPreview() {
  const rows: [string, string][] = [
    ['Buyer', 'Directorate of Health Services'],
    ['Value', '₹45,00,000 (incl. GST)'],
    ['Deposit', '₹90,000'],
    ['Closes', '21 Aug 2026, 3:00 PM'],
    ['Eligibility', 'Likely eligible'],
  ];
  return (
    <figure className="min-w-0">
      <div className="mx-auto max-w-[420px] rounded-[20px] border border-line bg-[#e9e4da] p-3 shadow-[var(--shadow-pop)] sm:p-4">
        <div className="rounded-2xl rounded-tl-sm bg-surface p-4 text-[14px] leading-relaxed">
          <p className="font-semibold">New software tender · 82/100</p>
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
      <figcaption className="mt-3 text-center text-[12.5px] text-muted">
        An example alert. The tender is made up.
      </figcaption>
    </figure>
  );
}
