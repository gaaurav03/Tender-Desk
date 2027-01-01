'use client';

import './globals.css';
import { StatusPage } from '@/components/status-page';

/** U-06: the last resort, when even the root layout fails. It must draw its own html and body. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-IN">
      <body>
        <StatusPage
          code="Error"
          title="Tender Desk could not start this page"
          reference={error.digest ?? null}
          actions={
            <>
              <button
                type="button"
                onClick={reset}
                className="inline-flex h-9 items-center rounded-lg bg-[image:var(--gradient-brand)] px-3.5 text-sm font-medium text-white hover:brightness-110"
              >
                Try again
              </button>
              {/* A full page load, not a client navigation: the app around this page has failed. */}
              <a
                href="/home"
                className="inline-flex h-9 items-center rounded-lg border border-line-strong bg-surface px-3.5 text-sm font-medium text-ink hover:bg-sunken"
              >
                Reload the dashboard
              </a>
            </>
          }
        >
          Something went wrong on our side. Try again in a moment.
        </StatusPage>
      </body>
    </html>
  );
}
