'use client';

import { PersonEditDialog, WhatsAppBadge } from '@/components/person-edit';
import { useState } from 'react';
import { useSession } from '@/components/session';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  cx,
  Dialog,
  ErrorState,
  Field,
  Input,
  LoadingRows,
  Select,
  useAction,
} from '@/components/ui';
import { LoadMore } from '@/components/load-more';
import { api, ApiError, usePagedApi } from '@/lib/api';
import type { UserLite } from '@/lib/types';

// ---------- users ----------

interface FullUser extends UserLite {
  email: string;
  phone: string | null;
  quiet_start: string;
  quiet_end: string;
  whatsapp_consent: boolean;
  whatsapp_opted_out_at: string | null;
  active: boolean;
}

export function UsersTab() {
  const users = usePagedApi<FullUser>('/users');
  const me = useSession().data;
  const { busy, run } = useAction();
  const [invite, setInvite] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', phone: '', role: 'member' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<FullUser | null>(null);
  const [editing, setEditing] = useState<FullUser | null>(null);
  const update = (u: FullUser, patch: Record<string, unknown>, msg: string) =>
    run(`u:${u.id}`, () => api(`/users/${u.id}`, { method: 'PUT', json: patch }), msg)
      .then(() => users.reload())
      .catch(() => undefined);
  const sorted = users.items;
  return (
    <Card>
      <CardHeader
        title="Users"
        description="Only invited users can sign in. Phone numbers are in international format and unique."
        actions={
          <Button size="sm" variant="primary" icon="plus" onClick={() => setInvite(true)}>
            Invite
          </Button>
        }
      />
      {users.error && <ErrorState error={users.error} onRetry={users.reload} />}
      {users.loading && <LoadingRows rows={4} />}
      <ul className="divide-y divide-line">
        {sorted.map((u) => (
          <li key={u.id} className={cx('flex flex-wrap items-center gap-3 px-5 py-3', !u.active && 'opacity-55')}>
            <Avatar name={u.name} size={32} />
            <div className="min-w-[180px] flex-1">
              <p className="text-[13.5px] font-medium">
                {u.name}
                {u.id === me?.user.id && <span className="ml-1 text-[12px] font-normal text-muted">(you)</span>}
              </p>
              <p className="text-[12px] text-muted">
                {u.email} · <span className="font-mono">{u.phone ?? 'no phone'}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <WhatsAppBadge p={u} />
              <span className="text-muted">
                Quiet {u.quiet_start}–{u.quiet_end}
              </span>
              <Select
                aria-label="Role"
                value={u.role}
                disabled={!u.active || busy === `u:${u.id}`}
                onChange={(e) => update(u, { role: e.target.value }, 'Role updated')}
                className="h-8 w-[120px] text-[13px]"
              >
                <option value="admin">Admin</option>
                <option value="reviewer">Reviewer</option>
                <option value="member">Member</option>
              </Select>
              {u.active && (
                <Button size="sm" onClick={() => setEditing(u)}>
                  Edit
                </Button>
              )}
              {u.active ? (
                <Button size="sm" variant="ghost" disabled={u.id === me?.user.id} onClick={() => setConfirm(u)}>
                  Deactivate
                </Button>
              ) : (
                <Badge>Deactivated</Badge>
              )}
            </div>
          </li>
        ))}
      </ul>
      <LoadMore list={users} />
      <Dialog
        open={invite}
        onClose={() => setInvite(false)}
        size="sm"
        title="Invite a person"
        footer={
          <>
            <Button onClick={() => setInvite(false)}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy === 'invite'}
              onClick={async () => {
                try {
                  await run('invite', () => api('/users', { method: 'POST', json: form }), 'Invited');
                  setInvite(false);
                  setForm({ name: '', email: '', phone: '', role: 'member' });
                  setErrs({});
                  void users.reload();
                } catch (e) {
                  if (e instanceof ApiError) setErrs(e.fieldErrors);
                }
              }}
            >
              Invite
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Name" required error={errs.name} hint="At least 2 characters">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Work email" required error={errs.email}>
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field
            label="WhatsApp number"
            error={errs.phone}
            hint="International format, e.g. +919812345678. WhatsApp stays off until they turn it on in their profile."
          >
            <Input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="font-mono"
            />
          </Field>
          <Field label="Role">
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="member">Member</option>
              <option value="reviewer">Reviewer</option>
              <option value="admin">Admin</option>
            </Select>
          </Field>
        </div>
      </Dialog>
      <PersonEditDialog
        person={editing}
        isMe={editing?.id === me?.user.id}
        onClose={() => setEditing(null)}
        onSaved={() => void users.reload()}
      />
      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        size="sm"
        title={`Deactivate ${confirm?.name}?`}
        description="They lose access immediately and their number can no longer act on tenders. Their open tenders become unassigned and you are told."
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={!!confirm && busy === `u:${confirm.id}`}
              onClick={async () => {
                if (confirm) await update(confirm, { active: false }, 'Deactivated');
                setConfirm(null);
              }}
            >
              Deactivate
            </Button>
          </>
        }
      />
    </Card>
  );
}
