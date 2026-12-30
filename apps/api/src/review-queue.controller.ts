import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { resolveReviewItem } from '@tf/core';
import { db, one, q } from '@tf/db';
import { ENDED_PORTAL_STATUSES, WORK_TYPES } from '@tf/domain';
import { AllowGuest, CurrentUser, MinRole, parse, type SessionUser } from './http';
import { decodeCursor, PageQuery, toPage } from './paging';

/** The review queue: items a person must settle (unreadable documents, conflicts, unsure work types, duplicates). */
@Controller()
export class ReviewQueueController {
  // ---------- review queue ----------

  /** Oldest and closest to closing first. */
  @AllowGuest()
  @Get('review-queue')
  @MinRole('reviewer')
  async review(@Query() query: unknown) {
    const pg = parse(PageQuery(50, 100), query);
    // "Closing within 3 days" depends on the time, so later pages use the time the first page was read (C-08).
    const [asOf, urgency, createdAt, after] = pg.cursor
      ? decodeCursor(pg.cursor, ['ts', 'int', 'ts', 'uuid'])
      : [null, null, null, null];
    const rows = await q<{ id: string; as_of: string; urgency: number; created_text: string }>(
      db(),
      `with page as (
       select r.id, r.kind, r.detail, r.created_at, t.id as tender_id, t.title, t.buyer, t.tender_number, t.closing_at,
         t.closing_time_stated, t.portal_status, t.work_type,
              t.work_type_confidence, t.value_paise, t.flags ->> 'listedTitle' as listed_title,
              (select f.display from facts f where f.tender_id = t.id and f.field = 'scope_summary'
                and f.superseded_by is null) as scope,
              (select json_build_object('workType', a.work_type, 'confidence', a.work_type_confidence, 'reasons',
                a.reasons) from assessments a where a.id = t.latest_assessment_id) as assessment,
              (select json_build_object('id', o.id, 'title', o.title, 'tenderNumber', o.tender_number, 'buyer', o.buyer)
                from tenders o where o.id::text = r.detail ->> 'otherId') as other,
              -- U-05: closing within 3 days first; a tender that has ended last, as no bid can follow.
              case when t.portal_status = any($6::text[])
                     or t.closing_at <= coalesce($1::timestamptz, now()) then 2
                   when t.closing_at < coalesce($1::timestamptz, now()) + interval '3 days' then 0
                   else 1 end as urgency,
              r.created_at::text as created_text, coalesce($1::timestamptz, now())::text as as_of
         from review_items r join tenders t on t.id = r.tender_id
        where r.state = 'open')
       select * from page
        where $2::int is null or (urgency, created_at, id) > ($2::int, $3::timestamptz, $4::uuid)
        order by urgency, created_at, id
        limit $5`,
      [asOf, urgency, createdAt, after, pg.limit + 1, ENDED_PORTAL_STATUSES],
    );
    const { items, nextCursor } = toPage(rows, pg.limit, (r) => [r.as_of, String(r.urgency), r.created_text, r.id]);
    const total = pg.cursor
      ? null
      : (await one<{ n: number }>(db(), `select count(*)::int as n from review_items where state = 'open'`))!.n;
    return {
      items: items.map(({ as_of: _a, urgency: _u, created_text: _c, ...r }) => r),
      nextCursor,
      total,
    };
  }

  @Post('review-queue/:id/resolve')
  @MinRole('reviewer')
  async resolve(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        action: z.enum(['relevant', 'not_relevant', 'join', 'keep_separate', 'dismiss']),
        workType: z.enum(WORK_TYPES).optional(),
        reason: z.string().trim().max(300).optional(),
      }),
      body,
    );
    await resolveReviewItem(user, id, b.action, { workType: b.workType, reason: b.reason });
    return { ok: true };
  }
}
