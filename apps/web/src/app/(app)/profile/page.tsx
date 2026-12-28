'use client';

import { useEffect, useState } from 'react';
import { formatIST } from '@tf/domain';
import { NotForGuests } from '@/components/guest';
import { WhatsAppBadge } from '@/components/person-edit';
import {
  Button,
  Card,
  CardHeader,
  Checkbox,
  ErrorState,
  Field,
  Input,
  LoadingRows,
  Notice,
  PageHeader,
  useAction,
} from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';

interface Profile {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  quiet_start: string;
  quiet_end: string;
  whatsapp_consent: boolean;
  whatsapp_opted_out_at: string | null;
  alert_prefs: { instant?: boolean; digest?: boolean };
}

export default function ProfilePage() {
  return (
    <NotForGuests what="A profile">
      <ProfileInner />
    </NotForGuests>
  );
}

function ProfileInner() {
  const p = useApi<Profile>('/me/profile');
  const { busy, run } = useAction();
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    name: '',
    phone: '',
    consent: false,
    quietStart: '21:00',
    quietEnd: '08:00',
    instant: true,
    digest: true,
  });
  useEffect(() => {
    if (!p.data) return;
    setForm({
      name: p.data.name,
      phone: p.data.phone ?? '',
      consent: p.data.whatsapp_consent && !p.data.whatsapp_opted_out_at,
      quietStart: p.data.quiet_start,
      quietEnd: p.data.quiet_end,
      instant: p.data.alert_prefs.instant !== false,
      digest: p.data.alert_prefs.digest !== false,
    });
  }, [p.data]);

  const save = async () => {
    setErrs({});
    try {
      await run(
        'save',
        () =>
          api<Profile>('/me/profile', {
            method: 'PUT',
            json: {
              name: form.name,
              phone: form.phone.trim() || null,
              whatsappConsent: form.consent,
              quietStart: form.quietStart,
              quietEnd: form.quietEnd,
              alerts: { instant: form.instant, digest: form.digest },
            },
          }),
        'Profile saved',
      );
      void p.reload();
    } catch (e) {
      if (e instanceof ApiError) setErrs(e.fieldErrors);
    }
  };

  if (p.error) return <ErrorState error={p.error} onRetry={p.reload} />;
  if (!p.data)
    return (
      <Card>
        <LoadingRows rows={4} />
      </Card>
    );
  const d = p.data;
  const hasNumber = form.phone.trim().length > 0;

  return (
    <>
      <PageHeader title="My profile" description="Your details, and how and when Tender Desk alerts you." />
      <form
        className="grid max-w-3xl gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Card>
          <CardHeader title="You" icon="user" />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Name" required error={errs.name}>
              <Input
                value={form.name}
                invalid={!!errs.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label="Email" hint="Your Google sign-in. An admin changes it by inviting the new address.">
              <Input value={d.email} disabled />
            </Field>
            <Field label="Role" hint="Set by an admin.">
              <Input value={d.role[0]!.toUpperCase() + d.role.slice(1)} disabled />
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="WhatsApp alerts"
            icon="chat"
            description="New matching tenders, closing reminders and decisions, with buttons to answer."
            actions={<WhatsAppBadge p={d} />}
          />
          <div className="space-y-4 p-5">
            {d.whatsapp_opted_out_at && (
              <Notice tone="warn" icon="alert">
                You replied STOP on {formatIST(d.whatsapp_opted_out_at)}, so WhatsApp is off. Tick the box below and
                save to turn it back on.
              </Notice>
            )}
            <Field label="WhatsApp number" error={errs.phone} hint="International format, e.g. +919812345678">
              <Input
                value={form.phone}
                invalid={!!errs.phone}
                inputMode="tel"
                autoComplete="tel"
                className="max-w-xs font-mono"
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </Field>
            <Checkbox
              checked={form.consent}
              disabled={!hasNumber}
              onChange={(v) => setForm({ ...form, consent: v })}
              label={
                <span>
                  Send me Tender Desk alerts on WhatsApp at this number. I can reply <b>STOP</b> at any time.
                </span>
              }
            />
            {!hasNumber && <p className="text-[12px] text-muted">Add a number first.</p>}
            <p className="text-[12px] text-muted">
              On this demo WhatsApp is simulated: messages appear on the WhatsApp page, not on a phone.
            </p>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="When and what"
            icon="bell"
            description="Quiet hours hold alerts until they end. Urgent ones, and tenders closing before noon the next day, are sent anyway."
          />
          <div className="space-y-4 p-5">
            <div className="grid max-w-sm grid-cols-2 gap-3">
              <Field label="Quiet from" error={errs.quietStart} hint="IST">
                <Input
                  type="time"
                  value={form.quietStart}
                  invalid={!!errs.quietStart}
                  onChange={(e) => setForm({ ...form, quietStart: e.target.value })}
                />
              </Field>
              <Field label="Quiet until" error={errs.quietEnd} hint="IST">
                <Input
                  type="time"
                  value={form.quietEnd}
                  invalid={!!errs.quietEnd}
                  onChange={(e) => setForm({ ...form, quietEnd: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid gap-2.5">
              <Checkbox
                checked={form.instant}
                onChange={(v) => setForm({ ...form, instant: v })}
                label="New tenders that match well, as soon as they are found"
              />
              <Checkbox
                checked={form.digest}
                onChange={(v) => setForm({ ...form, digest: v })}
                label="The morning digest of everything else"
              />
              <p className="text-[12px] text-muted">
                Closing reminders for tenders you are assigned to or follow always come, by WhatsApp and email.
              </p>
            </div>
          </div>
        </Card>

        <div className="flex items-center gap-3">
          <Button type="submit" variant="primary" loading={busy === 'save'}>
            Save profile
          </Button>
          {Object.keys(errs).length > 0 && (
            <span className="text-[13px] text-bad" role="alert">
              Check the highlighted fields.
            </span>
          )}
        </div>
      </form>
    </>
  );
}
