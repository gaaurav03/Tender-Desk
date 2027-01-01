import { BrandMark } from '@/components/brand';
import { Icon, type IconName } from '@/components/icons';
import { EXAMPLE } from './example';

/**
 * The dashboard that rises out of the iris at the end of the landing page's film (D-031): the home screen in the
 * app's own style, with the WhatsApp alert beside it. A picture in HTML, so it is sharp at any size. Every tender in
 * it is made up and the caption says so; no data is loaded and nothing about the team is shown (public page).
 */
export function FilmDashboard({ signedIn }: { signedIn: boolean }) {
  return (
    <figure className="film-dash">
      <div className="film-dash-card">
        <aside className="film-dash-side">
          <div className="flex items-center gap-2 px-2 pb-4">
            <BrandMark size={22} />
            <span className="text-[12.5px] font-semibold text-white">Tender Desk</span>
          </div>
          {NAV.map(([icon, label], i) => (
            <span key={label} className={`film-dash-nav ${i === 0 ? 'is-active' : ''}`}>
              <Icon name={icon} size={13} /> {label}
            </span>
          ))}
        </aside>
        <div className="film-dash-main">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">Good morning</p>
              <p className="truncate text-[11.5px] text-muted">3 new matches since yesterday</p>
            </div>
            <span className="film-dash-chip">
              <span className="h-1.5 w-1.5 rounded-full bg-ok" /> Portals checked 4 min ago
            </span>
          </div>
          <div className="film-dash-stats">
            {STATS.map(([label, value, tone]) => (
              <div key={label} className="film-dash-stat">
                <span className="truncate text-[10.5px] text-muted">{label}</span>
                <span className={`num text-[19px] font-semibold tracking-[-0.02em] ${tone}`}>{value}</span>
              </div>
            ))}
          </div>
          <div className="film-dash-grid">
            <div className="film-dash-panel">
              <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-ink">
                <Icon name="sparkle" size={12} /> Best matches
              </p>
              <ul className="mt-2 divide-y divide-line">
                {MATCHES.map(([score, title, buyer, value, closes]) => (
                  <li key={title} className="flex items-center gap-2.5 py-2">
                    <ScoreRing score={score} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11.5px] font-medium text-ink">{title}</p>
                      <p className="truncate text-[10.5px] text-muted">
                        {buyer} · <span className="num">{value}</span>
                      </p>
                    </div>
                    <span className="film-dash-due">{closes}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 flex items-center gap-1.5 rounded-md bg-[#fff6d6] px-2 py-1.5 text-[10.5px] text-ink-2">
                <Icon name="quote" size={11} />{' '}
                <span className="truncate">Value read from page {EXAMPLE.quotePage}</span>
              </p>
            </div>
            <div className="film-dash-phone">
              <p className="flex items-center gap-1.5 text-[10.5px] font-medium text-[#1f7a5c]">
                <Icon name="chat" size={12} /> WhatsApp · Bid team
              </p>
              <div className="mt-2 rounded-xl rounded-tl-sm bg-white p-2.5 text-[11px] leading-snug text-ink shadow-[var(--shadow-card)]">
                <p className="font-semibold">New software tender · {EXAMPLE.score}/100</p>
                <p className="mt-0.5 text-ink-2">{EXAMPLE.title}</p>
                <p className="mt-1.5 text-muted">
                  {EXAMPLE.value} · closes 21 Aug, 3:00 PM
                  <br />
                  Likely eligible
                </p>
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                {['Interested', 'Skip'].map((b) => (
                  <span
                    key={b}
                    className="rounded-lg bg-white py-1.5 text-center text-[10.5px] font-medium text-[#1f7a5c]"
                  >
                    {b}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="film-dash-caption">
        An example. The tenders are made up.{' '}
        {!signedIn && (
          <a href="/login" className="font-medium text-white underline-offset-2 hover:underline">
            Try the demo →
          </a>
        )}
      </figcaption>
    </figure>
  );
}

const NAV: [IconName, string][] = [
  ['home', 'Home'],
  ['list', 'Tenders'],
  ['inbox', 'Review'],
  ['chat', 'WhatsApp'],
  ['chart', 'Reports'],
  ['pulse', 'Sources'],
  ['settings', 'Settings'],
];

const STATS: [string, string, string][] = [
  ['New today', '12', 'text-ink'],
  ['Above threshold', '3', 'text-brand'],
  ['Waiting for decision', '5', 'text-ink'],
  ['Closing in 3 days', '2', 'text-warn'],
];

const MATCHES: [number, string, string, string, string][] = [
  [EXAMPLE.score, EXAMPLE.title, 'Health Services', EXAMPLE.value, '9 days'],
  [74, 'e-Office workflow for the district offices', 'Revenue Dept.', '₹28,50,000', '12 days'],
  [68, 'GIS dashboard for water supply assets', 'Water Resources', '₹61,00,000', '3 days'],
];

function ScoreRing({ score }: { score: number }) {
  const c = 2 * Math.PI * 13;
  return (
    <span className="relative flex h-8 w-8 shrink-0 items-center justify-center">
      <svg viewBox="0 0 32 32" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="16" cy="16" r="13" fill="none" stroke="var(--color-line)" strokeWidth="3" />
        <circle
          cx="16"
          cy="16"
          r="13"
          fill="none"
          stroke="var(--color-brand)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`}
        />
      </svg>
      <span className="num text-[10px] font-semibold text-ink">{score}</span>
    </span>
  );
}
