import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  accuracyReport,
  closeRecallSample,
  createRecallSample,
  DomainError,
  feedbackReview,
  resultsReport,
  getRecallSample,
  labelRecallItem,
  sendDigest,
  sendWeeklyFeedbackReview,
  skipReasonsReport,
  sourcesReport,
  targetsReport,
} from '@tf/core';
import { audit, db } from '@tf/db';
import { AllowGuest, CurrentUser, CurrentViewer, MinRole, parse, type SessionUser, type Viewer } from './http';

/** Blanks every free-text `reason` in a report, at any depth. */
function withoutNotes<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (k, v: unknown) => (k === 'reason' ? null : v))) as T;
}

/** Reports and the measurements behind them: PRD targets, the recall sample, feedback review and the digest. */
@Controller()
@MinRole('admin')
export class ReportsController {
  // ---------- reports (PRD §14 phase 3) and the weekly feedback review (PRD §7) ----------

  @AllowGuest()
  @Get('reports')
  @MinRole('reviewer')
  async reports(@CurrentViewer() viewer: Viewer, @Query('days') daysRaw?: string) {
    const days = Math.min(365, Math.max(7, Number(daysRaw) || 30));
    const [feedback, sources, skips, results, accuracy] = await Promise.all([
      feedbackReview(daysRaw ? days : 7), // the review is weekly unless a period is chosen
      sourcesReport(days),
      skipReasonsReport(days),
      resultsReport(days),
      accuracyReport(8),
    ]);
    // Team notes stay inside the team: a guest sees the counts, not what people wrote (D-013).
    const shown = viewer.role === 'guest' ? withoutNotes(feedback) : feedback;
    return { days, feedback: shown, sources, skips, results, accuracy };
  }

  /** PRD §1 targets, measured the way the PRD says, and the §12 monitoring list. */
  @AllowGuest()
  @Get('reports/targets')
  @MinRole('reviewer')
  async targets() {
    return targetsReport(7);
  }

  /** The weekly recall sample: up to 200 raw listings, labelled blind (PRD §1, §13). */
  @Get('reports/recall-sample')
  @MinRole('reviewer')
  async recallSample(@Query('id') id?: string) {
    const n = id === undefined ? undefined : parse(z.coerce.number().int().positive(), id);
    return { sample: await getRecallSample(n) };
  }

  @Post('reports/recall-sample')
  @MinRole('reviewer')
  async startRecallSample(@CurrentUser() user: SessionUser) {
    const id = await createRecallSample(user.id);
    await audit(db(), {
      userId: user.id,
      action: 'recall_sample.create',
      recordType: 'recall_sample',
      recordId: String(id),
    });
    return { sample: await getRecallSample(id) };
  }

  @Post('reports/recall-sample/:id/label')
  @MinRole('reviewer')
  async labelRecall(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(z.object({ tenderId: z.string().uuid(), software: z.boolean() }), body);
    if (!(await labelRecallItem(id, b.tenderId, b.software, user.id)))
      throw new DomainError('NOT_FOUND', 'That listing is not in an open sample', 404);
    return { ok: true };
  }

  @Post('reports/recall-sample/:id/close')
  @MinRole('reviewer')
  async closeRecall(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: SessionUser) {
    if (!(await closeRecallSample(id, user.id))) throw new DomainError('NOT_FOUND', 'That sample is not open', 404);
    await audit(db(), {
      userId: user.id,
      action: 'recall_sample.close',
      recordType: 'recall_sample',
      recordId: String(id),
    });
    return { sample: await getRecallSample(id) };
  }

  @Post('reports/feedback-review/send')
  async sendFeedbackReview() {
    const r = await sendWeeklyFeedbackReview();
    return { ok: true, causes: r.causes.length };
  }

  @Post('digest/send')
  async digestNow() {
    return sendDigest('manual');
  }
}
