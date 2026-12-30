'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { formatIST, WORK_TYPE_LABEL, type ScorableWorkType } from '@tf/domain';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cx,
  ErrorState,
  Field,
  Input,
  LoadingRows,
  Notice,
  Textarea,
  useAction,
} from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';

// ---------- rules ----------

interface Rules {
  version: number;
  points: Record<string, Record<string, number>>;
  thresholds: Record<string, number>;
  terms: {
    software: Record<string, string[]>;
    hardware: string[];
    resale: string[];
    otherServices: string[];
    genericTitles: string[];
  };
  [k: string]: unknown;
}

interface Preview {
  compared: number;
  up: Moved[];
  down: Moved[];
  out: Moved[];
  scoreChanged: number;
}

interface Moved {
  id: string;
  title: string;
  oldTotal: number | null;
  newTotal: number;
  oldLevel: string;
  newLevel: string;
}

const POINT_LABEL: Record<string, string> = {
  workType: 'Work type',
  skills: 'Skills',
  value: 'Value',
  eligibility: 'Eligibility',
  timeLeft: 'Time left',
  location: 'Location',
  custom_build: 'Custom build',
  support: 'Support',
  testing_integration: 'Testing and integration',
  staffing: 'Staffing',
  mixed: 'Mixed',
  main: 'Main skill',
  related: 'Related skill',
  notStated: 'Not stated',
  unknownToCompany: 'Unknown to company',
  inRange: 'Inside range',
  nearRange: 'Within 2× / half',
  outside: 'Outside',
  pass: 'All pass',
  passRelaxation: 'Via relaxation',
  unknown: 'Something unknown',
  fail: 'Any fail',
  tenPlus: '10+ days',
  fiveToNine: '5–9 days',
  twoToFour: '2–4 days',
  underTwo: 'Under 2 days',
  none: 'No closing date',
  remoteOrPreferred: 'Remote or preferred state',
  onsiteElsewhere: 'On-site elsewhere',
};

export function RulesTab() {
  const r = useApi<{
    rules: Rules;
    history: { version: number; created_at: string; note: string; created_by: string | null }[];
  }>('/rules');
  const [draft, setDraft] = useState<Rules | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useAction();
  useEffect(() => {
    if (r.data) setDraft(structuredClone(r.data.rules));
  }, [r.data]);
  const dirty = !!draft && !!r.data && JSON.stringify(draft) !== JSON.stringify(r.data.rules);
  useEffect(() => setPreview(null), [draft]);
  if (r.error)
    return (
      <Card>
        <ErrorState error={r.error} onRetry={r.reload} />
      </Card>
    );
  if (!draft || !r.data)
    return (
      <Card>
        <LoadingRows rows={5} />
      </Card>
    );

  const setPoint = (group: string, key: string, v: number) =>
    setDraft((d) => ({ ...d!, points: { ...d!.points, [group]: { ...d!.points[group], [key]: v } } }));
  const setThreshold = (key: string, v: number) =>
    setDraft((d) => ({ ...d!, thresholds: { ...d!.thresholds, [key]: v } }));
  const maxTotal = Object.values(draft.points).reduce((a, g) => a + Math.max(...Object.values(g)), 0);

  const saveBlocker = !dirty
    ? 'No changes to save.'
    : !preview
      ? 'Preview the effect on the last 200 tenders before saving.'
      : note.trim().length < 3
        ? 'Describe the change in at least 3 characters to save.'
        : null;

  const runPreview = async () => {
    setErr(null);
    try {
      const p = await run('preview', () => api<Preview>('/rules/preview', { method: 'POST', json: draft }));
      if (p) setPreview(p);
    } catch (e) {
      if (e instanceof ApiError) setErr(Object.values(e.fieldErrors)[0] ?? e.message);
    }
  };
  const save = async () => {
    await run(
      'save',
      () =>
        api<{ version: number }>('/rules', {
          method: 'PUT',
          json: { rules: draft, note, expectedVersion: r.data!.rules.version },
        }),
      (x) => `Rules v${x.version} saved`,
    ).catch(() => undefined);
    setNote('');
    void r.reload();
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5">
        <Notice tone="neutral" icon="info">
          Rule changes are made by a person, previewed on the last 200 tenders, and saved as a new version. Each score
          uses one saved version from start to finish. Rules never change automatically.
        </Notice>
        <Card>
          <CardHeader
            title="Score points"
            description={
              <>
                Maximum possible:{' '}
                <span className={cx('num font-medium', maxTotal !== 100 && 'text-warn')}>{maxTotal}</span>
                {maxTotal !== 100 && ' (should be 100)'}
              </>
            }
          />
          <div className="grid gap-x-8 gap-y-5 p-5 md:grid-cols-2">
            {Object.entries(draft.points).map(([group, vals]) => (
              <fieldset key={group}>
                <legend className="mb-2 text-[13px] font-semibold">
                  {POINT_LABEL[group] ?? group}{' '}
                  <span className="num font-normal text-muted">max {Math.max(...Object.values(vals))}</span>
                </legend>
                <div className="space-y-1.5">
                  {Object.entries(vals).map(([k, v]) => (
                    <label key={k} className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="text-ink-2">
                        {(group === 'workType' ? WORK_TYPE_LABEL[k as ScorableWorkType] : null) ?? POINT_LABEL[k] ?? k}
                      </span>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={v}
                        onChange={(e) => setPoint(group, k, Number(e.target.value))}
                        className="h-8 w-20 text-right num"
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Alert levels and confidence" />
          <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                ['instantAlert', 'Instant alert score'],
                ['digest', 'Digest score'],
                ['closingSoonHours', 'Closing soon (hours)'],
                ['closingSoonMinPointsBeforeTime', 'Closing soon: min points before time left'],
                ['autoScoreConfidence', 'Work type confidence to score'],
                ['aiRejectConfidence', 'AI-only rejection confidence'],
                ['maxIndividualAlertsPerHour', 'Individual alerts per hour'],
              ] as const
            ).map(([k, label]) => (
              <Field key={k} label={label}>
                <Input
                  type="number"
                  step={k.includes('Confidence') ? 0.05 : 1}
                  value={draft.thresholds[k] ?? ''}
                  onChange={(e) => setThreshold(k, Number(e.target.value))}
                  className="num"
                />
              </Field>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Terms"
            description="Whole-word matching; short terms like ERP and MIS never match inside longer words. Non-software terms lower confidence and reject on the title only when no software term is present."
          />
          <div className="grid gap-4 p-5 md:grid-cols-2">
            {Object.entries(draft.terms.software).map(([k, list]) => (
              <TermList
                key={k}
                label={`Software: ${k}`}
                list={list}
                onChange={(l) =>
                  setDraft((d) => ({ ...d!, terms: { ...d!.terms, software: { ...d!.terms.software, [k]: l } } }))
                }
              />
            ))}
            <TermList
              label="Hardware"
              list={draft.terms.hardware}
              tone="bad"
              onChange={(l) => setDraft((d) => ({ ...d!, terms: { ...d!.terms, hardware: l } }))}
            />
            <TermList
              label="Resale"
              list={draft.terms.resale}
              tone="bad"
              onChange={(l) => setDraft((d) => ({ ...d!, terms: { ...d!.terms, resale: l } }))}
            />
            <TermList
              label="Other services"
              list={draft.terms.otherServices}
              tone="bad"
              onChange={(l) => setDraft((d) => ({ ...d!, terms: { ...d!.terms, otherServices: l } }))}
            />
            <TermList
              label="Generic titles (always read documents)"
              list={draft.terms.genericTitles}
              onChange={(l) => setDraft((d) => ({ ...d!, terms: { ...d!.terms, genericTitles: l } }))}
            />
          </div>
        </Card>
      </div>

      <div className="space-y-4 xl:sticky xl:top-6 xl:self-start">
        <Card>
          <CardHeader
            title={`Rules version ${r.data.rules.version}`}
            description={dirty ? 'Unsaved changes. Preview before saving.' : 'No changes'}
          />
          <div className="space-y-3 p-4">
            {err && (
              <Notice tone="bad" icon="alert">
                {err}
              </Notice>
            )}
            <Button className="w-full" icon="eye" disabled={!dirty} loading={busy === 'preview'} onClick={runPreview}>
              Preview on last 200 tenders
            </Button>
            {preview && (
              <div className="space-y-2 rounded-lg border border-line bg-canvas p-3 text-[12.5px]">
                <p className="text-muted">
                  {preview.compared} compared · {preview.scoreChanged} score changes
                </p>
                <MoveList label="Move up" tone="ok" items={preview.up} />
                <MoveList label="Move down" tone="warn" items={preview.down} />
                <MoveList label="Drop to dashboard only" tone="bad" items={preview.out} />
                {!preview.up.length && !preview.down.length && !preview.out.length && (
                  <p>No tender changes alert level.</p>
                )}
              </div>
            )}
            <Field label="What changed" required hint="At least 3 characters, kept with the version">
              <Textarea value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} rows={2} />
            </Field>
            <Button
              variant="primary"
              className="w-full"
              disabled={!!saveBlocker}
              aria-describedby={saveBlocker && dirty ? 'rules-save-why' : undefined}
              loading={busy === 'save'}
              onClick={save}
            >
              Save as version {r.data.rules.version + 1}
            </Button>
            {/* U-04: a disabled button says why, in words on the screen rather than a tooltip. */}
            {saveBlocker && dirty && (
              <p id="rules-save-why" className="text-[12.5px] text-muted">
                {saveBlocker}
              </p>
            )}
            {dirty && (
              <Button variant="ghost" className="w-full" onClick={() => setDraft(structuredClone(r.data!.rules))}>
                Discard
              </Button>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="History" icon="history" />
          <ol className="divide-y divide-line text-[12.5px]">
            {r.data.history.map((h) => (
              <li key={h.version} className="px-4 py-2.5">
                <span className="font-medium">v{h.version}</span> · {h.note}
                <div className="text-faint">
                  {h.created_by ?? 'system'} · {formatIST(h.created_at)}
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

function MoveList({ label, tone, items }: { label: string; tone: 'ok' | 'warn' | 'bad'; items: Moved[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="mb-1 font-medium">
        <Badge tone={tone}>{items.length}</Badge> {label}
      </p>
      <ul className="space-y-0.5">
        {items.slice(0, 6).map((m) => (
          <li key={m.id} className="truncate">
            <Link href={`/tenders/${m.id}`} className="hover:underline">
              {m.title}
            </Link>{' '}
            <span className="num text-muted">
              {m.oldTotal}→{m.newTotal}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TermList({
  label,
  list,
  onChange,
  tone,
}: {
  label: string;
  list: string[];
  onChange: (l: string[]) => void;
  tone?: 'bad';
}) {
  const [text, setText] = useState(list.join(', '));
  useEffect(() => setText(list.join(', ')), [list]);
  return (
    <Field label={label}>
      <Textarea
        value={text}
        rows={3}
        className={cx('text-[12.5px]', tone === 'bad' && 'bg-bad-soft/30')}
        onChange={(e) => setText(e.target.value)}
        onBlur={() =>
          onChange(
            text
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          )
        }
      />
    </Field>
  );
}
