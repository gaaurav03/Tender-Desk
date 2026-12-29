import { Body, Controller, Get, Post } from '@nestjs/common';
import { z } from 'zod';
import { env } from '@tf/config';
import { DomainError } from '@tf/core';
import { audit, db } from '@tf/db';
import { AllowGuest, CurrentViewer, MinRole, parse, type Viewer } from './http';

/**
 * Demo controls for the sample portal server: publish a bid, break or fix a portal, issue a change notice.
 * Not part of the product. They exist because a hosted demo has no terminal and the sample server's own
 * control port is not public, so the failure drills would otherwise only work on a developer's machine.
 * Switched off automatically when GEM_BASE_URL points anywhere but the local sample server.
 */
function sampleServer(): string {
  const base = env().GEM_BASE_URL;
  const host = new URL(base).hostname;
  if (host !== 'localhost' && host !== '127.0.0.1')
    throw new DomainError('DISABLED', 'Demo controls only work with the sample portal server', 404);
  return base.replace(/\/$/, '');
}

async function control(path: string, body?: unknown) {
  const r = await fetch(`${sampleServer()}/__control/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new DomainError('SAMPLE_PORTAL_DOWN', 'The sample portal is not answering. Try again in a minute.', 503);
  });
  const data = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok)
    throw new DomainError(
      'SAMPLE_PORTAL',
      String(data.error ?? `Sample portal answered ${r.status}`),
      r.status === 409 ? 409 : 422,
    );
  return data;
}

/** A portal the sample server stands in for, as it reports it. The keys are source IDs. */
interface SamplePortal {
  key: string;
  label: string;
  kind: 'main' | 'state';
  scenario: string;
  queued: number;
}

async function samplePortals(): Promise<SamplePortal[]> {
  return ((await control('state')).portals as SamplePortal[] | undefined) ?? [];
}

const PortalKey = z.string().trim().min(1).max(40);
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('publish') }),
  z.object({ action: z.literal('publish-state'), portal: PortalKey }),
  z.object({
    action: z.literal('scenario'),
    portal: PortalKey,
    mode: z.enum(['normal', 'captcha', 'login', 'empty', 'error']),
  }),
  z.object({
    action: z.literal('corrigendum'),
    bid: z.string().trim().min(3, 'Enter a GeM bid number, e.g. GEM/2026/B/7704518').max(40),
    shiftHours: z.coerce
      .number()
      .int()
      .min(-240, 'At most 10 days earlier')
      .max(240, 'At most 10 days later')
      .refine((n) => n !== 0, 'Move the date by at least an hour'),
  }),
]);

@Controller()
@MinRole('admin')
export class DemoController {
  @AllowGuest()
  @Get('demo/portal')
  async state() {
    const s = await control('state');
    return { queued: s.queued, portals: s.portals ?? [] };
  }

  @AllowGuest('sample-portal')
  @Post('demo/portal')
  async act(@Body() body: unknown, @CurrentViewer() viewer: Viewer) {
    const b = parse(Action, body);
    // A guest may only publish held-back sample tenders. Breaking a portal or moving a date would change the
    // demo for everyone else looking at it.
    if (viewer.role === 'guest' && b.action !== 'publish' && b.action !== 'publish-state') {
      throw new DomainError('GUEST', 'Guests can publish sample tenders only. Sign in for the failure drills.', 403);
    }
    if (b.action === 'publish-state' || b.action === 'scenario') {
      // The portal must be one the sample server stands in for; publishing one at a time is for state portals.
      const p = (await samplePortals()).find((x) => x.key === b.portal);
      if (!p || (b.action === 'publish-state' && p.kind !== 'state'))
        throw new DomainError('VALIDATION', 'Choose one of the sample portals', 400, {
          fieldErrors: { portal: 'Not a sample portal' },
        });
    }
    const result =
      b.action === 'publish'
        ? await control('publish', {})
        : b.action === 'publish-state'
          ? await control('state-publish', { portal: b.portal, count: 1 })
          : b.action === 'scenario'
            ? await control('scenario', { portal: b.portal, mode: b.mode })
            : await control('corrigendum', { bid: b.bid, shiftHours: b.shiftHours });
    await audit(db(), {
      userId: viewer.role === 'guest' ? null : viewer.id,
      action: `demo.${b.action}`,
      recordType: 'sample_portal',
      recordId: 'sample',
      after: { ...b, result },
    });
    return result;
  }
}
