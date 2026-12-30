import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import {
  addManualTender,
  assignTender,
  changeTeamStatus,
  DomainError,
  findDuplicates,
  MAX_UPLOAD_FILES,
  recordFeedback,
} from '@tf/core';
import { audit, db } from '@tf/db';
import {
  csvCell,
  formatINR,
  formatIST,
  parseIndianAmount,
  parseIndianDateTime,
  SKIP_REASONS,
  TEAM_STATUSES,
  TEAM_STATUS_LABEL,
  WORK_TYPE_LABEL,
  type TeamStatus,
  type WorkType,
} from '@tf/domain';
import { AllowGuest, CurrentUser, CurrentViewer, MinRole, parse, type SessionUser, type Viewer } from './http';
import { exportRows, homeSummary, listTenders, ListQuery, tenderDetail } from './queries';
import { readUploads, removeUploads, uploadOptions, type DiskUpload } from './uploads';

@Controller()
export class TendersController {
  @AllowGuest()
  @Get('home')
  home(@CurrentViewer() user: Viewer) {
    return homeSummary(user);
  }

  @AllowGuest()
  @Get('tenders')
  list(@Query() query: unknown, @CurrentViewer() user: Viewer) {
    return listTenders(parse(ListQuery, query), user);
  }

  /** CSV of the filtered list. Cells starting with = + - @ are escaped against formula injection. */
  @Get('tenders/export.csv')
  async export(@Query() query: unknown, @CurrentUser() user: SessionUser, @Res() res: Response) {
    const rows = await exportRows(parse(ListQuery, { ...(query as object), limit: 100 }), user);
    const head = [
      'Tender number',
      'Title',
      'Buyer',
      'State',
      'Score',
      'Work type',
      'Value',
      'Deposit',
      'Closing (IST)',
      'Eligibility',
      'Team status',
      'Assignee',
      'Sources',
    ];
    const lines = rows.map((r) =>
      [
        r.tender_number,
        r.title,
        r.buyer,
        r.state,
        r.score,
        r.work_type ? WORK_TYPE_LABEL[r.work_type as WorkType] : '',
        r.value_paise === null ? 'Not stated' : formatINR(r.value_paise as number),
        r.deposit_paise === null ? 'Not stated' : formatINR(r.deposit_paise as number),
        r.closing_at ? formatIST(r.closing_at as Date, r.closing_time_stated as boolean) : 'Not stated',
        r.eligibility ?? '',
        TEAM_STATUS_LABEL[r.team_status as TeamStatus],
        r.assignee_name ?? '',
        r.sources ?? '',
      ]
        .map((v) => csvCell(v === null || v === undefined ? '' : String(v)))
        .join(','),
    );
    await audit(db(), {
      userId: user.id,
      action: 'tenders.export',
      recordType: 'tender',
      recordId: null,
      after: { rows: rows.length },
    });
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="tenders-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('\uFEFF' + [head.join(','), ...lines].join('\r\n'));
  }

  @AllowGuest()
  @Get('tenders/:id')
  async detail(@Param('id', ParseUUIDPipe) id: string, @CurrentViewer() user: Viewer) {
    const d = await tenderDetail(id, user);
    if (!d) throw new DomainError('NOT_FOUND', 'Tender not found', 404);
    return d;
  }

  @Post('tenders/check-duplicates')
  async checkDuplicates(@Body() body: unknown) {
    const b = parse(
      z.object({ title: z.string().min(3), buyer: z.string().min(2), tenderNumber: z.string().optional().nullable() }),
      body,
    );
    const d = await findDuplicates({ ...b, closingAt: null, valuePaise: null });
    return { exact: d.exact.map(pick), similar: d.similar.map(pick) };
  }

  /** Add by hand: a portal link or number plus details, or uploaded files. */
  @Post('tenders')
  @UseInterceptors(FilesInterceptor('files', MAX_UPLOAD_FILES, uploadOptions(MAX_UPLOAD_FILES)))
  async add(@Body() body: unknown, @UploadedFiles() files: DiskUpload[] | undefined, @CurrentUser() user: SessionUser) {
    try {
      return await this.addTender(body, await readUploads(files), user);
    } finally {
      await removeUploads(files);
    }
  }

  private async addTender(body: unknown, files: { name: string; body: Buffer }[], user: SessionUser) {
    const b = parse(
      z
        .object({
          // U-04: the add form says the same, and shows the 5-character rule before it is broken.
          title: z.string().trim().min(1, 'Enter the tender title').min(5, 'Use at least 5 characters').max(500),
          buyer: z.string().trim().min(2, 'Enter the buyer').max(300),
          tenderNumber: z
            .string()
            .trim()
            .max(80)
            .optional()
            .transform((v) => v || null),
          closingAt: z.string().trim().min(1, 'Enter the closing date'),
          portalUrl: z
            .string()
            .trim()
            .url('Enter a full address starting with https://')
            .optional()
            .or(z.literal(''))
            .transform((v) => v || null),
          valueText: z
            .string()
            .trim()
            .max(60)
            .optional()
            .transform((v) => v || null),
          state: z
            .string()
            .trim()
            .max(80)
            .optional()
            .transform((v) => v || null),
          sourceLabel: z.string().trim().min(2, 'Say where you found it').max(80),
          note: z
            .string()
            .trim()
            .max(2000)
            .optional()
            .transform((v) => v || null),
          force: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false),
        })
        .superRefine((v, ctx) => {
          // Checked inside the schema so every field error comes back in one response.
          if (v.closingAt) {
            const d = parseIndianDateTime(v.closingAt);
            if (!d.ok)
              ctx.addIssue({
                code: 'custom',
                path: ['closingAt'],
                message: 'Use day-month-year, for example 21-08-2026 11:00',
              });
            else if (d.at.getTime() < Date.now() - 60_000)
              ctx.addIssue({ code: 'custom', path: ['closingAt'], message: 'The closing date has passed' });
          }
          if (v.valueText) {
            const a = parseIndianAmount(v.valueText);
            if (!a.ok)
              ctx.addIssue({
                code: 'custom',
                path: ['valueText'],
                message: `Could not read this amount (${a.reason}). Try "38 lakh" or "₹38,00,000".`,
              });
          }
        }),
      body,
    );
    const closing = parseIndianDateTime(b.closingAt);
    if (!closing.ok) throw new DomainError('VALIDATION', 'Check the closing date', 400); // unreachable: checked above
    const t = await addManualTender(
      user,
      { ...b, closingAt: closing.at, closingTimeStated: closing.timeStated },
      files,
    );
    return { id: t.id };
  }

  /** Change team status. Needs expectedVersion: outdated → 409, not allowed → 422. */
  @Post('tenders/:id/status')
  @MinRole('reviewer')
  async status(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        to: z.enum(TEAM_STATUSES),
        expectedVersion: z.number().int().positive(),
        reason: z.string().trim().max(500).optional().nullable(),
        reasonCode: z.enum(SKIP_REASONS).optional().nullable(),
        submissionRef: z.string().trim().max(120).optional().nullable(),
        submittedAt: z.string().optional().nullable(),
      }),
      body,
    );
    let submittedAt: Date | null = null;
    if (b.submittedAt) {
      const d = parseIndianDateTime(b.submittedAt);
      if (!d.ok)
        throw new DomainError('VALIDATION', 'Check the submission time', 400, {
          fieldErrors: { submittedAt: 'Use day-month-year, for example 20-08-2026 16:30' },
        });
      submittedAt = d.at;
    }
    const reason = b.reasonCode ? (b.reason ? `${b.reasonCode}: ${b.reason}` : b.reasonCode) : b.reason;
    const t = await changeTeamStatus(user, {
      tenderId: id,
      to: b.to,
      expectedVersion: b.expectedVersion,
      reason,
      submissionRef: b.submissionRef,
      submittedAt,
      channel: 'dashboard',
    });
    if (b.to === 'skipped' && b.reasonCode === 'not_relevant')
      await recordFeedback(user, id, false, b.reason ?? 'Skipped as not relevant', null);
    return { version: t.version, teamStatus: t.team_status };
  }

  /** Select several to assign or skip. Bulk skip needs one shared reason. Each tender reports its own result. */
  @Post('tenders/bulk')
  @MinRole('reviewer')
  async bulk(@Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z
        .object({
          ids: z.array(z.string().uuid()).min(1).max(100),
          action: z.enum(['assign', 'skip']),
          assigneeId: z.string().uuid().nullable().optional(),
          reasonCode: z.enum(SKIP_REASONS).optional(),
          reason: z.string().trim().max(500).optional(),
        })
        .refine((v) => v.action !== 'skip' || !!v.reasonCode, {
          message: 'Bulk skip needs one shared reason',
          path: ['reasonCode'],
        }),
      body,
    );
    const results: { id: string; ok: boolean; message?: string }[] = [];
    for (const id of b.ids) {
      try {
        if (b.action === 'assign') await assignTender(user, id, b.assigneeId ?? null);
        else
          await changeTeamStatus(user, {
            tenderId: id,
            to: 'skipped',
            reason: b.reason ? `${b.reasonCode}: ${b.reason}` : b.reasonCode!,
            channel: 'dashboard',
          });
        results.push({ id, ok: true });
      } catch (e) {
        results.push({ id, ok: false, message: e instanceof Error ? e.message : 'Failed' });
      }
    }
    return { results };
  }

  @Post('tenders/:id/assign')
  @MinRole('reviewer')
  async assign(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({ assigneeId: z.string().uuid().nullable(), expectedVersion: z.number().int().positive() }),
      body,
    );
    const t = await assignTender(user, id, b.assigneeId, b.expectedVersion);
    return { version: t.version };
  }
}

const pick = (d: { id: string; title: string; tender_number: string; team_status: string }) => ({
  id: d.id,
  title: d.title,
  tenderNumber: d.tender_number,
  teamStatus: d.team_status,
});
