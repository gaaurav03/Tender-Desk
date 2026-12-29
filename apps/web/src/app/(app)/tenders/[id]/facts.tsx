'use client';

import { useState } from 'react';
import { WORK_TYPE_LABEL, WORK_TYPES } from '@tf/domain';
import { Icon } from '@/components/icons';
import { useCan } from '@/components/session';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cx,
  Dialog,
  EmptyState,
  Field,
  Input,
  Notice,
  Select,
  Textarea,
  useAction,
} from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import type { Fact, TenderDetail } from '@/lib/types';
import type { EvidenceTarget } from './evidence';

// ---------- facts ----------

export const FACT_LABEL: Record<string, string> = {
  tender_number: 'Tender number',
  buyer: 'Buyer',
  ministry: 'Ministry',
  department: 'Department',
  office: 'Office',
  bid_packets: 'Bid packets',
  item_category: 'Item category',
  published_at: 'Published',
  closing_at: 'Closing date',
  opening_at: 'Opening date',
  prebid_at: 'Pre-bid meeting',
  prebid_venue: 'Pre-bid venue',
  query_deadline_at: 'Last date for questions',
  bid_validity_days: 'Bid validity',
  estimated_value: 'Estimated value',
  emd: 'Deposit (EMD)',
  epbg_percent: 'Performance guarantee',
  epbg_months: 'Guarantee duration',
  payment_terms: 'Payment terms',
  penalties: 'Penalties',
  tender_fee: 'Tender fee',
  scope_summary: 'Scope of work',
  technologies: 'Technologies',
  contract_period: 'Contract period',
  support_period: 'Support period',
  onsite: 'On-site staff',
  hosting: 'Hosting',
  source_code: 'Source code ownership',
  integrations: 'Integrations',
  deliverables: 'Deliverables',
  quantity: 'Quantity',
  turnover_requirement: 'Turnover required',
  experience_years: 'Experience required',
  similar_projects: 'Similar projects',
  certificates: 'Certificates',
  mse_relaxation: 'MSE relaxation',
  startup_relaxation: 'Startup relaxation',
  mse_emd_exempt: 'MSE deposit exemption',
  consortium: 'Consortium',
  subcontracting: 'Subcontracting',
  location: 'Location condition',
  evaluation_method: 'Evaluation method',
  technical_marks: 'Technical marks',
  reverse_auction_enabled: 'Reverse auction',
  demo: 'Demo or presentation',
  limited_tender: 'Limited tender',
  documents_required: 'Required documents',
  declarations: 'Declarations',
  title_rule: 'Title rule',
  listing_work_type: 'Work type from listing',
  document_work_type: 'Work type from documents',
  work_type: 'Work type (set by a person)',
};

const GROUPS: { title: string; fields: string[] }[] = [
  {
    title: 'Dates',
    fields: [
      'published_at',
      'closing_at',
      'opening_at',
      'prebid_at',
      'prebid_venue',
      'query_deadline_at',
      'bid_validity_days',
    ],
  },
  {
    title: 'Money',
    fields: [
      'estimated_value',
      'emd',
      'mse_emd_exempt',
      'epbg_percent',
      'epbg_months',
      'tender_fee',
      'payment_terms',
      'penalties',
    ],
  },
  {
    title: 'Work',
    fields: [
      'scope_summary',
      'technologies',
      'deliverables',
      'contract_period',
      'support_period',
      'onsite',
      'hosting',
      'source_code',
      'integrations',
      'quantity',
      'document_work_type',
      'listing_work_type',
      'work_type',
    ],
  },
  {
    title: 'Eligibility',
    fields: [
      'turnover_requirement',
      'experience_years',
      'similar_projects',
      'certificates',
      'mse_relaxation',
      'startup_relaxation',
      'consortium',
      'subcontracting',
      'location',
    ],
  },
  {
    title: 'Evaluation',
    fields: ['evaluation_method', 'technical_marks', 'reverse_auction_enabled', 'demo', 'limited_tender'],
  },
  {
    title: 'Identity',
    fields: ['tender_number', 'buyer', 'ministry', 'department', 'office', 'bid_packets', 'item_category'],
  },
  { title: 'Submission', fields: ['documents_required', 'declarations'] },
];

const METHOD: Record<string, string> = {
  code: 'Read by code',
  ai: 'Read by AI, quote verified',
  person: 'Corrected by a person',
  listing: 'Portal listing',
  change_notice: 'Change notice',
};

/** C-04: the rule-based reader stands in for the AI when no key is set; its facts say so. */
const methodLabel = (f: { method: string; flags?: unknown }) =>
  f.method === 'ai' && Array.isArray(f.flags) && f.flags.includes('rule_reader')
    ? 'Read by rules, quote verified'
    : (METHOD[f.method] ?? f.method);

export function FactsPanel({
  d,
  onEvidence,
  onChanged,
}: {
  d: TenderDetail;
  onEvidence: (t: EvidenceTarget) => void;
  onChanged: () => void;
}) {
  const canReview = useCan('reviewer');
  const [editing, setEditing] = useState<Fact | null>(null);
  const by = new Map(d.facts.filter((f) => f.field !== 'title_rule').map((f) => [f.field, f]));
  const grouped = GROUPS.map((g) => ({ ...g, facts: g.fields.map((f) => by.get(f)).filter((x): x is Fact => !!x) }));
  const placed = new Set(GROUPS.flatMap((g) => g.fields));
  const other = [...by.values()].filter((f) => !placed.has(f.field));
  if (other.length) grouped.push({ title: 'Other', fields: [], facts: other });
  const needs = d.facts.filter((f) => f.certainty !== 'certain' || f.needs_reconfirmation).length;

  if (!d.facts.length)
    return (
      <Card>
        <EmptyState icon="file" title="No facts yet">
          Facts appear once the bid document is read. Each one links to the page and sentence it came from.
        </EmptyState>
      </Card>
    );

  return (
    <div className="space-y-4">
      <Notice tone="neutral" icon="quote">
        Every fact links to the page and sentence it came from. Without evidence a field stays unknown.{' '}
        {needs > 0 && <strong className="font-semibold text-warn">{needs} need checking.</strong>}
      </Notice>
      {grouped
        .filter((g) => g.facts.length)
        .map((g) => (
          <Card key={g.title}>
            <CardHeader title={g.title} />
            <ul className="divide-y divide-line">
              {g.facts.map((f) => (
                <li key={f.id} className="grid gap-x-4 gap-y-1 px-5 py-3 sm:grid-cols-[180px_1fr_auto]">
                  <span className="text-[12.5px] font-medium text-muted">
                    {FACT_LABEL[f.field] ?? f.field.replace(/_/g, ' ')}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cx('text-[13.5px]', f.value === null && 'text-faint italic')}>
                        {f.display ?? 'Not stated'}
                      </span>
                      {f.certainty === 'needs_checking' && <Badge tone="warn">Needs checking</Badge>}
                      {f.certainty === 'conflict' && <Badge tone="warn">Conflict</Badge>}
                      {f.needs_reconfirmation && <Badge tone="warn">Confirm again: a change notice affects this</Badge>}
                      {Array.isArray(f.flags) &&
                        f.flags
                          .filter((x): x is string => typeof x === 'string')
                          .filter((x) => !x.startsWith('unparsed') && x !== 'rule_reader') // the method label already says it
                          .map((x) => (
                            <Badge key={x} tone="warn">
                              {x.replace(/_/g, ' ')}
                            </Badge>
                          ))}
                    </div>
                    {f.quote && (
                      <button
                        disabled={!f.document_id || !f.page}
                        onClick={() =>
                          f.document_id &&
                          f.page &&
                          onEvidence({
                            documentId: f.document_id,
                            page: f.page,
                            quote: f.quote,
                            label: FACT_LABEL[f.field] ?? f.field,
                            fileName: f.file_name,
                          })
                        }
                        className="group mt-1 block max-w-full text-left text-[12.5px] text-muted enabled:hover:text-ink"
                      >
                        <span className="line-clamp-2">“{f.quote}”</span>
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-brand group-disabled:text-faint">
                          {f.page ? (
                            <>
                              <Icon name="file" size={11} />
                              {f.file_name ?? 'Document'}, page {f.page}
                            </>
                          ) : (
                            methodLabel(f)
                          )}
                        </span>
                      </button>
                    )}
                    {f.certainty === 'conflict' && f.earlier?.length ? (
                      <div className="mt-2 rounded-md border border-[#f1dcb2] bg-warn-soft px-2.5 py-1.5 text-[12px] text-warn">
                        Other official value:{' '}
                        {f.earlier
                          .map(
                            (e) =>
                              `${e.display} (${e.fileName ?? METHOD[e.method] ?? e.method}${e.page ? `, p. ${e.page}` : ''})`,
                          )
                          .join('; ')}
                        . Reminders use the earlier closing date until a person resolves it.
                      </div>
                    ) : null}
                    {f.method === 'person' && f.correction_reason && (
                      <p className="mt-1 text-[12px] text-muted">
                        {f.corrected_by_name ?? 'A reviewer'}: {f.correction_reason}
                      </p>
                    )}
                  </div>
                  <div className="flex items-start gap-2 sm:justify-end">
                    <span className="text-[11.5px] text-faint">{methodLabel(f)}</span>
                    {canReview && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(f)}
                        aria-label={`Correct ${FACT_LABEL[f.field] ?? f.field}`}
                      >
                        Correct
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      <CorrectFactDialog
        fact={editing}
        tenderId={d.tender.id}
        tenderVersion={d.tender.version}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          onChanged();
        }}
      />
    </div>
  );
}

function CorrectFactDialog({
  fact,
  tenderId,
  tenderVersion,
  onClose,
  onSaved,
}: {
  fact: Fact | null;
  tenderId: string;
  tenderVersion: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [input, setInput] = useState('');
  const [reason, setReason] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const { busy, run } = useAction();
  const isWorkType =
    fact?.field === 'work_type' || fact?.field === 'document_work_type' || fact?.field === 'listing_work_type';
  const field = isWorkType ? 'work_type' : fact?.field;
  const hint =
    fact && ['closing_at', 'opening_at', 'prebid_at', 'published_at', 'query_deadline_at'].includes(fact.field)
      ? 'Day-month-year in IST, for example 21-08-2026 11:00'
      : fact && ['estimated_value', 'emd', 'tender_fee'].includes(fact.field)
        ? 'For example 38 lakh, ₹1,90,000 or Not required'
        : undefined;
  const save = async () => {
    try {
      await run(
        'fact',
        () =>
          api(`/tenders/${tenderId}/facts/${field}`, {
            method: 'PATCH',
            json: { input, reason, expectedVersion: tenderVersion },
          }),
        'Correction saved. Re-scoring the tender.',
      );
      setInput('');
      setReason('');
      setErrs({});
      onSaved();
    } catch (e) {
      if (e instanceof ApiError) setErrs(e.fieldErrors);
    }
  };
  return (
    <Dialog
      open={!!fact}
      onClose={onClose}
      size="sm"
      title={`Correct ${fact ? (FACT_LABEL[fact.field] ?? fact.field) : ''}`}
      description="Your value is kept during later reads. If a change notice affects it, you will be asked to confirm again."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy === 'fact'} onClick={save}>
            Save correction
          </Button>
        </>
      }
    >
      {fact && (
        <div className="space-y-3">
          <div className="rounded-lg bg-sunken px-3 py-2 text-[13px]">
            <span className="text-muted">Current: </span>
            {fact.display ?? 'Not stated'}
          </div>
          <Field label="Correct value" required error={errs.input} hint={hint}>
            {isWorkType ? (
              <Select value={input} invalid={!!errs.input} onChange={(e) => setInput(e.target.value)}>
                <option value="">Choose a work type</option>
                {WORK_TYPES.map((w) => (
                  <option key={w} value={w}>
                    {WORK_TYPE_LABEL[w]}
                  </option>
                ))}
              </Select>
            ) : (
              <Input value={input} invalid={!!errs.input} onChange={(e) => setInput(e.target.value)} autoFocus />
            )}
          </Field>
          <Field label="Reason" required error={errs.reason}>
            <Textarea
              value={reason}
              invalid={!!errs.reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="e.g. Corrigendum 2 on the portal moves the date"
            />
          </Field>
        </div>
      )}
    </Dialog>
  );
}
