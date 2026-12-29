'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cx,
  EmptyState,
  ErrorState,
  Kbd,
  LoadingRows,
  Notice,
  useAction,
} from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { Kpi, pct } from './targets';

// ---------- recall sample ----------

interface SampleItem {
  tender_id: string;
  position: number;
  title: string;
  buyer: string;
  source: string | null;
  label: boolean | null;
  system_verdict: 'software' | 'review' | 'rejected' | null;
}

interface Sample {
  id: number;
  created_at: string;
  closed_at: string | null;
  created_by_name: string;
  items: SampleItem[];
}

export function RecallTab() {
  const d = useApi<{ sample: Sample | null }>('/reports/recall-sample');
  const { busy, run } = useAction();
  const [index, setIndex] = useState(0);
  const sample = d.data?.sample ?? null;
  const open = !!sample && !sample.closed_at;
  const items = sample?.items ?? [];
  const labelled = items.filter((i) => i.label !== null).length;

  const label = useCallback(
    async (item: SampleItem, software: boolean) => {
      if (!sample) return;
      d.setData((x) =>
        x?.sample
          ? {
              sample: {
                ...x.sample,
                items: x.sample.items.map((i) => (i.tender_id === item.tender_id ? { ...i, label: software } : i)),
              },
            }
          : x,
      );
      try {
        await api(`/reports/recall-sample/${sample.id}/label`, {
          method: 'POST',
          json: { tenderId: item.tender_id, software },
        });
        // Move on to the next unlabelled listing.
        const next = items.findIndex((i, n) => n > items.indexOf(item) && i.label === null);
        if (next >= 0) setIndex(next);
      } catch {
        void d.reload();
      }
    },
    [sample, items, d],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(t.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const cur = items[index];
      if (k === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        setIndex((i) => Math.min(i + 1, items.length - 1));
      } else if (k === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setIndex((i) => Math.max(i - 1, 0));
      } else if (cur && k === 'y') void label(cur, true);
      else if (cur && k === 'n') void label(cur, false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, items, index, label]);

  const start = () =>
    void run(
      'start',
      async () => {
        await api('/reports/recall-sample', { method: 'POST' });
        setIndex(0);
        await d.reload();
      },
      'Sample drawn',
    ).catch(() => undefined);
  const close = () =>
    void run(
      'close',
      async () => {
        await api(`/reports/recall-sample/${sample!.id}/close`, { method: 'POST' });
        await d.reload();
      },
      'Sample closed',
    ).catch(() => undefined);

  if (d.error && !d.data)
    return (
      <Card>
        <ErrorState error={d.error} onRetry={d.reload} />
      </Card>
    );
  if (!d.data)
    return (
      <Card>
        <LoadingRows rows={6} />
      </Card>
    );

  if (!sample) {
    return (
      <Card>
        <EmptyState
          icon="check"
          title="No recall sample yet"
          action={
            <Button variant="primary" icon="plus" loading={busy === 'start'} onClick={start}>
              Draw this week&apos;s sample
            </Button>
          }
        >
          Up to 200 raw listings first seen in the last 7 days, chosen at random from every source. You label each one
          without seeing what the system decided, then recall is worked out from your labels.
        </EmptyState>
      </Card>
    );
  }

  if (!open) {
    const relevant = items.filter((i) => i.label);
    const caught = relevant.filter((i) => i.system_verdict !== 'rejected');
    const missed = relevant.filter((i) => i.system_verdict === 'rejected');
    const falseAlarms = items.filter((i) => i.label === false && i.system_verdict === 'software');
    const recall = relevant.length ? caught.length / relevant.length : null;
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi
            label="Recall"
            value={pct(recall)}
            sub="Target 95%"
            tone={recall === null ? undefined : recall >= 0.95 ? 'ok' : 'bad'}
          />
          <Kpi label="Relevant listings" value={relevant.length} sub={`of ${items.length} labelled`} />
          <Kpi label="Missed" value={missed.length} tone={missed.length ? 'bad' : undefined} />
          <Kpi
            label="Scored but not software"
            value={falseAlarms.length}
            tone={falseAlarms.length ? 'warn' : undefined}
          />
        </div>
        <Card>
          <CardHeader
            title="Missed tenders"
            icon="alert"
            description="Each one needs a written cause and a new test (PRD section 13)."
            actions={
              <Button icon="plus" loading={busy === 'start'} onClick={start}>
                Draw a new sample
              </Button>
            }
          />
          {missed.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-muted">
              None. Every listing labelled as software work was scored or sent to review.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {missed.map((i) => (
                <li key={i.tender_id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <Link
                      href={`/tenders/${i.tender_id}`}
                      className="block truncate text-[13.5px] font-medium text-ink hover:text-brand"
                    >
                      {i.title}
                    </Link>
                    <p className="truncate text-[12px] text-muted">
                      {i.buyer} · {i.source}
                    </p>
                  </div>
                  <Badge tone="bad">Rejected</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <p className="text-[12px] text-muted">
          Sample #{sample.id}, drawn by {sample.created_by_name}, closed{' '}
          {new Date(sample.closed_at!).toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Asia/Kolkata',
          })}
          .
        </p>
      </div>
    );
  }

  return (
    <Card>
      <CardHeader
        title={`Recall sample #${sample.id}`}
        icon="check"
        description={
          <>
            Is each listing software work the company does? Answer from the title and buyer, or open it.{' '}
            <span className="hidden md:inline">
              Keys: <Kbd>Y</Kbd> yes, <Kbd>N</Kbd> no, <Kbd>J</Kbd>/<Kbd>K</Kbd> move.
            </span>
          </>
        }
        actions={
          <Button
            variant="primary"
            icon="check"
            disabled={labelled < items.length}
            loading={busy === 'close'}
            onClick={close}
          >
            {labelled < items.length ? `${items.length - labelled} left` : 'Close and show recall'}
          </Button>
        }
      />
      <div className="border-b border-line px-5 py-2.5">
        <div className="h-1.5 rounded-full bg-brand-soft">
          <div
            className="h-1.5 rounded-full bg-brand transition-[width]"
            style={{ width: `${(labelled / Math.max(1, items.length)) * 100}%` }}
          />
        </div>
        <p className="mt-1.5 text-[12px] text-muted">
          {labelled} of {items.length} labelled. What the system decided stays hidden until the sample is closed.
        </p>
      </div>
      <Notice tone="neutral" className="mx-5 mt-3" title="Blind on purpose">
        Seeing the system&apos;s answer first would make the sample agree with it.
      </Notice>
      <ul className="mt-2 divide-y divide-line">
        {items.map((i, n) => (
          <li
            key={i.tender_id}
            onClick={() => setIndex(n)}
            className={cx(
              'grid gap-2 px-5 py-2.5 sm:grid-cols-[32px_minmax(0,1fr)_auto] sm:items-center',
              n === index && 'bg-brand-soft/50',
            )}
          >
            <span className="hidden text-[12px] tabular-nums text-faint sm:block">{i.position}</span>
            <div className="min-w-0">
              <Link
                href={`/tenders/${i.tender_id}`}
                target="_blank"
                className="block truncate text-[13.5px] text-ink hover:text-brand"
                title={i.title}
              >
                {i.title}
              </Link>
              <p className="truncate text-[12px] text-muted">
                {i.buyer}
                {i.source ? ` · ${i.source}` : ''}
              </p>
            </div>
            <div className="flex gap-1.5" role="group" aria-label={`Is listing ${i.position} software work?`}>
              <Button
                size="sm"
                variant={i.label === true ? 'primary' : 'secondary'}
                aria-pressed={i.label === true}
                onClick={() => void label(i, true)}
              >
                Software
              </Button>
              <Button
                size="sm"
                variant={i.label === false ? 'primary' : 'secondary'}
                aria-pressed={i.label === false}
                onClick={() => void label(i, false)}
              >
                Not software
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
