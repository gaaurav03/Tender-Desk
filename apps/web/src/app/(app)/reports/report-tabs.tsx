'use client';

import Link from 'next/link';
import { TEAM_STATUS_LABEL } from '@tf/domain';
import { Badge, Card, CardHeader, cx, Notice } from '@/components/ui';
import { Kpi } from './targets';
import { Reports, Meter, pct, RankedBars, weekLabel, PRECISION_TARGET } from './report-bits';

// ---------- sources ----------

export function SourcesTab({ rows, days }: { rows: Reports['sources']; days: number }) {
  const used = rows.filter((s) => s.listings > 0 || s.status === 'active');
  const idle = rows.filter((s) => !used.includes(s));
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          icon="pulse"
          title={`Tenders by source, last ${days} days`}
          description="Counted by where each tender was first seen. Useful share is how many listings were software work worth a look (alert or digest)."
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-muted">
                <th className="px-5 py-2 font-medium">Source</th>
                <th className="px-2 py-2 text-right font-medium">Listings</th>
                <th className="px-2 py-2 text-right font-medium">Software</th>
                <th className="px-2 py-2 font-medium">Useful share</th>
                <th className="px-2 py-2 text-right font-medium">Interested</th>
                <th className="px-2 py-2 text-right font-medium">Submitted</th>
                <th className="px-5 py-2 text-right font-medium">Won</th>
              </tr>
            </thead>
            <tbody>
              {used.map((s) => {
                const share = s.listings ? s.surfaced / s.listings : 0;
                return (
                  <tr key={s.sourceId} className="border-b border-line last:border-0">
                    <td className="px-5 py-3">
                      <span className="font-medium text-ink">{s.name}</span>
                      {s.status !== 'active' && (
                        <Badge tone={s.status === 'paused' ? 'warn' : 'neutral'} className="ml-2">
                          {s.status === 'paused' ? 'Paused' : 'Off'}
                        </Badge>
                      )}
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums">{s.listings}</td>
                    <td className="px-2 py-3 text-right tabular-nums">{s.software}</td>
                    <td className="px-2 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-28">
                          <Meter
                            value={s.surfaced}
                            max={s.listings}
                            label={`${s.surfaced} of ${s.listings} listings surfaced`}
                          />
                        </div>
                        <span className="tabular-nums text-ink-2">{s.listings ? pct(share) : '—'}</span>
                      </div>
                    </td>
                    <td className="px-2 py-3 text-right tabular-nums">{s.interested}</td>
                    <td className="px-2 py-3 text-right tabular-nums">{s.submitted}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{s.won}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {idle.length > 0 && (
          <p className="border-t border-line px-5 py-3 text-[12.5px] text-muted">
            No tenders in this period from: {idle.map((s) => s.name).join(', ')}. Sources can be paused or switched off
            on the{' '}
            <Link href="/sources" className="text-brand hover:underline">
              Sources
            </Link>{' '}
            page.
          </p>
        )}
      </Card>
    </div>
  );
}

// ---------- skips and results ----------

export function OutcomesTab({
  skips,
  results,
  days,
}: {
  skips: Reports['skips'];
  results: Reports['results'];
  days: number;
}) {
  const active = ['interested', 'preparing', 'ready_for_approval', 'approved'].reduce(
    (n, s) => n + (results.byStatus[s] ?? 0),
    0,
  );
  const missed = results.byStatus.missed ?? 0;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="In progress" value={active} sub="Interested to Approved" />
        <Kpi label="Submitted" value={results.submitted} sub="including decided bids" />
        <Kpi
          label="Win rate"
          value={pct(results.winRate)}
          sub={results.won + results.lost ? `${results.won} won · ${results.lost} lost` : 'no decided bids yet'}
        />
        <Kpi label="Missed deadlines" value={missed} tone={missed ? 'bad' : undefined} sub="closed with no decision" />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            icon="flag"
            title="Why tenders were skipped"
            description={`Reasons given when skipping, last ${days} days.`}
          />
          <div className="px-5 pb-5 pt-4">
            {skips.length === 0 ? (
              <p className="text-[13px] text-muted">Nothing was skipped in this period.</p>
            ) : (
              <RankedBars rows={skips.map((s) => ({ label: s.reason, value: s.count }))} unit="tenders" />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader
            icon="layers"
            title="Where tenders stand"
            description={`Team status of tenders first seen in the last ${days} days.`}
          />
          <div className="px-5 pb-5 pt-4">
            <RankedBars
              unit="tenders"
              rows={Object.entries(results.byStatus)
                .map(([s, n]) => ({ label: TEAM_STATUS_LABEL[s as keyof typeof TEAM_STATUS_LABEL] ?? s, value: n }))
                .sort((a, b) => b.value - a.value)}
            />
          </div>
        </Card>
      </div>
    </div>
  );
}

// ---------- accuracy over time ----------

export function AccuracyTab({ rows }: { rows: Reports['accuracy'] }) {
  const weeksWithData = rows.filter((r) => r.alerts || r.reviewItems || r.missedAdded).length;
  return (
    <div className="space-y-5">
      {weeksWithData <= 1 && (
        <Notice tone="neutral" title="History starts this week">
          The first tenders were collected in the week of {rows[0] ? weekLabel(rows[0].week) : 'this week'}. A row is
          added each week, up to the last 8.
        </Notice>
      )}
      <Card>
        <CardHeader
          icon="target"
          title="Instant alert precision by week"
          description="Share of instant alerts with feedback that were marked relevant. The mark on each bar is the 80% target from the PRD."
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-muted">
                <th className="px-5 py-2 font-medium">Week of</th>
                <th className="px-2 py-2 text-right font-medium">Instant alerts</th>
                <th className="px-2 py-2 text-right font-medium">With feedback</th>
                <th className="px-2 py-2 font-medium">Marked relevant</th>
                <th className="px-2 py-2 text-right font-medium">To review queue</th>
                <th
                  className="px-5 py-2 text-right font-medium"
                  title="Tenders people added by hand: each is a tender the collectors did not find"
                >
                  Added by hand
                </th>
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((w) => (
                <tr key={w.week} className="border-b border-line last:border-0">
                  <td className="px-5 py-3 font-medium text-ink">{weekLabel(w.week)}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{w.alerts}</td>
                  <td className="px-2 py-3 text-right tabular-nums">{w.withFeedback}</td>
                  <td className="px-2 py-3">
                    {w.precision === null ? (
                      <span className="text-muted">No feedback yet</span>
                    ) : (
                      <div className="flex items-center gap-2.5">
                        <div className="w-32">
                          <Meter
                            value={w.relevant}
                            max={w.withFeedback}
                            target={PRECISION_TARGET}
                            label={`${w.relevant} of ${w.withFeedback} relevant`}
                          />
                        </div>
                        <span className={cx('tabular-nums', w.precision >= PRECISION_TARGET ? 'text-ok' : 'text-bad')}>
                          {pct(w.precision)}
                        </span>
                        <span className="sr-only">
                          {w.precision >= PRECISION_TARGET ? 'meets the target' : 'below the target'}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums">{w.reviewItems}</td>
                  <td className="px-5 py-3 text-right tabular-nums">{w.missedAdded}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-5 py-3 text-[12.5px] text-muted">
          Recall is measured by people: the weekly sample of 200 raw listings and every tender added by hand (PRD §1). A
          tender added by hand that the collectors never saw counts against recall.
        </p>
      </Card>
    </div>
  );
}
