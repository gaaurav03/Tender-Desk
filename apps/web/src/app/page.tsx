import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand';
import { Icon, type IconName } from '@/components/icons';
import { Film } from '@/components/landing/film';
import { FilmBlocks } from '@/components/landing/film-blocks';

export const metadata: Metadata = {
  title: { absolute: 'Tender Desk: government software tenders worth bidding on' },
  description:
    'Watches GeM and state portals, reads tender documents with the page and quote for every fact, scores fit out of 100 and alerts the bid team on WhatsApp.',
};

/**
 * U-01: the public landing page. It says what the tool does and how, then sends people to sign in or look around as
 * a guest. Static text only: no data, so nothing personal (CLAUDE.md, public routes). D-031: the top of the page is
 * a scroll-driven film of light fibres; the sections after it are plain HTML that fade in as they arrive.
 */
export default async function Landing() {
  const signedIn = (await cookies()).has('tf_session');
  return (
    <div className="landing min-h-dvh text-white">
      <header className="landing-nav">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Logo className="[&>span:first-child]:ring-1 [&>span:first-child]:ring-white/25" />
          <nav className="flex items-center gap-1 sm:gap-6">
            <a href="#how-it-works" className="landing-nav-link hidden sm:block">
              How it works
            </a>
            <a href="#promises" className="landing-nav-link hidden sm:block">
              What it will not do
            </a>
            <a href={signedIn ? '/home' : '/login'} className="film-pill film-pill-dark film-pill-sm">
              {signedIn ? 'Open the dashboard' : 'Sign in'}
            </a>
          </nav>
        </div>
      </header>

      <main>
        <Film>
          <FilmBlocks signedIn={signedIn} />
        </Film>

        <section className="landing-section">
          <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8 lg:py-28">
            <p className="film-eyebrow reveal">How it works</p>
            <h2 id="how-it-works" className="landing-title reveal scroll-mt-24">
              From a portal listing to a decision, in four steps.
            </h2>
            <ol className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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

        <section className="landing-section">
          <div className="mx-auto max-w-[1200px] px-5 pb-24 sm:px-8 lg:pb-32">
            <p className="film-eyebrow reveal">Guard rails</p>
            <h2 id="promises" className="landing-title reveal scroll-mt-24">
              What it will not do
            </h2>
            <ul className="mt-12 grid gap-4 sm:grid-cols-2">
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
            <div className="landing-cta reveal">
              <div>
                <p className="text-[22px] font-medium tracking-[-0.02em] sm:text-[26px]">See it with sample tenders.</p>
                <p className="mt-1.5 text-[14px] text-white/55">
                  The demo runs on stand-in portals. Guests can read everything and change nothing.
                </p>
              </div>
              <a href={signedIn ? '/home' : '/login'} className="film-pill film-pill-light">
                {signedIn ? 'Open the dashboard' : 'Try the demo'} <span className="film-pill-disc">→</span>
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-2 px-5 py-8 text-[13px] text-white/45 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>Check the official portal before acting. Dates and conditions can change.</p>
          <a
            href="https://github.com/gaaurav03/Tender-Desk"
            className="font-medium text-white/70 underline-offset-2 hover:text-white hover:underline"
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
    <li className="landing-card reveal">
      <div className="flex items-center justify-between">
        <span className="landing-icon">
          <Icon name={icon} size={16} />
        </span>
        <span className="font-mono text-[12px] text-white/35">0{n}</span>
      </div>
      <h3 className="mt-6 text-[17px] font-medium tracking-[-0.01em]">{title}</h3>
      <p className="mt-2 text-[14px] leading-relaxed text-white/60">{children}</p>
    </li>
  );
}

function Promise({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <li className="landing-card reveal flex items-start gap-4">
      <span className="landing-icon shrink-0">
        <Icon name={icon} size={16} />
      </span>
      <div className="min-w-0">
        <h3 className="text-[16px] font-medium tracking-[-0.01em]">{title}</h3>
        <p className="mt-1.5 text-[14px] leading-relaxed text-white/60">{children}</p>
      </div>
    </li>
  );
}
