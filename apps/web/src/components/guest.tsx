'use client';

import type { ReactNode } from 'react';
import { EmptyState, ButtonLink } from '@/components/ui';
import { useIsGuest } from '@/components/session';

/**
 * Shown instead of a page a guest cannot use, if they reach it by address. The API refuses these pages for a
 * guest anyway; this says so in words instead of an error (D-013).
 */
export function NotForGuests({ what, children }: { what: string; children: ReactNode }) {
  const guest = useIsGuest();
  if (!guest) return <>{children}</>;
  return (
    <div className="mx-auto max-w-lg pt-10">
      <EmptyState
        icon="shield"
        title={`${what} needs a team account`}
        action={
          <ButtonLink href="/login?switch=1" variant="primary">
            Sign in
          </ButtonLink>
        }
      >
        The guest view is read-only and keeps the team&rsquo;s personal details private. Tenders, scores, evidence,
        sources and reports are all open to look at.
      </EmptyState>
    </div>
  );
}
