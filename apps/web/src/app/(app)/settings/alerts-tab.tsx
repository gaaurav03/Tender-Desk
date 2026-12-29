'use client';

import { useEffect, useState } from 'react';
import { formatINR } from '@tf/domain';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  cx,
  ErrorState,
  Input,
  LoadingRows,
  useAction,
} from '@/components/ui';
import { api, useApi } from '@/lib/api';

// ---------- alerts and limits ----------

interface SettingsData {
  settings: Record<string, Record<string, number | boolean | Record<string, number>>>;
  aiSpentTodayPaise: number;
  aiCalls: { provider: string; model: string; n: number; paise: number }[];
  messages: { channel: string; state: string; n: number }[];
  reader: { kind: 'claude' | 'rules'; model: string | null };
}

const SETTING_LABEL: Record<string, Record<string, string>> = {
  ai: { dailyCapPaise: 'Daily AI spending cap (paise)', paused: 'AI reading paused' },
  alerts: {
    alertWaitMinutes: 'Wait for document reading (minutes)',
    manualReminderHours: 'Manual reminder limit (hours)',
    helpEveryHours: 'Help message at most every (hours)',
    reviewQueueAlertHours: 'Review item alert after (working hours)',
    catchupInstantDays: 'Catch-up: instant alerts for closing within (days)',
  },
  health: {
    maxRejectedPercent: 'Invalid rows before failure (%)',
    maxTotalChangePercent: 'Portal total change before failure (%)',
    noNewTenderMinutes: 'No new GeM tender alarm (minutes)',
    maxPagesPerRun: 'Page cap per fast check',
    consecutiveFailuresToPause: 'Failed runs before pausing',
  },
  schedules: {
    fastMinutes: 'Fast check (minutes)',
    keywordMinutes: 'Keyword check (minutes)',
    followedMinutes: 'Followed tenders recheck (minutes)',
    followedFinalMinutes: 'Recheck in last 48 hours (minutes)',
  },
  whatsapp: {
    fallbackAfterMinutes: 'Email fallback after (minutes)',
    deliveryTimeoutMinutes: 'No delivery update before email (minutes)',
  },
};

export function AlertsTab() {
  const s = useApi<SettingsData>('/settings');
  const { busy, run } = useAction();
  const [draft, setDraft] = useState<SettingsData['settings'] | null>(null);
  useEffect(() => {
    if (s.data) setDraft(structuredClone(s.data.settings));
  }, [s.data]);
  if (s.error)
    return (
      <Card>
        <ErrorState error={s.error} onRetry={s.reload} />
      </Card>
    );
  if (!draft || !s.data)
    return (
      <Card>
        <LoadingRows rows={4} />
      </Card>
    );
  const cap = Number(draft.ai?.dailyCapPaise ?? 0);
  const pct = cap ? Math.min(100, (s.data.aiSpentTodayPaise / cap) * 100) : 0;
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="AI spending today"
          icon="sparkle"
          description="At 80% the admin is warned. At 100% AI reading pauses; collection continues with title rules and basic alerts."
        />
        <div className="px-5 py-4">
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="num font-semibold">{formatINR(s.data.aiSpentTodayPaise)}</span>
            <span className="num text-muted">of {formatINR(cap)}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken">
            <div
              className={cx('h-full rounded-full', pct >= 100 ? 'bg-bad' : pct >= 80 ? 'bg-warn' : 'bg-ok')}
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-3 text-[13px]">
            {s.data.reader.kind === 'claude' ? (
              <>
                Documents are read by <span className="font-medium">Claude ({s.data.reader.model})</span>
                {draft.ai?.paused ? ', paused: the rule-based reader stands in.' : '.'}
              </>
            ) : (
              <>
                Documents are read by the <span className="font-medium">rule-based reader</span>: no ANTHROPIC_API_KEY
                is set. Every fact still needs a quote found on its page.
              </>
            )}
          </p>
          <p className="mt-1 text-[12px] text-muted">
            {s.data.aiCalls.length
              ? s.data.aiCalls
                  .map((c) => `${c.provider}/${c.model}: ${c.n} calls, ${formatINR(c.paise)} (7 days)`)
                  .join(' · ')
              : 'No AI calls in 7 days.'}
          </p>
        </div>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        {Object.entries(SETTING_LABEL).map(([group, labels]) => (
          <Card key={group}>
            <CardHeader
              title={
                {
                  ai: 'AI',
                  alerts: 'Alerts and reminders',
                  health: 'Silent-failure detection',
                  schedules: 'Schedules',
                  whatsapp: 'WhatsApp delivery',
                }[group] ?? group
              }
              actions={
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy === group}
                  disabled={JSON.stringify(draft[group]) === JSON.stringify(s.data!.settings[group])}
                  onClick={() =>
                    run(group, () => api(`/settings/${group}`, { method: 'PUT', json: draft[group] }), 'Saved')
                      .then(() => s.reload())
                      .catch(() => undefined)
                  }
                >
                  Save
                </Button>
              }
            />
            <div className="space-y-2.5 p-5">
              {Object.entries(labels).map(([k, label]) => {
                const v = draft[group]?.[k];
                return typeof v === 'boolean' ? (
                  <Checkbox
                    key={k}
                    checked={v}
                    onChange={(x) => setDraft((d) => ({ ...d!, [group]: { ...d![group], [k]: x } }))}
                    label={label}
                  />
                ) : (
                  <label key={k} className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="text-ink-2">{label}</span>
                    <Input
                      type="number"
                      min={0}
                      value={typeof v === 'number' ? v : ''}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d!, [group]: { ...d![group], [k]: Number(e.target.value) } }))
                      }
                      className="h-8 w-28 text-right num"
                    />
                  </label>
                );
              })}
            </div>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader
          title="Messages (30 days)"
          icon="chat"
          description="About ₹0.115 per utility message in India plus 18% GST; confirm against Meta’s current rate card."
        />
        <div className="flex flex-wrap gap-2 px-5 py-4">
          {s.data.messages.map((m) => (
            <Badge
              key={`${m.channel}-${m.state}`}
              tone={m.state === 'failed' ? 'bad' : m.state === 'delivered' || m.state === 'read' ? 'ok' : 'neutral'}
            >
              {m.channel} · {m.state}: {m.n}
            </Badge>
          ))}
        </div>
      </Card>
    </div>
  );
}
