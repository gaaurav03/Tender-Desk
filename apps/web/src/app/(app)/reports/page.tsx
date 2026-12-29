'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useCan, useIsGuest } from '@/components/session';
import { Button, Card, cx, ErrorState, LoadingRows, PageHeader, Segmented, Tabs, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { RecallTab } from './recall';
import { TargetsTab } from './targets';
import type { Reports } from './report-bits';
import { FeedbackTab } from './feedback-tab';
import { SourcesTab, OutcomesTab, AccuracyTab } from './report-tabs';

const TABS = ['targets', 'recall', 'feedback', 'sources', 'outcomes', 'accuracy'] as const;

type Tab = (typeof TABS)[number];

const PERIODS = ['7', '30', '90'] as const;

export default function ReportsPage() {
  return (
    <Suspense
      fallback={
        <Card>
          <LoadingRows rows={6} />
        </Card>
      }
    >
      <ReportsBody />
    </Suspense>
  );
}

function ReportsBody() {
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const guest = useIsGuest();
  const asked = search.get('tab') ?? '';
  // The recall sample is labelling work for the team; a guest sees its result on Targets.
  const tab: Tab =
    (TABS as readonly string[]).includes(asked) && !(guest && asked === 'recall') ? (asked as Tab) : 'targets';
  const ownData = tab === 'targets' || tab === 'recall'; // these two load their own data
  const period = (PERIODS as readonly string[]).includes(search.get('days') ?? '')
    ? (search.get('days') as (typeof PERIODS)[number])
    : null;
  const set = (key: 'tab' | 'days', value: string | null) => {
    const p = new URLSearchParams(search.toString());
    if (value) p.set(key, value);
    else p.delete(key);
    router.replace(`${pathname}${p.size ? `?${p}` : ''}`, { scroll: false });
  };
  const d = useApi<Reports>(ownData ? null : `/reports${period ? `?days=${period}` : ''}`);
  const isAdmin = useCan('admin');
  const { busy, run } = useAction();

  return (
    <>
      <PageHeader
        title="Reports"
        description="Whether the PRD's targets are met, which sources produce useful tenders, why tenders are skipped, how bids end, and whether the matching is getting better. Computed from stored records each time you open it."
        actions={
          isAdmin && tab === 'feedback' ? (
            <Button
              icon="send"
              loading={busy === 'send'}
              onClick={() =>
                void run(
                  'send',
                  () => api('/reports/feedback-review/send', { method: 'POST' }),
                  'Feedback review sent to admins',
                ).catch(() => undefined)
              }
            >
              Send review now
            </Button>
          ) : undefined
        }
      />
      <div className="mb-4 flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:justify-between">
        {/* min-w-0 lets the tab strip scroll on a phone instead of widening the page. */}
        <div className="min-w-0">
          <Tabs
            value={tab}
            onChange={(t) => set('tab', t === 'targets' ? null : t)}
            tabs={[
              { value: 'targets', label: 'Targets' },
              ...(guest ? [] : [{ value: 'recall' as const, label: 'Recall sample' }]),
              { value: 'feedback', label: 'Feedback review' },
              { value: 'sources', label: 'Sources' },
              { value: 'outcomes', label: 'Skips and results' },
              { value: 'accuracy', label: 'Accuracy over time' },
            ]}
          />
        </div>
        {tab !== 'accuracy' && !ownData && (
          <Segmented
            label="Period"
            value={period ?? (tab === 'feedback' ? '7' : '30')}
            onChange={(v) => set('days', v === (tab === 'feedback' ? '7' : '30') ? null : v)}
            options={PERIODS.map((p) => ({ value: p, label: `${p} days` }))}
          />
        )}
      </div>

      {tab === 'targets' && <TargetsTab onOpenRecall={guest ? undefined : () => set('tab', 'recall')} />}
      {tab === 'recall' && <RecallTab />}
      {!ownData && d.error && !d.data && (
        <Card>
          <ErrorState error={d.error} onRetry={d.reload} />
        </Card>
      )}
      {!ownData && d.loading && !d.data && (
        <Card>
          <LoadingRows rows={6} />
        </Card>
      )}
      {!ownData && d.data && (
        <div className={cx('transition-opacity', d.loading && 'opacity-60')}>
          {tab === 'feedback' && <FeedbackTab r={d.data.feedback} />}
          {tab === 'sources' && <SourcesTab rows={d.data.sources} days={d.data.days} />}
          {tab === 'outcomes' && <OutcomesTab skips={d.data.skips} results={d.data.results} days={d.data.days} />}
          {tab === 'accuracy' && <AccuracyTab rows={d.data.accuracy} />}
        </div>
      )}
    </>
  );
}
