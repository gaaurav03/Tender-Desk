'use client';

import { useState } from 'react';
import { formatIST } from '@tf/domain';
import { useCan, useIsGuest } from '@/components/session';
import { Button, Card, CardHeader, Dialog, Field, Skeleton, Textarea, useAction } from '@/components/ui';
import { api } from '@/lib/api';
import type { TenderDetail } from '@/lib/types';

export function SideTools({ d, onChanged }: { d: TenderDetail; onChanged: () => void }) {
  const canReview = useCan('reviewer');
  const canAct = useCan('member');
  const guest = useIsGuest();
  const [remind, setRemind] = useState(false);
  const [note, setNote] = useState('');
  const { busy, run } = useAction();
  const feedback = async (relevant: boolean) => {
    await run(
      'fb',
      () => api(`/tenders/${d.tender.id}/feedback`, { method: 'POST', json: { relevant } }),
      'Thanks. Feedback is reviewed weekly; rules never change automatically.',
    ).catch(() => undefined);
    onChanged();
  };
  const sendReminder = async () => {
    await run(
      'remind',
      () =>
        api<{ sent: string[]; limited: string[] }>(`/tenders/${d.tender.id}/reminders`, {
          method: 'POST',
          json: { note: note || undefined },
        }),
      (r) =>
        r.sent.length
          ? `Reminder sent to ${r.sent.join(', ')}`
          : `Already reminded in the last 2 hours: ${r.limited.join(', ')}`,
    ).catch(() => undefined);
    setRemind(false);
    setNote('');
    onChanged();
  };
  const myFeedback = d.feedback[0];
  return (
    <>
      {canAct && (
        <Card>
          <div className="space-y-3 p-4">
            {canReview && (
              <Button
                className="w-full"
                icon="bell"
                onClick={() => setRemind(true)}
                disabled={!d.tender.assignee_id}
                title={!d.tender.assignee_id ? 'Assign someone first' : undefined}
              >
                Send reminder
              </Button>
            )}
            {canReview && !d.tender.assignee_id && (
              <p className="-mt-1 text-[12px] text-muted">Assign someone to send a reminder.</p>
            )}
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-muted">Was this match right?</p>
              <div className="grid grid-cols-2 gap-2">
                <Button size="sm" icon="check" loading={busy === 'fb'} onClick={() => feedback(true)}>
                  Relevant
                </Button>
                <Button size="sm" icon="x" loading={busy === 'fb'} onClick={() => feedback(false)}>
                  Not relevant
                </Button>
              </div>
              {myFeedback && (
                <p className="mt-1.5 text-[12px] text-muted">
                  Last: {myFeedback.relevant ? 'Relevant' : 'Not relevant'} by {myFeedback.user_name}
                </p>
              )}
            </div>
          </div>
        </Card>
      )}
      <Card>
        <CardHeader title="Following" icon="users" />
        <div className="px-4 py-3 text-[13px]">
          {d.followers.length ? (
            <ul className="space-y-1">
              {d.followers.map((f) => (
                <li key={f.id} className="flex justify-between">
                  <span>{f.name}</span>
                  <span className="text-[12px] text-muted">{f.reason}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">{guest ? 'Hidden in the guest view.' : 'Nobody yet.'}</p>
          )}
          <p className="mt-2 text-[12px] text-muted">
            Followers hear about date changes and cancellations immediately.
          </p>
        </div>
      </Card>
      <Card>
        <CardHeader title="Sources" icon="link" />
        <ul className="divide-y divide-line text-[13px]">
          {d.sightings.map((s) => (
            <li key={`${s.source_id}:${s.source_ref}`} className="px-4 py-2.5">
              <p className="font-medium">
                {s.source_name}
                {s.label ? <span className="font-normal text-muted"> · {s.label}</span> : null}
              </p>
              <p className="text-[12px] text-muted">First seen {formatIST(s.first_seen_at)}</p>
              {s.url && (
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[12px] font-medium text-brand hover:underline"
                >
                  Portal page
                </a>
              )}
              {s.url_withheld && (
                <p className="text-[12px] text-muted">
                  Sample portal page: it runs inside the demo, so it has no link.
                </p>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Dialog
        open={remind}
        onClose={() => setRemind(false)}
        size="sm"
        title="Send a reminder"
        description={`To ${d.tender.assignee_name ?? 'the assignee'} on WhatsApp. Works once every 2 hours per person.`}
        footer={
          <>
            <Button onClick={() => setRemind(false)}>Cancel</Button>
            <Button variant="primary" icon="send" loading={busy === 'remind'} onClick={sendReminder}>
              Send
            </Button>
          </>
        }
      >
        <Field label="Note (optional)">
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="e.g. Please upload the turnover certificate today"
            maxLength={300}
          />
        </Field>
      </Dialog>
    </>
  );
}

export function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading tender">
      <Skeleton className="mb-4 h-4 w-20" />
      <Skeleton className="h-4 w-64" />
      <Skeleton className="mt-3 h-7 w-3/4" />
      <Skeleton className="mt-2 h-4 w-1/3" />
      <div className="mt-5 grid grid-cols-2 gap-4 rounded-xl border border-line bg-surface p-4 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i}>
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-2 h-6 w-28" />
          </div>
        ))}
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_300px]">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-56 rounded-xl" />
      </div>
    </div>
  );
}
