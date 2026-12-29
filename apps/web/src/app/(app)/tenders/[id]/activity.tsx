'use client';

import { useState } from 'react';
import { formatINR, formatIST, REMINDER_LABEL, TEAM_STATUS_LABEL, type TeamStatus } from '@tf/domain';
import { useIsGuest } from '@/components/session';
import { DateIST } from '@/components/tender-bits';
import { Avatar, Badge, Button, Card, CardHeader, Textarea, useAction } from '@/components/ui';
import { api } from '@/lib/api';
import type { TenderDetail } from '@/lib/types';
import { FACT_LABEL } from './facts';

// ---------- activity ----------

const DATE_FIELDS = new Set([
  'closing_at',
  'opening_at',
  'start_at',
  'published_at',
  'prebid_at',
  'query_deadline_at',
  'submitted_at',
]);

function fmtChange(field: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return 'Not stated';
  if (DATE_FIELDS.has(field) && typeof v === 'string') return formatIST(v);
  if (field.endsWith('_paise') && typeof v === 'number') return formatINR(v);
  if (field === 'team_status') return TEAM_STATUS_LABEL[v as TeamStatus] ?? String(v);
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

const REASON_LABEL: Record<string, string> = {
  first_seen: 'First seen',
  listing_update: 'Portal listing changed',
  corrigendum: 'Change notice',
  document_read: 'Document read',
  fact_correction: 'Fact corrected',
  team: 'Team update',
  merge: 'Joined',
  added_by_hand: 'Added by hand',
  assignee_deactivated: 'Assignee deactivated',
  system: 'System',
};

export function ActivityPanel({ d, onChanged }: { d: TenderDetail; onChanged: () => void }) {
  const guest = useIsGuest();
  const [body, setBody] = useState('');
  const { busy, run } = useAction();
  const post = async () => {
    if (!body.trim()) return;
    await run('comment', () => api(`/tenders/${d.tender.id}/comments`, { method: 'POST', json: { body } })).catch(
      () => undefined,
    );
    setBody('');
    onChanged();
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Comments" icon="chat" />
        {d.comments.length === 0 && (
          <p className="px-5 pt-4 text-[13px] text-muted">
            {guest ? 'Team comments are hidden in the guest view.' : 'No comments yet.'}
          </p>
        )}
        <ul className="space-y-4 px-5 pt-4">
          {d.comments.map((c) => (
            <li key={c.id} className="flex gap-3">
              <Avatar name={c.user_name} size={28} />
              <div className="min-w-0">
                <p className="text-[12.5px]">
                  <span className="font-medium">{c.user_name}</span>{' '}
                  <span className="text-muted">· {formatIST(c.created_at)}</span>
                </p>
                <p className="mt-0.5 whitespace-pre-wrap text-[13.5px] text-ink-2">{c.body}</p>
              </div>
            </li>
          ))}
        </ul>
        {guest ? (
          <div className="pb-4" />
        ) : (
          <form
            className="mt-4 flex flex-col gap-2 border-t border-line px-5 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              void post();
            }}
          >
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={2}
              placeholder="Add a comment for the team"
              aria-label="Comment"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void post();
              }}
            />
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-faint">Ctrl + Enter to post</span>
              <Button type="submit" size="sm" variant="primary" loading={busy === 'comment'} disabled={!body.trim()}>
                Post
              </Button>
            </div>
          </form>
        )}
      </Card>

      <Card>
        <CardHeader title="Decision history" icon="flag" description="Never edited or deleted." />
        {d.decisions.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-muted">No decisions yet.</p>
        ) : (
          <ol className="space-y-3 px-5 py-4">
            {d.decisions.map((x, i) => (
              <li key={i} className="flex gap-3 text-[13px]">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ink-2" />
                <div>
                  <p>
                    <span className="font-medium">{TEAM_STATUS_LABEL[x.from_status]}</span> →{' '}
                    <span className="font-medium">{TEAM_STATUS_LABEL[x.to_status]}</span>{' '}
                    <span className="text-muted">
                      by {x.user_name ?? 'the system'} via {x.channel}
                    </span>
                  </p>
                  {x.reason && <p className="text-muted">Reason: {x.reason.replace(/_/g, ' ')}</p>}
                  <p className="text-[12px] text-faint">{formatIST(x.created_at)}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card>
        <CardHeader title="Change history" icon="history" description="Every version with old and new values." />
        <ol className="divide-y divide-line">
          {d.versions.map((v) => (
            <li key={v.version} className="px-5 py-3">
              <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                <Badge tone={v.reason === 'corrigendum' ? 'warn' : 'neutral'}>v{v.version}</Badge>
                <span className="font-medium">{REASON_LABEL[v.reason] ?? v.reason}</span>
                <span className="text-muted">
                  {v.actor_name ? `by ${v.actor_name} · ` : ''}
                  {formatIST(v.seen_at)}
                </span>
              </div>
              <ul className="mt-1.5 space-y-0.5 text-[12.5px]">
                {v.changes
                  .filter((c) => c.field !== 'first_seen')
                  .map((c, i) => (
                    <li key={i} className="text-ink-2">
                      <span className="text-muted">{FACT_LABEL[c.field] ?? c.field.replace(/_/g, ' ')}:</span>{' '}
                      <span className="text-faint line-through">{fmtChange(c.field, c.old)}</span> →{' '}
                      <span className="font-medium">{fmtChange(c.field, c.new)}</span>
                    </li>
                  ))}
              </ul>
            </li>
          ))}
        </ol>
      </Card>

      <Card>
        <CardHeader title="Messages and reminders" icon="bell" />
        <div className="grid gap-5 px-5 py-4 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-[12px] font-medium text-muted">Upcoming reminders</h3>
            {d.reminders.length === 0 ? (
              <p className="text-[13px] text-muted">None scheduled.</p>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {d.reminders.map((r) => (
                  <li key={r.id} className="flex justify-between gap-2">
                    <span>{REMINDER_LABEL[r.type as keyof typeof REMINDER_LABEL] ?? r.type}</span>
                    <span className="num text-muted">
                      <DateIST at={r.due_at} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 text-[12px] font-medium text-muted">Sent</h3>
            {d.messages.length === 0 ? (
              <p className="text-[13px] text-muted">No messages yet.</p>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {d.messages.slice(0, 10).map((m, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="truncate">
                      {m.type.replace(/_/g, ' ')} → {m.recipient ?? '—'}{' '}
                      <span className="text-faint">({m.channel})</span>
                    </span>
                    <Badge
                      tone={
                        m.state === 'delivered' || m.state === 'read'
                          ? 'ok'
                          : m.state === 'failed'
                            ? 'bad'
                            : m.state === 'held'
                              ? 'warn'
                              : 'neutral'
                      }
                    >
                      {m.state}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
