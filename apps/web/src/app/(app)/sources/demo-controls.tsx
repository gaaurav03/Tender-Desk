'use client';

import { useState } from 'react';
import { Icon } from '@/components/icons';
import { Button, Card, CardHeader, cx, ErrorState, Input, Select, useAction } from '@/components/ui';
import { api, useApi } from '@/lib/api';

/** A portal the sample server stands in for, as the API reports it. `key` is the source ID. */
interface SamplePortal {
  key: string;
  label: string;
  kind: 'main' | 'state';
  scenario: string;
  queued: number;
}
interface PortalState {
  queued: { id: number; bidNumber: string; title: string }[];
  portals: SamplePortal[];
}
const MODES = [
  { value: 'normal', label: 'Normal' },
  { value: 'captcha', label: 'Captcha page' },
  { value: 'login', label: 'Login page' },
  { value: 'empty', label: 'Empty page (zero rows)' },
  { value: 'error', label: 'Server error (503)' },
] as const;

/**
 * Demo controls for the sample portal server, so the failure drills work on a hosted demo that has no
 * terminal. They change what the stand-in portals return; the system then reacts exactly as it would
 * to the real thing. Not a product feature.
 */
/** A guest gets the publish column only: drills and date moves would change the demo for everyone (D-013). */
export function DemoControls({ onDone, publishOnly = false }: { onDone: () => void; publishOnly?: boolean }) {
  const st = useApi<PortalState>('/demo/portal', { refreshMs: 15_000 });
  const { busy, run } = useAction();
  const portals = st.data?.portals ?? [];
  const main = portals.find((p) => p.kind === 'main');
  const [picked, setPortal] = useState<string | null>(null);
  const portal = picked ?? main?.key ?? '';
  const labelOf = (key: string) => portals.find((p) => p.key === key)?.label ?? key;
  const [mode, setMode] = useState<(typeof MODES)[number]['value']>('captcha');
  const [bid, setBid] = useState('GEM/2026/B/7704518');
  const [shift, setShift] = useState('48');
  if (st.error?.status === 404) return null; // pointed at a real portal: no demo controls
  const send = (key: string, json: object, ok: string) =>
    run(key, () => api('/demo/portal', { method: 'POST', json }), ok)
      .then(() => {
        void st.reload();
        onDone();
      })
      .catch(() => undefined);
  const broken = portals.filter((p) => p.scenario !== 'normal');
  return (
    <Card>
      <CardHeader
        title="Demo controls: sample portals"
        icon="zap"
        description={
          publishOnly
            ? 'Publish a held-back sample tender and watch the system find it, read it and score it within about a minute. Failure drills need an admin.'
            : 'These change what the stand-in portals return. The system then finds, alerts and pauses exactly as it would with the real portals. Admins only.'
        }
      />
      {st.error && <ErrorState error={st.error} onRetry={st.reload} compact />}
      {broken.length > 0 && (
        <div className="border-b border-line px-5 py-2.5 text-[13px] text-bad">
          <Icon name="alert" size={13} className="mr-1 inline" />
          Returning a failure now:{' '}
          {broken
            .map((p) => `${p.label} (${MODES.find((m) => m.value === p.scenario)?.label ?? p.scenario})`)
            .join(', ')}
          . Set it back to Normal, then resume the source above with a reason.
        </div>
      )}
      <div className={cx('grid gap-px bg-line [&>*]:min-w-0', !publishOnly && 'md:grid-cols-3')}>
        <div className="space-y-2.5 bg-surface px-5 py-4">
          <p className="text-[13.5px] font-medium">Publish a new tender</p>
          <p className="text-[12.5px] text-muted">
            The next check finds it, reads its documents, scores it and alerts the team within about a minute.
          </p>
          <div>
            <Button
              size="sm"
              variant="primary"
              icon="plus"
              loading={busy === 'publish'}
              disabled={!st.data?.queued.length}
              onClick={() =>
                send(
                  'publish',
                  { action: 'publish' },
                  `Published on the sample ${main?.label}. Watch WhatsApp and Home.`,
                )
              }
            >
              {st.data?.queued.length
                ? `Publish next ${main?.label ?? ''} bid (${st.data.queued.length} left)`
                : `No ${main?.label ?? ''} bids left`}
            </Button>
            {st.data?.queued[0] && <p className="mt-1.5 text-[12px] text-muted">Next: {st.data.queued[0].title}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {portals
              .filter((p) => p.kind === 'state')
              .map((p) => (
                <Button
                  key={p.key}
                  size="sm"
                  icon="plus"
                  loading={busy === `pub:${p.key}`}
                  disabled={!p.queued}
                  onClick={() =>
                    send(
                      `pub:${p.key}`,
                      { action: 'publish-state', portal: p.key },
                      `Published on the sample ${p.label} portal`,
                    )
                  }
                >
                  {p.label} ({p.queued} left)
                </Button>
              ))}
          </div>
        </div>
        {!publishOnly && (
          <>
            <div className="space-y-2.5 bg-surface px-5 py-4">
              <p className="text-[13.5px] font-medium">Break or fix a portal</p>
              <p className="text-[12.5px] text-muted">
                A captcha or login page pauses the source and alerts the admin. Zero rows or a 503 fails the run without
                closing any tender.
              </p>
              <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                <Select aria-label="Portal" value={portal} onChange={(e) => setPortal(e.target.value)}>
                  {portals.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="What the portal returns"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as typeof mode)}
                >
                  {MODES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                size="sm"
                variant={mode === 'normal' ? 'secondary' : 'danger'}
                loading={busy === 'scenario'}
                onClick={() =>
                  send(
                    'scenario',
                    { action: 'scenario', portal, mode },
                    mode === 'normal'
                      ? `${labelOf(portal)} is back to normal`
                      : `${labelOf(portal)} now returns: ${MODES.find((m) => m.value === mode)!.label}. Press Run now on it below.`,
                  )
                }
              >
                {mode === 'normal' ? `Set ${labelOf(portal)} back to normal` : `Make ${labelOf(portal)} return this`}
              </Button>
            </div>
            <div className="space-y-2.5 bg-surface px-5 py-4">
              <p className="text-[13.5px] font-medium">Issue a change notice</p>
              <p className="text-[12.5px] text-muted">
                Moves a GeM bid&apos;s closing date. The next check saves a new version, replaces reminders and tells
                followers.
              </p>
              <div className="grid grid-cols-[1fr_96px] gap-2 [&>*]:min-w-0">
                <Input
                  aria-label="GeM bid number"
                  value={bid}
                  onChange={(e) => setBid(e.target.value)}
                  placeholder="GEM/2026/B/…"
                />
                <Select aria-label="Move the closing date" value={shift} onChange={(e) => setShift(e.target.value)}>
                  <option value="48">+2 days</option>
                  <option value="24">+1 day</option>
                  <option value="-24">−1 day</option>
                  <option value="-48">−2 days</option>
                </Select>
              </div>
              <Button
                size="sm"
                icon="calendar"
                loading={busy === 'corrigendum'}
                disabled={bid.trim().length < 3}
                onClick={() =>
                  send(
                    'corrigendum',
                    { action: 'corrigendum', bid, shiftHours: Number(shift) },
                    'Change notice issued. The next check picks it up.',
                  )
                }
              >
                Issue change notice
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
