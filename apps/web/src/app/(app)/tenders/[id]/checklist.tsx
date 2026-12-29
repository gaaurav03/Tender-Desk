'use client';

import { useState } from 'react';
import { formatIST } from '@tf/domain';
import { useCan, useSession } from '@/components/session';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Checkbox,
  cx,
  Dialog,
  EmptyState,
  Field,
  Input,
  Textarea,
  useAction,
} from '@/components/ui';
import { api } from '@/lib/api';
import type { ChecklistItem, TenderDetail } from '@/lib/types';

// ---------- checklist ----------

export function ChecklistPanel({ d, onChanged }: { d: TenderDetail; onChanged: () => void }) {
  const me = useSession().data;
  const canReview = useCan('reviewer');
  const canAct = useCan('member');
  const [title, setTitle] = useState('');
  const [waiving, setWaiving] = useState<ChecklistItem | null>(null);
  const [waiveReason, setWaiveReason] = useState('');
  const { busy, run } = useAction();
  const canEdit = (i: ChecklistItem) =>
    canAct && (canReview || d.tender.assignee_id === me?.user.id || i.assignee_id === me?.user.id);
  const closing = d.tender.closing_at ? new Date(d.tender.closing_at) : null;

  const update = async (i: ChecklistItem, patch: Record<string, unknown>) => {
    await run(`item:${i.id}`, () =>
      api(`/checklist-items/${i.id}`, { method: 'PATCH', json: { expectedVersion: i.version, ...patch } }),
    ).catch(() => undefined);
    onChanged();
  };
  const add = async () => {
    if (title.trim().length < 2) return;
    await run(
      'add',
      () => api(`/tenders/${d.tender.id}/checklist`, { method: 'POST', json: { title, required: true } }),
      'Item added',
    ).catch(() => undefined);
    setTitle('');
    onChanged();
  };

  const items = d.checklist;
  const required = items.filter((i) => i.required && i.state !== 'no_longer_listed');
  const done = required.filter((i) => i.state !== 'todo').length;

  return (
    <Card>
      <CardHeader
        title="Document checklist"
        description="Built from the tender’s required documents plus the company’s standing documents. A re-read never deletes someone’s work."
        icon="check"
        actions={
          items.length ? (
            <span className="num text-[13px] font-medium">
              {done}/{required.length} done
            </span>
          ) : undefined
        }
      />
      {items.length > 0 && (
        <div className="px-5 pt-3">
          <div className="h-1.5 overflow-hidden rounded-full bg-sunken">
            <div
              className="h-full rounded-full bg-ok transition-all"
              style={{ width: `${required.length ? (done / required.length) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}
      {items.length === 0 ? (
        <EmptyState icon="check" title="No checklist yet">
          The checklist is created when the team marks the tender Interested.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-line pt-2">
          {items.map((i) => {
            const expiresBefore = i.expires_on && closing && new Date(i.expires_on).getTime() < closing.getTime();
            const gone = i.state === 'no_longer_listed';
            return (
              <li key={i.id} className={cx('flex items-start gap-3 px-5 py-2.5', gone && 'opacity-60')}>
                <Checkbox
                  checked={i.state === 'done'}
                  disabled={!canEdit(i) || gone || i.state === 'waived' || busy === `item:${i.id}`}
                  onChange={(v) => update(i, { state: v ? 'done' : 'todo' })}
                  label={<span className="sr-only">Done</span>}
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={cx(
                      'text-[13.5px]',
                      i.state === 'done' && 'text-muted line-through decoration-line-strong',
                      i.state === 'waived' && 'text-muted',
                    )}
                  >
                    {i.title}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted">
                    <span>
                      {i.origin === 'tender'
                        ? `From the tender${i.source_page ? `, page ${i.source_page}` : ''}`
                        : i.origin === 'standing'
                          ? 'Company document'
                          : 'Added by a person'}
                    </span>
                    {!i.required && <span>Optional</span>}
                    {i.expires_on && (
                      <span className={expiresBefore ? 'font-medium text-bad' : ''}>
                        {expiresBefore ? 'Expires before closing' : 'Valid until'}{' '}
                        {formatIST(i.expires_on).split(',')[0]}
                      </span>
                    )}
                    {i.state === 'waived' && <Badge tone="neutral">Waived: {i.waive_reason}</Badge>}
                    {gone && <Badge tone="neutral">No longer listed</Badge>}
                    {i.assignee_name && <span>· {i.assignee_name}</span>}
                  </div>
                </div>
                {canEdit(i) &&
                  !gone &&
                  (i.state === 'waived' ? (
                    <Button size="sm" variant="ghost" onClick={() => update(i, { state: 'todo' })}>
                      Undo waive
                    </Button>
                  ) : (
                    i.state === 'todo' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setWaiving(i);
                          setWaiveReason('');
                        }}
                      >
                        Waive
                      </Button>
                    )
                  ))}
              </li>
            );
          })}
        </ul>
      )}
      {canAct && (
        <form
          className="flex gap-2 border-t border-line px-5 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add an item, e.g. Signed MAF from OEM"
            aria-label="New checklist item"
          />
          <Button type="submit" icon="plus" loading={busy === 'add'} disabled={title.trim().length < 2}>
            Add
          </Button>
        </form>
      )}
      <Dialog
        open={!!waiving}
        onClose={() => setWaiving(null)}
        size="sm"
        title="Waive this item"
        description={waiving?.title}
        footer={
          <>
            <Button onClick={() => setWaiving(null)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={waiveReason.trim().length < 3}
              onClick={async () => {
                if (waiving) await update(waiving, { state: 'waived', waiveReason });
                setWaiving(null);
              }}
            >
              Waive
            </Button>
          </>
        }
      >
        <Field label="Reason" required hint="Waived items count as done for “Ready for approval”.">
          <Textarea value={waiveReason} onChange={(e) => setWaiveReason(e.target.value)} rows={2} autoFocus />
        </Field>
      </Dialog>
    </Card>
  );
}
