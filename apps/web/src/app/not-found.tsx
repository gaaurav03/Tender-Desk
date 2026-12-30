import type { Metadata } from 'next';
import { StatusPage } from '@/components/status-page';
import { ButtonLink } from '@/components/ui-buttons';

export const metadata: Metadata = { title: 'Page not found' };

/** U-06: any address that is not a page. */
export default function NotFound() {
  return (
    <StatusPage
      code="404"
      title="This page does not exist"
      actions={
        <>
          <ButtonLink href="/home" variant="primary" icon="home">
            Go to the dashboard
          </ButtonLink>
          <ButtonLink href="/tenders" icon="search">
            Search tenders
          </ButtonLink>
        </>
      }
    >
      Check the address for a typing mistake. A link from an alert opens the tender itself, so if one brought you here,
      the tender may have been merged into another: search for its number.
    </StatusPage>
  );
}
