'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Badge, Button, Dialog, Field, Input, useAction } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

export interface Person {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  quiet_start: string;
  quiet_end: string;
  whatsapp_consent: boolean;
  whatsapp_opted_out_at: string | null;
}

/** The WhatsApp state of a person, in words, the same everywhere. */
export function WhatsAppBadge({ p }: { p: Pick<Person, 'whatsapp_consent' | 'whatsapp_opted_out_at' | 'phone'> }) {
  if (p.whatsapp_opted_out_at) return <Badge tone="warn">Replied STOP</Badge>;
  if (p.whatsapp_consent) return <Badge tone="ok">WhatsApp on</Badge>;
  return <Badge>{p.phone ? 'WhatsApp off' : 'No number'}</Badge>;
}

/**
 * An admin edits a person's name, number and quiet hours. WhatsApp consent is the person's own: the dialog says
 * so and links them, or you, to My profile.
 */
export function PersonEditDialog({
  person,
  isMe,
  onClose,
  onSaved,
}: {
  person: Person | null;
  isMe: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { busy, run } = useAction();
  const [form, setForm] = useState({ name: '', phone: '', quietStart: '', quietEnd: '' });
  const [errs, setErrs] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!person) return;
    setForm({
      name: person.name,
      phone: person.phone ?? '',
      quietStart: person.quiet_start,
      quietEnd: person.quiet_end,
    });
    setErrs({});
  }, [person]);

  const save = async () => {
    if (!person) return;
    const phone = form.phone.trim() || null;
    try {
      await run(
        'save',
        () =>
          api(`/users/${person.id}`, {
            method: 'PUT',
            json: { name: form.name, phone, quietStart: form.quietStart, quietEnd: form.quietEnd },
          }),
        'Saved',
      );
      onSaved();
      onClose();
    } catch (e) {
      if (e instanceof ApiError) setErrs(e.fieldErrors);
    }
  };

  const numberChanges = !!person && (form.phone.trim() || null) !== person.phone;
  return (
    <Dialog
      open={!!person}
      onClose={onClose}
      size="sm"
      title={`Edit ${person?.name ?? ''}`}
      description={person?.email}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy === 'save'} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name" required error={errs.name} hint="At least 2 characters">
          <Input value={form.name} invalid={!!errs.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field
          label="WhatsApp number"
          error={errs.phone}
          hint="International format, e.g. +919812345678. Leave empty to remove it."
        >
          <Input
            value={form.phone}
            invalid={!!errs.phone}
            inputMode="tel"
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="font-mono"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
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
        {person && (
          <div className="rounded-lg bg-sunken px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-2">
            <p className="mb-1 flex items-center gap-2">
              WhatsApp alerts: <WhatsAppBadge p={person} />
            </p>
            {numberChanges && person.whatsapp_consent ? (
              <p>A new number turns WhatsApp off until {isMe ? 'you turn' : `${person.name} turns`} it on again.</p>
            ) : isMe ? (
              <p>
                Turn WhatsApp on or off in{' '}
                <Link href="/profile" className="font-medium text-brand hover:underline">
                  My profile
                </Link>
                .
              </p>
            ) : (
              <p>Only {person.name} can turn WhatsApp on, from their own profile. Nobody is opted in for them.</p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
