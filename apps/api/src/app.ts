import 'reflect-metadata';
import { Module, type LogLevel } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { activeReader } from '@tf/core';
import { db } from '@tf/db';
import { AdminController } from './admin.controller';
import { ReportsController } from './reports.controller';
import { SourcesController } from './sources.controller';
import { AuthController } from './auth.controller';
import { GuestRedactInterceptor } from './guest-redact';
import { AuthGuard, ErrorFilter, requestId } from './http';
import { DEFAULT_LIMITS, rateLimiter, type RateLimits } from './rate-limit';
import { DemoController } from './demo.controller';
import { TendersController } from './tenders.controller';
import { TenderWorkController } from './tender-work.controller';
import { DocumentsController } from './documents.controller';
import { ReviewQueueController } from './review-queue.controller';
import { UsersController } from './users.controller';
import { SimulatorController, WebhookController } from './whatsapp.controller';
import { sweepUploadDir } from './uploads';
import { securityHeaders } from './security-headers';

@Module({
  controllers: [
    AuthController,
    TendersController,
    TenderWorkController,
    DocumentsController,
    ReviewQueueController,
    AdminController,
    SourcesController,
    ReportsController,
    UsersController,
    WebhookController,
    SimulatorController,
    DemoController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: ErrorFilter },
    { provide: APP_INTERCEPTOR, useClass: GuestRedactInterceptor },
  ],
})
class ApiModule {}

/** Builds the API with all its middleware, without listening. main.ts listens; the API tests call it directly. */
export async function createApp(opts: { logger?: LogLevel[] | false; rateLimits?: RateLimits } = {}) {
  // rawBody keeps the exact bytes for the webhook signature check.
  const app = await NestFactory.create<NestExpressApplication>(ApiModule, {
    rawBody: true,
    logger: opts.logger ?? ['log', 'warn', 'error'],
  });
  sweepUploadDir();
  // Requests come through the dashboard's /api rewrite on loopback: trust only that hop (see rate-limit.ts).
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(requestId);
  app.use(rateLimiter(opts.rateLimits ?? DEFAULT_LIMITS));
  app.use(cookieParser());
  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: '2mb' });
  app.getHttpAdapter().get('/health', async (_req, res) => {
    // For the outside uptime service (PRD §12): the API answers, the database responds and the worker has
    // checked in within 5 minutes. So the team hears when collection stops, not only when the site is down.
    const reply = res as { status: (n: number) => { json: (b: unknown) => void } };
    try {
      const r = await db().query<{ age: number | null }>(
        `select extract(epoch from now() - (value->>'worker')::timestamptz)::int as age from settings
          where key = 'heartbeat'`,
      );
      const age = r.rows[0]?.age ?? null; // null: a fresh install whose worker has not started yet
      const workerOk = age === null || age < 300;
      reply.status(workerOk ? 200 : 503).json({
        ok: workerOk,
        database: 'ok',
        worker: age === null ? 'starting' : workerOk ? 'ok' : 'stale',
        workerSecondsSinceCheckIn: age,
        documentReader: activeReader().kind, // C-04: 'claude' when a key is set, 'rules' otherwise
      });
    } catch {
      reply.status(503).json({ ok: false, database: 'unreachable' });
    }
  });
  return app;
}
