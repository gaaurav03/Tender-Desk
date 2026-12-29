'use client';

import { useEffect, useState } from 'react';
import { SKIP_REASON_LABEL, SKIP_REASONS, type SkipReason } from '@tf/domain';
import { Button, Dialog, Field, Select, Textarea, useAction } from '@/components/ui';
import { api, useApi, type Page } from '@/lib/api';
import type { UserLite } from '@/lib/types';

export function BulkDialog({
  mode,
  ids,
  onClose,
  onDone,
}: {
  mode: 'assign' | 'skip' | null;
  ids: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const users = useApi<Page<UserLite>>(mode === 'assign' ? '/users' : null);
  const [assignee, setAssignee] = useState('');
  const [reasonCode, setReasonCode] = useState<SkipReason | ''>('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAction();
  useEffect(() => {
    setError(null);
    setReasonCode('');
    setReason('');
  }, [mode]);
  const submit = async () => {
    if (mode === 'skip' && !reasonCode) return setError('Bulk skip needs one shared reason');
    const r = await run(
      'bulk',
      () =>
        api<{ results: { ok: boolean; message?: string }[] }>('/tenders/bulk', {
          method: 'POST',
          json: {
            ids,
            action: mode,
            assigneeId: assignee || null,
            reasonCode: reasonCode || undefined,
            reason: reason || undefined,
          },
        }),
      (x) => {
        const failed = x.results.filter((y) => !y.ok).length;
        return failed
          ? `${x.results.length - failed} updated, ${failed} not allowed`
          : `${x.results.length} tenders updated`;
      },
    ).catch(() => undefined);
    if (r) onDone();
  };
  return (
    <Dialog
      open={!!mode}
      onClose={onClose}
      title={mode === 'assign' ? `Assign ${ids.length} tenders` : `Skip ${ids.length} tenders`}
      description={
        mode === 'skip'
          ? 'One shared reason is saved with each decision.'
          : 'The assignee gets a WhatsApp message for each tender.'
      }
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy === 'bulk'} onClick={submit}>
            {mode === 'assign' ? 'Assign' : 'Skip tenders'}
          </Button>
        </>
      }
    >
      {mode === 'assign' ? (
        <Field label="Assignee">
          <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Unassigned</option>
            {users.data?.items
              .filter((u) => u.active !== false)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role})
                </option>
              ))}
          </Select>
        </Field>
      ) : (
        <div className="space-y-3">
          <Field label="Reason" required error={error ?? undefined}>
            <Select
              value={reasonCode}
              invalid={!!error}
              onChange={(e) => {
                setReasonCode(e.target.value as SkipReason);
                setError(null);
              }}
            >
              <option value="">Choose a reason</option>
              {SKIP_REASONS.map((r) => (
                <option key={r} value={r}>
                  {SKIP_REASON_LABEL[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Note (optional)">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
          </Field>
        </div>
      )}
    </Dialog>
  );
}
