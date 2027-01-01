'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Logo } from '@/components/brand';
import { Icon } from '@/components/icons';
import { Avatar, Badge, ErrorState, Notice, Skeleton, Spinner } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import type { PickerUser } from '@/lib/types';

interface Options {
  google: boolean;
  guest: boolean;
  demo: boolean;
}

const ROLE_COPY = {
  admin: 'Sources, profile, scoring, users. Only role that can approve a bid.',
  reviewer: 'Decides on tenders, corrects facts, clears the review queue.',
  member: 'Views tenders, works on assigned checklist items, adds tenders.',
} as const;

/** What went wrong with Google sign-in, in words. The codes come from the API's callback redirect. */
const SIGN_IN_ERRORS: Record<string, string> = {
  not_invited:
    'That Google account is not on the invite list. Ask an admin to invite your email, or look around as a guest.',
  google_cancelled: 'Google sign-in was cancelled. Try again when you are ready.',
  google_expired: 'The sign-in took too long or started in another tab. Please try again.',
  google_state: 'The sign-in could not be confirmed as yours, so it was stopped. Please try again.',
  google_exchange: 'Google did not complete the sign-in. Please try again in a minute.',
  google_token: 'Google’s answer could not be verified, so it was refused. Please try again.',
  google_unverified: 'Google has not verified that email address yet. Verify it with Google, then try again.',
  google_domain: 'Use your company Google account to sign in.',
  google_off: 'Google sign-in is not set up on this server.',
};

const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/home');

function LoginInner() {
  const options = useApi<Options>('/auth/options');
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get('next'));
  const as = sp.get('as');
  const errorCode = sp.get('error');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const o = options.data;

  const go = (dest: string, hard: boolean) => (hard ? location.replace(dest) : router.replace(dest));

  const pick = async (email: string) => {
    setBusy(email);
    setErr(null);
    try {
      await api('/auth/dev-login', { method: 'POST', json: { email } });
      go(next, !!as);
    } catch (e) {
      setErr(e as ApiError);
      setBusy(null);
    }
  };

  const guest = async () => {
    setBusy('guest');
    setErr(null);
    try {
      await api('/auth/guest', { method: 'POST' });
      go(next, true); // a full load, so every page starts with the guest session
    } catch (e) {
      setErr(e as ApiError);
      setBusy(null);
    }
  };

  // Development convenience: /login?as=<email>&next=/path signs in directly. Production has no picker.
  useEffect(() => {
    if (as && o?.demo) void pick(as);
    // Runs once per ?as= value, after the options say the picker is on.
  }, [as, o?.demo]);

  const nothingOn = o && !o.google && !o.guest && !o.demo;

  return (
    <div className="grid min-h-dvh grid-cols-[minmax(0,1fr)] lg:grid-cols-[1fr_minmax(440px,520px)]">
      <BrandPanel />

      <main className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h1 className="text-[22px] font-semibold tracking-[-0.015em]">Sign in to Tender Desk</h1>
          <p className="mt-1 text-[14px] text-muted">Invited team members only. Visitors can look around read-only.</p>

          {errorCode && (
            <Notice tone="bad" icon="alert" className="mt-5">
              {SIGN_IN_ERRORS[errorCode] ?? 'Sign-in did not work. Please try again.'}
            </Notice>
          )}
          {err && (
            <div className="mt-5">
              <ErrorState error={err} compact />
            </div>
          )}

          <div className="mt-6 space-y-3">
            {options.loading && (
              <>
                <Skeleton className="h-11" />
                <Skeleton className="h-11" />
              </>
            )}
            {options.error && <ErrorState error={options.error} onRetry={options.reload} compact />}

            {o?.google && (
              <a
                href="/api/auth/google/start"
                onClick={() => setBusy('google')}
                className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-line-strong bg-surface text-[14px] font-medium shadow-[var(--shadow-card)] transition-colors hover:bg-sunken"
              >
                {busy === 'google' ? <Spinner /> : <GoogleMark />}
                Continue with Google
              </a>
            )}

            {o?.guest && (
              <>
                {o.google && <Divider />}
                <button
                  onClick={guest}
                  disabled={!!busy}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-navy text-[14px] font-medium text-white transition-colors hover:bg-navy-2 disabled:opacity-60"
                >
                  {busy === 'guest' ? <Spinner /> : <Icon name="eye" size={16} />}
                  Look around as a guest
                </button>
                <p className="text-center text-[12.5px] leading-relaxed text-muted">
                  Read-only. Team members&rsquo; names, phone numbers and messages stay hidden.
                </p>
              </>
            )}

            {nothingOn && (
              <Notice tone="neutral" icon="info">
                No sign-in method is set up on this server. An administrator needs to add Google sign-in.
              </Notice>
            )}
          </div>

          {o?.demo && <DevPicker busy={busy} onPick={pick} />}

          <p className="mt-8 flex items-start gap-2 text-[12px] leading-relaxed text-faint">
            <Icon name="shield" size={14} className="mt-0.5 shrink-0" />
            Sessions are kept on the server and end when you sign out or an admin removes your access.
          </p>
        </div>
      </main>
    </div>
  );
}

/** The person picker: local development and tests only. Production refuses it (S-03). */
function DevPicker({ busy, onPick }: { busy: string | null; onPick: (email: string) => void }) {
  const users = useApi<PickerUser[]>('/auth/users');
  return (
    <section className="mt-8 rounded-xl border border-dashed border-line-strong p-2" aria-label="Development sign-in">
      <p className="flex items-center gap-2 px-3 pb-1 pt-2 text-[12px] font-medium text-muted">
        <Badge tone="warn">Development</Badge> Sign in as anyone. Never available in production.
      </p>
      {users.loading && (
        <div className="space-y-2 p-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      )}
      {users.error && <ErrorState error={users.error} onRetry={users.reload} compact />}
      {users.data?.map((u) => (
        <button
          key={u.id}
          onClick={() => onPick(u.email)}
          disabled={!!busy}
          className="group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-sunken disabled:opacity-60"
        >
          <Avatar name={u.name} size={32} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="text-[14px] font-medium">{u.name}</span>
              <Badge tone={u.role === 'admin' ? 'ink' : u.role === 'reviewer' ? 'brand' : 'neutral'}>{u.role}</Badge>
            </span>
            <span className="mt-0.5 block text-[12px] leading-snug text-muted">{ROLE_COPY[u.role]}</span>
          </span>
          {busy === u.email ? (
            <Spinner />
          ) : (
            <Icon
              name="arrowRight"
              size={15}
              className="text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
            />
          )}
        </button>
      ))}
    </section>
  );
}

function BrandPanel() {
  const points = [
    { icon: 'pulse', text: 'Watches GeM and state portals, and picks out software work.' },
    { icon: 'quote', text: 'Every fact comes with the page and the quote it was read from.' },
    { icon: 'target', text: 'A fit score out of 100, worked out by rules you can read.' },
    { icon: 'bell', text: 'Alerts the bid team on WhatsApp, and tracks each tender to a decision.' },
  ] as const;
  return (
    <aside className="relative hidden overflow-hidden bg-[#0a0d1f] text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
      <div aria-hidden="true" className="landing-backdrop absolute inset-0" />
      <Logo className="relative [&>span:first-child]:ring-1 [&>span:first-child]:ring-white/25" />
      <div className="relative max-w-[440px]">
        <p className="text-[32px] font-semibold leading-[1.12] tracking-[-0.025em]">
          Find the government software tenders worth bidding on.
        </p>
        <ul className="mt-8 space-y-4">
          {points.map((p) => (
            <li key={p.text} className="flex items-start gap-3 text-[14.5px] text-[#c9cdea]">
              <span className="landing-glass mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center !rounded-lg">
                <Icon name={p.icon} size={14} />
              </span>
              {p.text}
            </li>
          ))}
        </ul>
      </div>
      {/* The landing page's dossier, drawn in CSS 3D: decoration only. */}
      <div aria-hidden="true" className="login-dossier">
        <div className="login-dossier-inner">
          <span className="login-dossier-page" />
          <span className="login-dossier-page" />
          <span className="login-dossier-cover">
            <span className="login-dossier-kicker">Bid document</span>
            <span className="login-dossier-title">Hospital management web application</span>
            <span className="login-dossier-score">82 / 100</span>
          </span>
        </div>
      </div>
      <p className="relative text-[12px] text-[#8e95bd]">It never submits a bid. A person decides every time.</p>
    </aside>
  );
}

function Divider() {
  return (
    <div className="flex items-center gap-3 py-1 text-[12px] text-faint" aria-hidden="true">
      <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/** Google's "G", in its own colours, as Google's sign-in guidelines ask. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
