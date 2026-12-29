'use client';

import Link from 'next/link';
import { WORK_TYPE_LABEL } from '@tf/domain';
import { Icon } from '@/components/icons';
import { Badge, Card, CardHeader, EmptyState } from '@/components/ui';
import { Kpi } from './targets';
import { Reports, PRECISION_TARGET, pct, OUTCOME_LABEL, RankedBars, Outcome } from './report-bits';

export function FeedbackTab({ r }: { r: Reports['feedback'] }) {
  if (r.counts.total === 0) {
    return (
      <Card>
        <EmptyState icon="target" title={`No feedback in the last ${r.days} days`}>
          Relevant and Not relevant answers on alerts and tender pages appear here, traced to the rule or term behind
          each decision.
        </EmptyState>
      </Card>
    );
  }
  const precisionTone = r.instantPrecision === null ? undefined : r.instantPrecision >= PRECISION_TARGET ? 'ok' : 'bad';
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Tenders with feedback" value={r.counts.total} sub={`last ${r.days} days`} />
        <Kpi
          label="Instant alerts marked relevant"
          value={pct(r.instantPrecision)}
          tone={precisionTone}
          sub={
            r.instantWithFeedback ? (
              <>of {r.instantWithFeedback} with feedback · target 80%</>
            ) : (
              'no instant alert had feedback'
            )
          }
        />
        <Kpi
          label="False alerts"
          value={r.counts.false_alert}
          tone={r.counts.false_alert ? 'warn' : undefined}
          sub="surfaced, marked Not relevant"
        />
        <Kpi
          label="Relevant, but rejected"
          value={r.counts.missed}
          tone={r.counts.missed ? 'bad' : undefined}
          sub="each one is a recall miss"
        />
      </div>

      <Card>
        <CardHeader
          icon="target"
          title="Rules and terms behind wrong results"
          description="Worst first. A term's right count is how often the same term led to a result people confirmed."
        />
        {r.causes.length === 0 ? (
          <EmptyState icon="check" title="No wrong results reported">
            Every tender with feedback was matched the way people judged it.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {r.causes.map((c) => (
              <li key={c.key} className="px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[14px] font-medium text-ink">{c.label}</p>
                  <Badge tone="bad">{c.wrong} wrong</Badge>
                  {c.right > 0 && <Badge tone="ok">{c.right} right</Badge>}
                </div>
                <p className="mt-1.5 text-[13px] text-ink-2">{c.suggestion}</p>
                <ul className="mt-2.5 space-y-1.5">
                  {c.examples.map((e) => (
                    <li
                      key={e.tenderId}
                      className="flex flex-col gap-0.5 rounded-lg bg-sunken px-3 py-2 sm:flex-row sm:items-baseline sm:gap-3"
                    >
                      <Link
                        href={`/tenders/${e.tenderId}`}
                        className="min-w-0 truncate text-[13px] font-medium text-brand hover:underline"
                      >
                        {e.title}
                      </Link>
                      <span className="shrink-0 text-[12px] text-muted">
                        {OUTCOME_LABEL[e.outcome]}
                        {e.reason ? ` · “${e.reason}”` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-line px-5 py-3">
          <p className="flex items-start gap-2 text-[12.5px] text-muted">
            <Icon name="shield" size={14} className="mt-0.5 shrink-0" />
            Suggestions only. Rules never change by themselves: an admin edits them in Settings, previews the effect on
            the last 200 tenders, and saves a new rules version.
          </p>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="How the answers split" description="Each tender counts once, by its latest answer." />
          <div className="px-5 pb-5 pt-4">
            <RankedBars
              unit="tenders"
              rows={(Object.keys(OUTCOME_LABEL) as Outcome[])
                .map((o) => ({ label: OUTCOME_LABEL[o], value: r.counts[o] }))
                .filter((x) => x.value > 0)
                .sort((a, b) => b.value - a.value)}
            />
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Work types corrected by people"
            description="What the system said, and what a person set instead."
          />
          {r.workTypeCorrections.length === 0 ? (
            <p className="px-5 pb-5 pt-4 text-[13px] text-muted">No work type corrections in this period.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-muted">
                  <th className="px-5 py-2 font-medium">System said</th>
                  <th className="px-2 py-2 font-medium">Person set</th>
                  <th className="px-5 py-2 text-right font-medium">Tenders</th>
                </tr>
              </thead>
              <tbody>
                {r.workTypeCorrections.map((w) => (
                  <tr key={`${w.from}>${w.to}`} className="border-b border-line last:border-0">
                    <td className="px-5 py-2">{WORK_TYPE_LABEL[w.from as keyof typeof WORK_TYPE_LABEL] ?? w.from}</td>
                    <td className="px-2 py-2">{WORK_TYPE_LABEL[w.to as keyof typeof WORK_TYPE_LABEL] ?? w.to}</td>
                    <td className="px-5 py-2 text-right tabular-nums">{w.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
