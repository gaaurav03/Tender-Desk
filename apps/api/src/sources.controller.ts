import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { boss, DomainError, JOBS } from '@tf/core';
import { audit, db, one, q, tx } from '@tf/db';
import { AllowGuest, CurrentUser, MinRole, parse, type SessionUser } from './http';
import { sourceHealth } from './queries';

/** Tender sources: health, pause and resume, run now, the permission review, and the daily captcha-portal sweep. */
@Controller()
@MinRole('admin')
export class SourcesController {
  // ---------- sources ----------

  @AllowGuest()
  @Get('sources')
  @MinRole('member')
  async sources() {
    const list = await sourceHealth();
    const runs = await q(
      db(),
      `select * from (select r.*, row_number() over (partition by source_id order by started_at desc) as n
        from source_runs r) x where n <= 12 order by started_at desc`,
    );
    const gaps = await q(
      db(),
      `select source_id, count(*)::int as n from source_runs where started_at > now() - interval '7 days'
        and possible_gap group by source_id`,
    );
    const today = await q(
      db(),
      `select source_id, count(*) filter (where status = 'succeeded')::int as ok, count(*) filter (where status =
        'failed')::int as failed, coalesce(sum(new_count),0)::int as new_count, coalesce(sum(rows),0)::int as rows
        from source_runs where started_at > now() - interval '24 hours' group by source_id`,
    );
    const sweep = await q(
      db(),
      `select s.portal, s.day, s.found, s.note, u.name as user_name, s.created_at from sweep_checks s
        left join users u on u.id = s.user_id where s.day >= current_date - 1 order by s.created_at desc`,
    );
    return { sources: list, runs, gaps, today, sweep };
  }

  @Post('sources/:id/pause')
  async pause(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300) }), body);
    return tx(async (c) => {
      if (!(await one(c, 'select 1 from sources where id = $1', [id])))
        throw new DomainError('NOT_FOUND', 'Source not found', 404);
      const s = await one(
        c,
        `update sources set status = 'paused', paused_reason = $2 where id = $1 and status = 'active' returning id`,
        [id, `Manual: ${b.reason}`],
      );
      if (!s) throw new DomainError('NOT_ACTIVE', 'Only an active source can be paused', 422);
      await audit(c, {
        userId: user.id,
        action: 'source.pause',
        recordType: 'source',
        recordId: id,
        after: { reason: b.reason },
      });
      return { ok: true };
    });
  }

  /** Resuming after a block needs a written reason. A source cannot be enabled without an allowed policy review. */
  @Post('sources/:id/resume')
  async resume(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        reason: z.string().trim().min(10, 'Explain why it is safe to resume (at least 10 characters)').max(500),
      }),
      body,
    );
    return tx(async (c) => {
      const s = await one<{ status: string; policy_review: { decision?: string } | null }>(
        c,
        'select status, policy_review from sources where id = $1 for update',
        [id],
      );
      if (!s) throw new DomainError('NOT_FOUND', 'Source not found', 404);
      if (s.policy_review?.decision !== 'allowed')
        throw new DomainError(
          'POLICY_REVIEW_REQUIRED',
          'Record an allowed policy review before enabling this source',
          422,
        );
      await c.query(
        `update sources set status = 'active', paused_reason = null, consecutive_failures = 0 where id = $1`,
        [id],
      );
      await audit(c, {
        userId: user.id,
        action: 'source.resume',
        recordType: 'source',
        recordId: id,
        before: { status: s.status },
        after: { reason: b.reason },
      });
      return { ok: true };
    });
  }

  @Post('sources/:id/run')
  async run(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({ checkType: z.enum(['fast', 'keyword', 'nightly', 'manual']).default('manual') }),
      body ?? {},
    );
    const s = await one<{ status: string }>(db(), 'select status from sources where id = $1', [id]);
    if (!s) throw new DomainError('NOT_FOUND', 'Source not found', 404);
    if (s.status === 'disabled') throw new DomainError('DISABLED', 'This source is disabled', 422);
    const jobId = await (
      await boss()
    ).send(JOBS.sourceCheck, { sourceId: id, checkType: b.checkType }, { priority: 10 });
    await audit(db(), { userId: user.id, action: 'source.run', recordType: 'source', recordId: id, after: b });
    return { queued: !!jobId };
  }

  @Post('sources/:id/policy-review')
  async policy(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        decision: z.enum(['allowed', 'not_allowed', 'pending']),
        notes: z.string().trim().min(5, 'Record what you read and decided').max(2000),
      }),
      body,
    );
    return tx(async (c) => {
      const review = {
        reviewedOn: new Date().toISOString().slice(0, 10),
        reviewer: user.name,
        decision: b.decision,
        notes: b.notes,
      };
      const updated = await one(
        c,
        `update sources set policy_review = $2, status = case when $3 <> 'allowed' and status = 'active' then 'disabled'
          else status end where id = $1 returning id`,
        [id, JSON.stringify(review), b.decision],
      );
      if (!updated) throw new DomainError('NOT_FOUND', 'Source not found', 404);
      await audit(c, {
        userId: user.id,
        action: 'source.policy_review',
        recordType: 'source',
        recordId: id,
        after: review,
      });
      return review;
    });
  }

  /** Daily manual sweep for captcha portals: a person searches, completes the captcha themselves, and records it. */
  @Post('sweep')
  @MinRole('member')
  async sweep(@Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        portal: z.string().min(2).max(60),
        found: z.number().int().min(0).max(500),
        note: z.string().max(300).optional(),
      }),
      body,
    );
    await db().query(
      `insert into sweep_checks (portal, day, user_id, found, note)
        values ($1, (now() at time zone 'Asia/Kolkata')::date, $2, $3, $4)
                      on conflict (portal, day) do update
                        set user_id = excluded.user_id, found = excluded.found, note = excluded.note, created_at =
                        now()`,
      [b.portal, user.id, b.found, b.note ?? null],
    );
    return { ok: true };
  }
}
