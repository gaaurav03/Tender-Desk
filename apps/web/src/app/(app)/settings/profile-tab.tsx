'use client';

import { useEffect, useState } from 'react';
import { formatINR, formatIST, parseIndianAmount, type CompanyProfileData } from '@tf/domain';
import {
  Button,
  Card,
  CardHeader,
  Checkbox,
  ErrorState,
  Field,
  Input,
  LoadingRows,
  Textarea,
  useAction,
  FormErrorSummary,
} from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';

// ---------- profile ----------

/** The last five financial years, newest first, e.g. 2026-27 ... 2022-23 in Dec 2026 (FY starts 1 April). */
function recentFinancialYears(n = 5): string[] {
  const now = new Date(Date.now() + 5.5 * 3_600_000);
  const startYear = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  // The current FY has no audited figure yet, so start from the one before it.
  return Array.from({ length: n }, (_, i) => {
    const y = startYear - 1 - i;
    return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  });
}

const splitList = (v: string) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function ProfileTab() {
  const p = useApi<{
    version: number;
    data: CompanyProfileData;
    history: { version: number; active_from: string; note: string; created_by: string | null }[];
  }>('/company-profile');
  const [draft, setDraft] = useState<CompanyProfileData | null>(null);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  const { busy, run } = useAction();
  useEffect(() => {
    if (p.data) setDraft(structuredClone(p.data.data));
  }, [p.data]);
  if (p.error)
    return (
      <Card>
        <ErrorState error={p.error} onRetry={p.reload} />
      </Card>
    );
  if (!draft || !p.data)
    return (
      <Card>
        <LoadingRows rows={4} />
      </Card>
    );
  const dirty = JSON.stringify(draft) !== JSON.stringify(p.data.data);
  const up = (patch: Partial<CompanyProfileData>) => setDraft((d) => ({ ...d!, ...patch }));
  const fieldError = (prefix: string) =>
    Object.entries(errors).find(([k]) => k === `data.${prefix}` || k.startsWith(`data.${prefix}.`))?.[1];

  const save = async () => {
    // U-04: the rule is on screen (the hint under "What changed"); breaking it says so instead of a dead button.
    if (note.trim().length < NOTE_MIN) {
      setErrors({ note: `Describe the change in at least ${NOTE_MIN} characters` });
      setAttempt((n) => n + 1);
      return;
    }
    try {
      await run(
        'save',
        () =>
          api<{ version: number; reassessing: number }>('/company-profile', {
            method: 'PUT',
            json: { data: draft, note, expectedVersion: p.data!.version },
          }),
        (r) => `Profile v${r.version} saved. Re-scoring ${r.reassessing} open tenders.`,
      );
      setNote('');
      setErrors({});
      void p.reload();
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(Object.keys(e.fieldErrors).length ? e.fieldErrors : { _: e.message });
        setAttempt((n) => n + 1);
      }
    }
  };

  const years = Array.from(new Set([...recentFinancialYears(), ...Object.keys(draft.turnoverByFy)]))
    .sort()
    .reverse();
  const setTurnover = (fy: string, v: number | null) => {
    const next = { ...draft.turnoverByFy };
    if (v === null) delete next[fy];
    else next[fy] = v; // a missing year is unknown, never zero
    up({ turnoverByFy: next });
  };
  const setReg = (i: number, patch: Partial<CompanyProfileData['registrations'][number]>) =>
    up({ registrations: draft.registrations.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const setDoc = (i: number, patch: Partial<CompanyProfileData['standingDocuments'][number]>) =>
    up({ standingDocuments: draft.standingDocuments.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-5">
        <Card>
          <CardHeader
            title="What we do"
            description="Skills drive the skills part of the score. States and value range drive location and value points."
          />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Company name" error={fieldError('name')}>
              <Input id="profile-name" value={draft.name} onChange={(e) => up({ name: e.target.value })} />
            </Field>
            <Field label="Incorporated on" hint="Used for years of experience" error={fieldError('incorporatedOn')}>
              <Input
                type="date"
                value={draft.incorporatedOn ?? ''}
                onChange={(e) => up({ incorporatedOn: e.target.value || null })}
              />
            </Field>
            <Field
              label="Main skills"
              hint="Comma separated. A main skill match earns full skill points."
              error={fieldError('mainSkills')}
              className="sm:col-span-2"
            >
              <Input
                value={draft.mainSkills.join(', ')}
                onChange={(e) => up({ mainSkills: splitList(e.target.value) })}
              />
            </Field>
            <Field label="Related skills" className="sm:col-span-2">
              <Input
                value={draft.relatedSkills.join(', ')}
                onChange={(e) => up({ relatedSkills: splitList(e.target.value) })}
              />
            </Field>
            <MoneyField
              label="Preferred value from"
              paise={draft.preferredValue.minPaise}
              onChange={(v) => v !== null && up({ preferredValue: { ...draft.preferredValue, minPaise: v } })}
            />
            <MoneyField
              label="Preferred value up to"
              paise={draft.preferredValue.maxPaise}
              onChange={(v) => v !== null && up({ preferredValue: { ...draft.preferredValue, maxPaise: v } })}
              error={fieldError('preferredValue')}
            />
            <Field label="Preferred states" hint="Empty means all India">
              <Input
                value={draft.preferredStates.join(', ')}
                onChange={(e) => up({ preferredStates: splitList(e.target.value) })}
                placeholder="All India"
              />
            </Field>
            <Field label="States where we can staff on-site">
              <Input
                value={draft.onsiteStates.join(', ')}
                onChange={(e) => up({ onsiteStates: splitList(e.target.value) })}
                placeholder="None"
              />
            </Field>
            <div className="sm:col-span-2">
              <Checkbox
                checked={draft.remotePreferred}
                onChange={(v) => up({ remotePreferred: v })}
                label="Remote work preferred"
              />
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Turnover by financial year"
            description="Eligibility uses the exact years each tender asks for. Leave a year empty if the figure is not final: it shows “Needs checking”, never Pass."
          />
          <div className="grid gap-3 p-5 sm:grid-cols-3 lg:grid-cols-5">
            {years.map((y) => (
              <MoneyField
                key={y}
                label={`FY ${y}`}
                paise={draft.turnoverByFy[y] ?? null}
                allowEmpty
                onChange={(v) => setTurnover(y, v)}
              />
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Registrations and certificates"
            description="A certificate that expires before a tender closes fails that check."
            actions={
              <Button
                size="sm"
                icon="plus"
                onClick={() =>
                  up({ registrations: [...draft.registrations, { type: '', number: null, validUntil: null }] })
                }
              >
                Add
              </Button>
            }
          />
          {fieldError('registrations') && (
            <p className="px-5 pt-3 text-[12.5px] text-bad">{fieldError('registrations')}</p>
          )}
          <ul className="divide-y divide-line">
            {draft.registrations.map((r, i) => (
              <li key={i} className="grid items-end gap-3 px-5 py-3 sm:grid-cols-[1fr_1fr_160px_auto]">
                <Field label="Type">
                  <Input
                    value={r.type}
                    onChange={(e) => setReg(i, { type: e.target.value })}
                    placeholder="Udyam (MSE)"
                  />
                </Field>
                <Field label="Number">
                  <Input value={r.number ?? ''} onChange={(e) => setReg(i, { number: e.target.value || null })} />
                </Field>
                <Field label="Valid until">
                  <Input
                    type="date"
                    value={r.validUntil ?? ''}
                    onChange={(e) => setReg(i, { validUntil: e.target.value || null })}
                  />
                </Field>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="x"
                  aria-label={`Remove ${r.type || 'registration'}`}
                  onClick={() => up({ registrations: draft.registrations.filter((_, j) => j !== i) })}
                />
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader
            title="Standing documents"
            description="Added to every checklist. “Expires before closing” is shown when relevant."
            actions={
              <Button
                size="sm"
                icon="plus"
                onClick={() => up({ standingDocuments: [...draft.standingDocuments, { title: '', expiresOn: null }] })}
              >
                Add
              </Button>
            }
          />
          <ul className="divide-y divide-line">
            {draft.standingDocuments.map((d, i) => (
              <li key={i} className="grid items-end gap-3 px-5 py-3 sm:grid-cols-[1fr_160px_auto]">
                <Field label="Document">
                  <Input value={d.title} onChange={(e) => setDoc(i, { title: e.target.value })} />
                </Field>
                <Field label="Expires on">
                  <Input
                    type="date"
                    value={d.expiresOn ?? ''}
                    onChange={(e) => setDoc(i, { expiresOn: e.target.value || null })}
                  />
                </Field>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="x"
                  aria-label={`Remove ${d.title || 'document'}`}
                  onClick={() => up({ standingDocuments: draft.standingDocuments.filter((_, j) => j !== i) })}
                />
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Completed projects" description="Used for similar-project experience." />
          <ul className="divide-y divide-line text-[13px]">
            {draft.projects.map((pr, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                <span>
                  <span className="font-medium">{pr.title}</span> <span className="text-muted">· {pr.client}</span>
                </span>
                <span className="text-muted">
                  {{ government: 'Government', psu: 'PSU', private: 'Private' }[pr.clientType]} ·{' '}
                  {formatINR(pr.valuePaise)}
                  {pr.completedOn ? ` · ${pr.completedOn}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="space-y-4 xl:sticky xl:top-6 xl:self-start">
        <Card>
          <CardHeader
            title={`Version ${p.data.version}`}
            description="Editing creates a new version. Open tenders are re-scored."
          />
          <div className="space-y-3 p-4">
            <FormErrorSummary errors={errors} fields={summaryFields(errors)} attempt={attempt} />
            <Field
              label="What changed"
              required
              error={errors.note}
              hint={`At least ${NOTE_MIN} characters, kept with the version`}
            >
              <Textarea
                id="profile-note"
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder="e.g. FY 2025-26 audited turnover added"
              />
            </Field>
            <Button variant="primary" className="w-full" disabled={!dirty} loading={busy === 'save'} onClick={save}>
              Save as version {p.data.version + 1}
            </Button>
            {dirty && (
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => {
                  setDraft(structuredClone(p.data!.data));
                  setErrors({});
                }}
              >
                Discard changes
              </Button>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="History" icon="history" />
          <ol className="divide-y divide-line text-[12.5px]">
            {p.data.history.map((h) => (
              <li key={h.version} className="px-4 py-2.5">
                <span className="font-medium">v{h.version}</span> · {h.note}
                <div className="text-faint">
                  {h.created_by ?? 'system'} · {formatIST(h.active_from)}
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

function MoneyField({
  label,
  paise,
  onChange,
  allowEmpty,
  error,
}: {
  label: string;
  paise: number | null;
  onChange: (v: number | null) => void;
  allowEmpty?: boolean;
  error?: string;
}) {
  const [text, setText] = useState(paise === null ? '' : formatINR(paise).replace('₹', ''));
  const [err, setErr] = useState('');
  useEffect(() => {
    setText(paise === null ? '' : formatINR(paise).replace('₹', ''));
  }, [paise]);
  return (
    <Field label={label} error={err || error} hint={paise === null ? 'Unknown' : undefined}>
      <Input
        value={text}
        invalid={!!(err || error)}
        onChange={(e) => setText(e.target.value)}
        placeholder={allowEmpty ? 'Unknown' : '5 lakh'}
        onBlur={() => {
          if (!text.trim()) {
            if (allowEmpty) onChange(null);
            return;
          }
          const a = parseIndianAmount(text);
          if (!a.ok) return setErr('Try “5 lakh” or “1,50,00,000”');
          setErr('');
          onChange(a.paise);
        }}
      />
    </Field>
  );
}

/** The shortest change note the server accepts (admin.controller.ts). */
const NOTE_MIN = 3;

/** Server error keys ("data.registrations.0.number") → a label a person recognises, for the error summary. */
const SECTION_LABEL: [string, string, string?][] = [
  ['data.name', 'Company name', 'profile-name'],
  ['data.incorporatedOn', 'Incorporated on'],
  ['data.mainSkills', 'Main skills'],
  ['data.relatedSkills', 'Related skills'],
  ['data.preferredValue', 'Preferred value range'],
  ['data.preferredStates', 'Preferred states'],
  ['data.onsiteStates', 'On-site states'],
  ['data.turnoverByFy', 'Turnover by financial year'],
  ['data.registrations', 'Registrations and certificates'],
  ['data.standingDocuments', 'Standing documents'],
  ['data.projects', 'Completed projects'],
  ['note', 'What changed', 'profile-note'],
];

function summaryFields(errors: Record<string, string>): Record<string, { label: string; id?: string }> {
  const out: Record<string, { label: string; id?: string }> = {};
  for (const key of Object.keys(errors)) {
    const hit = SECTION_LABEL.find(([prefix]) => key === prefix || key.startsWith(`${prefix}.`));
    if (!hit) continue;
    const row = /\.(\d+)(\.|$)/.exec(key.slice(hit[0].length));
    out[key] = { label: row ? `${hit[1]}, row ${Number(row[1]) + 1}` : hit[1], id: hit[2] };
  }
  return out;
}
