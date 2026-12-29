'use client';

import { formatIST, WORK_TYPE_LABEL } from '@tf/domain';
import { Icon } from '@/components/icons';
import { Badge, Card, CardHeader, cx, EmptyState, Notice, type Tone } from '@/components/ui';
import type { EligibilityCheck, TenderDetail } from '@/lib/types';
import type { EvidenceTarget } from './evidence';

// ---------- score ----------

export function ScoreBreakdown({ d }: { d: TenderDetail }) {
  const a = d.assessment;
  if (!a)
    return (
      <Card>
        <CardHeader title="Score" icon="target" />
        <EmptyState icon="clock" title="Not assessed yet">
          The documents are still being read. The score appears when reading finishes.
        </EmptyState>
      </Card>
    );
  if (a.work_type_status !== 'score' || !a.score_parts) {
    return (
      <Card>
        <CardHeader title="Why it is not scored" icon="target" />
        <div className="space-y-3 px-5 py-4 text-[13.5px]">
          <p>
            <span className="font-medium">{WORK_TYPE_LABEL[a.work_type]}</span>
            {a.work_type_confidence !== null && (
              <span className="text-muted"> · confidence {Number(a.work_type_confidence).toFixed(2)}</span>
            )}
          </p>
          <ul className="list-disc space-y-1 pl-5 text-ink-2">
            {a.reasons.filter(Boolean).map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
          {a.work_type_status === 'review' && (
            <Notice tone="warn" icon="inbox">
              In the review queue. A reviewer decides whether it is software work.
            </Notice>
          )}
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader
        title={
          <>
            Score <span className="num text-muted">{a.total}/100</span>
          </>
        }
        description="Plain arithmetic in code. The AI supplies facts, never the score."
        icon="target"
      />
      <ul className="divide-y divide-line">
        {a.score_parts.map((p) => (
          <li
            key={p.key}
            className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 px-5 py-3 sm:grid-cols-[150px_1fr_64px]"
          >
            <span className="text-[13px] font-medium">{p.label}</span>
            <span className="num text-right text-[13px] font-semibold sm:order-last">
              {p.points}
              <span className="font-normal text-faint">/{p.max}</span>
            </span>
            <div className="col-span-2 sm:col-span-1">
              <div
                className="h-1.5 overflow-hidden rounded-full bg-sunken"
                role="img"
                aria-label={`${p.points} of ${p.max}`}
              >
                <div
                  className={cx(
                    'h-full rounded-full',
                    p.points === p.max
                      ? 'bg-ok'
                      : p.points === 0
                        ? 'bg-bad'
                        : p.points / p.max >= 0.6
                          ? 'bg-ink-2'
                          : 'bg-warn',
                  )}
                  style={{ width: `${(p.points / p.max) * 100}%` }}
                />
              </div>
              <p className="mt-1 text-[12px] text-muted">{p.reason}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-5 py-2.5 text-[12px] text-muted">
        <span>{a.reasons[0]}</span>
        <span>
          Rules v{a.rules_version} · Profile v{a.profile_version} · assessed {formatIST(a.created_at)}
        </span>
      </div>
    </Card>
  );
}

// ---------- eligibility ----------

const RESULT: Record<EligibilityCheck['result'], { label: string; tone: Tone; icon: 'check' | 'x' | 'info' }> = {
  pass: { label: 'Pass', tone: 'ok', icon: 'check' },
  pass_relaxation: { label: 'Pass by relaxation', tone: 'ok', icon: 'check' },
  fail: { label: 'Fail', tone: 'bad', icon: 'x' },
  unknown: { label: 'Unknown', tone: 'warn', icon: 'info' },
  info: { label: 'For a person to confirm', tone: 'neutral', icon: 'info' },
};

export function EligibilityTable({ d, onEvidence }: { d: TenderDetail; onEvidence: (t: EvidenceTarget) => void }) {
  const e = d.assessment?.eligibility;
  if (!e) return null;
  const factBy = new Map(d.facts.map((f) => [f.field, f]));
  return (
    <Card>
      <CardHeader
        title={e.label}
        description="The buyer makes the final decision. Declarations are for a person to confirm."
        icon="shield"
      />
      {e.missingProfile.length > 0 && (
        <div className="px-5 pt-4">
          <Notice tone="warn" icon="info" title="Company profile is incomplete">
            Eligibility stays “Needs checking” until an admin adds: {e.missingProfile.join(', ')}.
          </Notice>
        </div>
      )}
      {/* Phones: one block per check. The four-column table needs at least a tablet width. */}
      <ul className="divide-y divide-line md:hidden">
        {e.checks.map((c) => {
          const f = c.factField ? factBy.get(c.factField) : undefined;
          const r = RESULT[c.result] ?? RESULT.unknown;
          return (
            <li key={c.key} className="space-y-1.5 px-4 py-3 text-[13px]">
              <div className="flex items-start justify-between gap-3">
                <span className="font-medium">{c.label}</span>
                <Badge tone={r.tone}>
                  <Icon name={r.icon} size={12} />
                  {r.label}
                </Badge>
              </div>
              <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-1 text-ink-2">
                <dt className="text-[12px] text-muted">Tender asks</dt>
                <dd>{c.requirement}</dd>
                <dt className="text-[12px] text-muted">Our figure</dt>
                <dd>{c.ours}</dd>
              </dl>
              {c.note && <p className="text-[12px] text-muted">{c.note}</p>}
              {f?.document_id && f.page && (
                <button
                  className="flex items-center gap-1 text-[12px] font-medium text-brand hover:underline"
                  onClick={() =>
                    onEvidence({
                      documentId: f.document_id!,
                      page: f.page!,
                      quote: f.quote,
                      label: c.label,
                      fileName: f.file_name,
                    })
                  }
                >
                  <Icon name="quote" size={11} />
                  Evidence, page {f.page}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-line text-[12px] text-muted">
              <th className="px-5 py-2.5 font-medium">Check</th>
              <th className="py-2.5 pr-4 font-medium">Tender asks</th>
              <th className="py-2.5 pr-4 font-medium">Our figure</th>
              <th className="py-2.5 pr-5 font-medium">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {e.checks.map((c) => {
              const f = c.factField ? factBy.get(c.factField) : undefined;
              const r = RESULT[c.result] ?? RESULT.unknown;
              return (
                <tr key={c.key} className="align-top">
                  <td className="px-5 py-3 font-medium">{c.label}</td>
                  <td className="max-w-[280px] py-3 pr-4 text-ink-2">
                    {c.requirement}
                    {f?.document_id && f.page && (
                      <button
                        className="mt-1 flex items-center gap-1 text-[12px] font-medium text-brand hover:underline"
                        onClick={() =>
                          onEvidence({
                            documentId: f.document_id!,
                            page: f.page!,
                            quote: f.quote,
                            label: c.label,
                            fileName: f.file_name,
                          })
                        }
                      >
                        <Icon name="quote" size={11} />
                        Evidence, page {f.page}
                      </button>
                    )}
                  </td>
                  <td className="max-w-[220px] py-3 pr-4 text-ink-2">{c.ours}</td>
                  <td className="py-3 pr-5">
                    <Badge tone={r.tone}>
                      <Icon name={r.icon} size={12} />
                      {r.label}
                    </Badge>
                    {c.note && <p className="mt-1 max-w-[220px] text-[12px] text-muted">{c.note}</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
