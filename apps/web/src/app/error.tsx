'use client';

import { useEffect } from 'react';
import { StatusPage } from '@/components/status-page';
import { Button, ButtonLink } from '@/components/ui-buttons';

/**
 * U-06: a page that fails while showing. People see a plain sentence and a reference, never the error text, which
 * can carry internal detail. The reference (Next.js's digest) also appears in the server log.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <StatusPage
      code="Error"
      title="This page could not be shown"
      reference={error.digest ?? null}
      actions={
        <>
          <Button variant="primary" icon="refresh" onClick={reset}>
            Try again
          </Button>
          <ButtonLink href="/home" icon="home">
            Go to the dashboard
          </ButtonLink>
        </>
      }
    >
      Something went wrong on our side. Nothing you entered is lost: saved changes show as saved. Try again in a moment.
    </StatusPage>
  );
}
