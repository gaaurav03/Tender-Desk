import { randomUUID } from 'node:crypto';
import { Body, Controller, Get, Headers, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { env } from '@tf/config';
import { acceptWebhook, DomainError, getSettings, setSetting } from '@tf/core';
import { audit, db, one, q } from '@tf/db';
import { buildWebhookPayload, signWebhook, verifyWebhookSignature } from '@tf/messaging';
import { CurrentUser, MinRole, parse, Public, type SessionUser } from './http';

@Controller('webhooks/whatsapp')
export class WebhookController {
  /** Meta's verification handshake. */
  @Public()
  @Get()
  verify(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
    @Res() res: Response,
  ) {
    // Meta sends an integer challenge. Answer with the parsed number as plain text, so no input is echoed back.
    const n = /^\d{1,30}$/.test(challenge ?? '') ? BigInt(challenge) : null;
    if (mode === 'subscribe' && token === env().WHATSAPP_VERIFY_TOKEN && n !== null)
      return res.status(200).type('text/plain').send(n.toString());
    throw new DomainError('FORBIDDEN', 'The verify token does not match', 403);
  }

  /** Check the signature, save, answer immediately, process from the queue. */
  @Public()
  @Post()
  @HttpCode(200)
  async receive(@Req() req: Request & { rawBody?: Buffer }, @Headers('x-hub-signature-256') sig: string | undefined) {
    if (!req.rawBody || !verifyWebhookSignature(req.rawBody, sig, env().WHATSAPP_APP_SECRET)) {
      throw new DomainError('BAD_SIGNATURE', 'Invalid signature', 401);
    }
    const accepted = await acceptWebhook(JSON.parse(req.rawBody.toString('utf8')));
    return { ok: true, accepted };
  }
}

/**
 * The WhatsApp simulator. Outgoing messages are the real message rows the system queued and "sent";
 * replies are posted, signed, to the real webhook above, so they take exactly the production path.
 */
/** Personal data (messages, emails) is shown only to its owner and to admins (S-01, S-02). */
function ownOrAdmin(user: SessionUser, userId: string) {
  if (userId !== user.id && user.role !== 'admin') {
    throw new DomainError('FORBIDDEN', 'You can see only your own messages', 403);
  }
}

const ChatQuery = (defaultLimit: number) =>
  z.object({ userId: z.string().uuid(), limit: z.coerce.number().int().min(1).max(100).default(defaultLimit) });

@Controller('simulator')
export class SimulatorController {
  @Get('threads')
  async threads(@CurrentUser() user: SessionUser) {
    const users = await q(
      db(),
      `select u.id, u.name, u.role, u.phone, u.active, u.whatsapp_opted_out_at,
        (select max(created_at) from messages m where m.recipient_id = u.id and m.channel = 'whatsapp') as last_at,
        (select count(*)::int from messages m where m.recipient_id = u.id and m.channel = 'whatsapp'
          and m.state in ('delivered','accepted') and m.created_at > now() - interval '1 day') as unread
      from users u where u.phone is not null and ($2 or u.id = $1) order by u.id = $1 desc, u.name`,
      // Each person sees only their own thread; admins can look at everyone's, read-only (S-01).
      [user.id, user.role === 'admin'],
    );
    const s = await getSettings();
    return { users, mode: env().WHATSAPP_MODE, outage: s.whatsapp.simulateOutage };
  }

  /** A chat window: the latest messages only, up to `limit` (C-08). */
  @Get('messages')
  async messages(@Query() query: unknown, @CurrentUser() user: SessionUser) {
    const { userId: id, limit } = parse(ChatQuery(80), query);
    ownOrAdmin(user, id);
    const u = await one<{ phone: string | null }>(db(), 'select phone from users where id = $1', [id]);
    if (!u) throw new DomainError('NOT_FOUND', 'User not found', 404);
    const outgoing = await q(
      db(),
      `select id, type, body, state, channel, provider_id, created_at, sent_at, delivered_at, not_before, error,
        tender_id from messages where recipient_id = $1 order by created_at desc limit $2`,
      [id, limit],
    );
    const incoming = await q(
      db(),
      `select id, content, received_at, result from inbound_messages where sender = $1 order by received_at desc
        limit $2`,
      [u.phone ?? '', limit],
    );
    return { outgoing, incoming };
  }

  @Post('reply')
  async reply(@Body() body: unknown, @Req() req: Request, @CurrentUser() user: SessionUser) {
    const b = parse(
      z
        .object({
          // Older dashboards sent the person to reply as. A reply always comes from the signed-in person.
          userId: z.string().uuid().optional(),
          buttonId: z.string().max(200).optional(),
          text: z.string().trim().max(1000).optional(),
          contextMessageId: z.string().max(200).optional(),
          duplicate: z.boolean().optional(),
        })
        .refine((v) => v.buttonId || v.text, 'Type a message or press a button'),
      body,
    );
    if (b.userId && b.userId !== user.id) throw new DomainError('FORBIDDEN', 'You can reply only as yourself', 403);
    const u = await one<{ phone: string | null }>(db(), 'select phone from users where id = $1', [user.id]);
    if (!u?.phone) throw new DomainError('NO_PHONE', 'This person has no WhatsApp number', 422);
    // A button press answers one of your own messages, never someone else's.
    const context = b.contextMessageId
      ? await one<{ provider_id: string | null }>(
          db(),
          'select provider_id from messages where id = $1 and recipient_id = $2',
          [b.contextMessageId, user.id],
        )
      : null;
    if (b.contextMessageId && !context) throw new DomainError('NOT_FOUND', 'That message is not in your thread', 404);
    const payload = buildWebhookPayload({
      from: u.phone,
      id: `wamid.SIMIN.${randomUUID()}`,
      buttonId: b.buttonId,
      text: b.text,
      contextId: context?.provider_id ?? undefined,
    });
    const raw = JSON.stringify(payload);
    const url = `http://127.0.0.1:${env().API_PORT}/webhooks/whatsapp`;
    const post = () =>
      fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': signWebhook(raw, env().WHATSAPP_APP_SECRET),
          'x-request-id': (req as Request & { id?: string }).id ?? '',
        },
        body: raw,
      });
    const r = await post();
    // EC-44 demo: Meta may deliver the same event twice. The second copy is ignored.
    const dup = b.duplicate ? await post() : null;
    const out = (await r.json()) as { accepted: number };
    return {
      delivered: r.ok,
      accepted: out.accepted,
      duplicateAccepted: dup ? ((await dup.json()) as { accepted: number }).accepted : null,
    };
  }

  /** Failure drill: make WhatsApp unavailable. Emails go out after the fallback delay and no duplicates follow. */
  @Post('outage')
  @MinRole('admin')
  async outage(@Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(z.object({ on: z.boolean() }), body);
    const s = await getSettings();
    await setSetting(db(), 'whatsapp', { ...s.whatsapp, simulateOutage: b.on }, user.id);
    await audit(db(), {
      userId: user.id,
      action: 'drill.whatsapp_outage',
      recordType: 'settings',
      recordId: 'whatsapp',
      after: b,
    });
    return { outage: b.on };
  }

  @Get('email')
  async email(@Query() query: unknown, @CurrentUser() user: SessionUser) {
    const { userId: id, limit } = parse(ChatQuery(50), query);
    ownOrAdmin(user, id);
    return q(
      db(),
      `select id, type, body, state, created_at, fallback_of from messages where recipient_id = $1 and channel = 'email'
        order by created_at desc limit $2`,
      [id, limit],
    );
  }
}
