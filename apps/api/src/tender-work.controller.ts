import { Body, Controller, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import {
  correctFact,
  DomainError,
  follow,
  JOBS,
  enqueue,
  recordFeedback,
  sendManualReminder,
  splitTender,
  uploadDocument,
  joinTenders,
} from '@tf/core';
import { audit, one, tx } from '@tf/db';
import { formatINR, formatIST, parseIndianAmount, parseIndianDateTime, WORK_TYPES, WORK_TYPE_LABEL } from '@tf/domain';
import { CurrentUser, MinRole, parse, type SessionUser } from './http';
import { readUploads, removeUploads, uploadOptions, type DiskUpload } from './uploads';

/** Work on one tender after it is listed: fact corrections, feedback, reminders, comments, following, uploads, joins
 * and the checklist. */
@Controller()
export class TenderWorkController {
  /** Correct a fact with a reason. Typed fields are parsed with the same tested code the reader uses. */
  @Patch('tenders/:id/facts/:field')
  @MinRole('reviewer')
  async correct(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('field') field: string,
    @Body() body: unknown,
    @CurrentUser() user: SessionUser,
  ) {
    const b = parse(
      z.object({
        input: z.string().trim().min(1, 'Enter the correct value').max(500),
        reason: z.string().trim().min(3, 'Give a reason for the correction').max(500),
        expectedVersion: z.number().int().positive(),
      }),
      body,
    );
    if (!/^[a-z_]{2,40}$/.test(field)) throw new DomainError('VALIDATION', 'Unknown field', 400);
    let value: unknown = b.input;
    let display = b.input;
    if (['closing_at', 'opening_at', 'prebid_at', 'published_at', 'query_deadline_at'].includes(field)) {
      const d = parseIndianDateTime(b.input);
      if (!d.ok)
        throw new DomainError('VALIDATION', 'Check the date', 400, {
          fieldErrors: { input: 'Use day-month-year, for example 21-08-2026 11:00' },
        });
      value = { at: d.at.toISOString(), timeStated: d.timeStated };
      display = formatIST(d.at, d.timeStated);
    } else if (['estimated_value', 'emd', 'tender_fee'].includes(field)) {
      const a = parseIndianAmount(b.input);
      if (!a.ok)
        throw new DomainError('VALIDATION', 'Check the amount', 400, {
          fieldErrors: { input: `Could not read this amount (${a.reason})` },
        });
      value = a.paise;
      display = a.paise === 0 ? 'Not required' : formatINR(a.paise);
    } else if (field === 'work_type') {
      const w = z.enum(WORK_TYPES).safeParse(b.input);
      if (!w.success)
        throw new DomainError('VALIDATION', 'Pick a work type', 400, { fieldErrors: { input: 'Pick a work type' } });
      value = w.data;
      display = WORK_TYPE_LABEL[w.data];
    }
    await correctFact(user, id, field, value, display, b.reason, b.expectedVersion);
    return { ok: true };
  }

  @Post('tenders/:id/feedback')
  async feedback(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        relevant: z.boolean(),
        reason: z.string().trim().max(500).optional().nullable(),
        correctedWorkType: z.enum(WORK_TYPES).optional().nullable(),
      }),
      body,
    );
    await recordFeedback(user, id, b.relevant, b.reason ?? null, b.correctedWorkType ?? null);
    return { ok: true };
  }

  /** Manual "Send reminder": once every 2 hours per tender and per person. */
  @Post('tenders/:id/reminders')
  @MinRole('reviewer')
  async remind(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        recipientIds: z.array(z.string().uuid()).max(20).optional(),
        note: z.string().trim().max(300).optional(),
      }),
      body,
    );
    return sendManualReminder(user, id, b.recipientIds ?? null, b.note ?? null);
  }

  @Post('tenders/:id/comments')
  async comment(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(z.object({ body: z.string().trim().min(1, 'Write a comment').max(4000) }), body);
    return tx(async (c) => {
      const t = await one(c, 'select id from tenders where id = $1', [id]);
      if (!t) throw new DomainError('NOT_FOUND', 'Tender not found', 404);
      const row = await one(
        c,
        'insert into comments (tender_id, user_id, body) values ($1,$2,$3) returning id, created_at',
        [id, user.id, b.body],
      );
      await follow(c, id, user.id, 'commented');
      await audit(c, { userId: user.id, action: 'comment.add', recordType: 'tender', recordId: id });
      return row;
    });
  }

  @Post('tenders/:id/follow')
  async followTender(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(z.object({ follow: z.boolean() }), body);
    return tx(async (c) => {
      if (!(await one(c, 'select 1 from tenders where id = $1', [id])))
        throw new DomainError('NOT_FOUND', 'Tender not found', 404);
      if (b.follow) await follow(c, id, user.id, 'manual');
      else await c.query('delete from tender_followers where tender_id = $1 and user_id = $2', [id, user.id]);
      await audit(c, {
        userId: user.id,
        action: b.follow ? 'tender.follow' : 'tender.unfollow',
        recordType: 'tender',
        recordId: id,
      });
      return { ok: true };
    });
  }

  @Post('tenders/:id/documents')
  @UseInterceptors(FileInterceptor('file', uploadOptions(1)))
  async upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: DiskUpload | undefined,
    @Body() body: { replaces?: string },
    @CurrentUser() user: SessionUser,
  ) {
    try {
      if (!file) throw new DomainError('VALIDATION', 'Choose a file', 400, { fieldErrors: { file: 'Choose a file' } });
      const replaces = z.string().uuid().safeParse(body?.replaces);
      const [upload] = await readUploads([file]);
      return await uploadDocument(user, id, upload!, replaces.success ? replaces.data : null);
    } finally {
      await removeUploads([file]);
    }
  }

  @Post('tenders/:id/split')
  @MinRole('reviewer')
  async split(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: SessionUser) {
    await splitTender(user, id);
    return { ok: true };
  }

  @Post('tenders/:id/join')
  @MinRole('reviewer')
  async join(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(z.object({ mergeId: z.string().uuid() }), body);
    await joinTenders(user, id, b.mergeId);
    return { ok: true };
  }

  @Post('tenders/:id/reassess')
  @MinRole('reviewer')
  async reassess(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: SessionUser) {
    return tx(async (c) => {
      if (!(await one(c, 'select 1 from tenders where id = $1', [id])))
        throw new DomainError('NOT_FOUND', 'Tender not found', 404);
      await enqueue(c, JOBS.assess, { tenderId: id }, { singletonKey: `assess:${id}` });
      await audit(c, { userId: user.id, action: 'tender.reassess', recordType: 'tender', recordId: id });
      return { ok: true };
    });
  }

  // ---------- checklist ----------

  @Post('tenders/:id/checklist')
  async addItem(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({ title: z.string().trim().min(2, 'Name the item').max(300), required: z.boolean().default(true) }),
      body,
    );
    return tx(async (c) => {
      if (!(await one(c, 'select 1 from tenders where id = $1', [id])))
        throw new DomainError('NOT_FOUND', 'Tender not found', 404);
      const row = await one<{ id: string; version: number }>(
        c,
        `insert into checklist_items (tender_id, title, origin, required, created_by, sort)
          values ($1,$2,'person',$3,$4,1000) returning id, version`,
        [id, b.title, b.required, user.id],
      );
      await audit(c, {
        userId: user.id,
        action: 'checklist.add',
        recordType: 'tender',
        recordId: id,
        after: { itemId: row!.id, title: b.title, required: b.required },
      });
      return row;
    });
  }

  /** Assignee or reviewer. Waiving needs a reason. Optimistic version check so two edits do not overwrite each other.
   * */
  @Patch('checklist-items/:id')
  async updateItem(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z
        .object({
          expectedVersion: z.number().int().positive(),
          state: z.enum(['todo', 'done', 'waived']).optional(),
          waiveReason: z.string().trim().max(300).optional().nullable(),
          title: z.string().trim().min(2).max(300).optional(),
          assigneeId: z.string().uuid().nullable().optional(),
          fileLink: z.string().trim().url().max(500).nullable().optional().or(z.literal('')),
        })
        .refine((v) => v.state !== 'waived' || !!v.waiveReason, {
          message: 'Waiving an item needs a reason',
          path: ['waiveReason'],
        }),
      body,
    );
    return tx(async (c) => {
      const item = await one<{
        id: string;
        tender_id: string;
        version: number;
        assignee_id: string | null;
        state: string;
        title: string;
      }>(c, 'select ci.* from checklist_items ci where ci.id = $1 for update', [id]);
      if (!item) throw new DomainError('NOT_FOUND', 'Item not found', 404);
      const t = (await one<{ assignee_id: string | null }>(c, 'select assignee_id from tenders where id = $1', [
        item.tender_id,
      ]))!;
      const mayEdit = user.role !== 'member' || t.assignee_id === user.id || item.assignee_id === user.id;
      if (!mayEdit) throw new DomainError('FORBIDDEN', 'Only the assignee or a reviewer can change this item', 403);
      if (item.version !== b.expectedVersion)
        throw new DomainError('VERSION_CONFLICT', 'Someone else changed this item', 409, { current: item });
      const row = await one(
        c,
        `update checklist_items set state = coalesce($2, state), waive_reason = case when $2 = 'waived' then $3
          else waive_reason end, title = coalesce($4, title),
           assignee_id = case when $5 then $6 else assignee_id end, file_link = case when $7 then nullif($8, '')
             else file_link end, version = version + 1, updated_at = now()
         where id = $1 returning *`,
        [
          id,
          b.state ?? null,
          b.waiveReason ?? null,
          b.title ?? null,
          b.assigneeId !== undefined,
          b.assigneeId ?? null,
          b.fileLink !== undefined,
          b.fileLink ?? null,
        ],
      );
      await audit(c, {
        userId: user.id,
        action: 'checklist.update',
        recordType: 'checklist_item',
        recordId: id,
        before: { state: item.state, title: item.title },
        after: b,
      });
      return row;
    });
  }
}
