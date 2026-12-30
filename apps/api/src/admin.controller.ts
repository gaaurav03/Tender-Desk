import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  aiSpentTodayPaise,
  boss,
  currentProfile,
  currentRules,
  activeReader,
  DomainError,
  getSettings,
  JOBS,
  previewRules,
  saveRules,
  setSetting,
  settingsPatchSchema,
  SETTINGS_KEYS,
  type Settings,
} from '@tf/core';
import { audit, db, q, QUEUE_SCHEMA, tx } from '@tf/db';
import type { CompanyProfileData, RulesConfig } from '@tf/domain';
import { CurrentUser, MinRole, parse, type SessionUser } from './http';
import { decodeCursor, PageQuery, toPage } from './paging';

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-03-31');

const Registration = z.object({
  type: z.string().trim().min(2, 'Name the registration'),
  number: z.string().max(80).nullable().optional(),
  validUntil: IsoDate.nullable().optional(),
});

/** Mirrors CompanyProfileData in @tf/domain. A missing turnover year is left out, never stored as zero. */
const Profile = z
  .object({
    name: z.string().trim().min(2, 'Enter the company name'),
    turnoverByFy: z.record(
      z.string().regex(/^\d{4}-\d{2}$/, 'Use financial years like 2025-26'),
      z.number().int().nonnegative(),
    ),
    incorporatedOn: IsoDate.nullable(),
    projects: z.array(
      z.object({
        title: z.string().min(2),
        client: z.string().min(2),
        clientType: z.enum(['government', 'psu', 'private']),
        valuePaise: z.number().int().nonnegative(),
        completedOn: IsoDate.nullable(),
      }),
    ),
    registrations: z.array(Registration),
    mainSkills: z.array(z.string().trim().min(1)).min(1, 'Add at least one main skill'),
    relatedSkills: z.array(z.string().trim().min(1)),
    preferredValue: z
      .object({ minPaise: z.number().int().nonnegative(), maxPaise: z.number().int().positive() })
      .refine((v) => v.maxPaise > v.minPaise, 'Maximum must be above minimum'),
    preferredStates: z.array(z.string()),
    remotePreferred: z.boolean(),
    onsiteStates: z.array(z.string()),
    standingDocuments: z.array(z.object({ title: z.string().min(2), expiresOn: IsoDate.nullable() })),
  })
  .strict() satisfies z.ZodType<CompanyProfileData>;

@Controller()
@MinRole('admin')
export class AdminController {
  // ---------- company profile ----------

  @Get('company-profile')
  @MinRole('member')
  async profile() {
    const p = await currentProfile();
    const history = await q(
      db(),
      `select p.version, p.active_from, p.note, u.name as created_by from company_profiles p
        left join users u on u.id = p.created_by order by version desc limit 20`,
    );
    return { ...p, history };
  }

  /** Editing creates a new version. Open tenders are re-assessed against it. */
  @Put('company-profile')
  async saveProfile(@Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        data: Profile,
        note: z.string().trim().min(3, 'Describe the change in at least 3 characters').max(300),
        expectedVersion: z.number().int().positive(),
      }),
      body,
    );
    return tx(async (c) => {
      await c.query(`select pg_advisory_xact_lock(hashtext('company-profile.save'))`);
      const cur = await currentProfile(c);
      if (b.expectedVersion !== cur.version)
        throw new DomainError('VERSION_CONFLICT', `Someone saved profile v${cur.version} since you opened it`, 409, {
          currentVersion: cur.version,
        });
      const version = cur.version + 1;
      await c.query('insert into company_profiles (version, data, created_by, note) values ($1,$2,$3,$4)', [
        version,
        JSON.stringify(b.data),
        user.id,
        b.note,
      ]);
      await audit(c, {
        userId: user.id,
        action: 'profile.save',
        recordType: 'company_profile',
        recordId: String(version),
        before: { version: cur.version },
        after: { version, note: b.note },
      });
      const open = await q<{ id: string }>(
        c,
        `select id from tenders where pipeline_stage = 'assessed' and closing_at > now() and not is_reverse_auction`,
      );
      const b2 = await boss();
      for (const t of open)
        await b2.send(JOBS.assess, { tenderId: t.id }, {
          singletonKey: `assess:${t.id}`,
          db: { executeSql: (text: string, values: unknown[]) => c.query(text, values) },
        } as never);
      return { version, reassessing: open.length };
    });
  }

  // ---------- rules ----------

  @Get('rules')
  @MinRole('member')
  async rules() {
    const r = await currentRules();
    const history = await q(
      db(),
      `select r.version, r.created_at, r.note, u.name as created_by from rules_versions r
        left join users u on u.id = r.created_by order by version desc limit 20`,
    );
    return { rules: r, history };
  }

  /** Before saving a rule change, show its effect on the last 200 tenders. */
  @Post('rules/preview')
  async preview(@Body() body: unknown) {
    return previewRules(validRules(body));
  }

  @Put('rules')
  async saveRulesVersion(@Body() body: unknown, @CurrentUser() user: SessionUser) {
    const b = parse(
      z.object({
        note: z.string().trim().min(3, 'Describe the change in at least 3 characters').max(300),
        rules: z.unknown(),
        expectedVersion: z.number().int().positive(),
      }),
      body,
    );
    return saveRules(user, validRules(b.rules), b.note, b.expectedVersion);
  }

  // ---------- settings ----------

  @Get('settings')
  async settings() {
    const s = await getSettings();
    const spentToday = await aiSpentTodayPaise();
    const calls = await q(
      db(),
      `select provider, model, count(*)::int as n, coalesce(sum(cost_paise),0)::bigint as paise from ai_calls
        where created_at > now() - interval '7 days' group by provider, model`,
    );
    const messages = await q(
      db(),
      `select channel, state, count(*)::int as n from messages where created_at > now() - interval '30 days'
        group by channel, state order by channel, state`,
    );
    return { settings: s, aiSpentTodayPaise: spentToday, aiCalls: calls, messages, reader: activeReader() };
  }

  /** S-10: one strict schema per group, real ranges, unknown keys and fields refused. */
  @Put('settings/:key')
  async saveSetting(@Param('key') key: string, @Body() body: unknown, @CurrentUser() user: SessionUser) {
    const k = parse(z.enum(SETTINGS_KEYS as [keyof Settings, ...(keyof Settings)[]]), key);
    const v = parse(settingsPatchSchema(k), body) as Record<string, unknown>;
    await tx(async (c) => {
      const before = (await getSettings(c))[k] as Record<string, unknown>;
      const changed = Object.keys(v).filter((f) => JSON.stringify(v[f]) !== JSON.stringify(before[f]));
      if (!changed.length) return;
      await setSetting(c, k, v, user.id);
      await audit(c, {
        userId: user.id,
        action: 'settings.save',
        recordType: 'settings',
        recordId: k,
        before: Object.fromEntries(changed.map((f) => [f, before[f]])),
        after: Object.fromEntries(changed.map((f) => [f, v[f]])),
      });
    });
    return getSettings();
  }

  // ---------- jobs ----------

  /** Failed jobs appear in the admin screen with their error and a Retry button. */
  @Get('jobs/failed')
  async failedJobs(@Query() query: unknown) {
    const pg = parse(PageQuery(50, 100), query);
    const [at, after] = pg.cursor ? decodeCursor(pg.cursor, ['ts', 'uuid']) : [null, null];
    const rows = await q<{ id: string; at: string }>(
      db(),
      `select id, name, data, output, retry_count, completed_on, created_on, coalesce(completed_on, created_on)::text as
        at
         from ${QUEUE_SCHEMA}.job where state = 'failed'
          and ($1::timestamptz is null or (coalesce(completed_on, created_on), id) < ($1::timestamptz, $2::uuid))
        order by coalesce(completed_on, created_on) desc, id desc limit $3`,
      [at, after, pg.limit + 1],
    );
    const page = toPage(rows, pg.limit, (r) => [r.at, r.id]);
    const queues = await q(
      db(),
      `select name, count(*) filter (where state in ('created','retry'))::int as waiting, count(*) filter (where state =
        'active')::int as active, min(created_on) filter (where state in ('created','retry')) as oldest
        from ${QUEUE_SCHEMA}.job group by name order by name`,
    ).catch(() => []);
    return { ...page, queues };
  }

  @Post('jobs/:name/:id/retry')
  async retry(@Param('name') name: string, @Param('id', ParseUUIDPipe) id: string) {
    // Only a failed job of one of our queues: pg-boss throws for a queue it does not know.
    const failed = await q(db(), `select 1 from ${QUEUE_SCHEMA}.job where name = $1 and id = $2 and state = 'failed'`, [
      name,
      id,
    ]);
    if (!failed.length) throw new DomainError('NOT_FOUND', 'No failed job with that ID', 404);
    await (await boss()).retry(name, id);
    return { ok: true };
  }

  @Get('audit')
  async auditLog(@Query() query: unknown) {
    const pg = parse(PageQuery(50, 100), query);
    const [before] = pg.cursor ? decodeCursor(pg.cursor, ['int']) : [null];
    const rows = await q<{ id: string }>(
      db(),
      `select a.id::text as id, a.action, a.record_type, a.record_id, a.after, a.created_at, u.name as user_name
         from audit_log a left join users u on u.id = a.user_id
        where ($1::bigint is null or a.id < $1::bigint) order by a.id desc limit $2`,
      [before, pg.limit + 1],
    );
    return toPage(rows, pg.limit, (r) => [r.id]);
  }
}

function validRules(body: unknown): RulesConfig {
  const pts = z.record(z.string(), z.number().int().min(0).max(100));
  const r = parse(
    z
      .object({
        points: z.object({ workType: pts, skills: pts, value: pts, eligibility: pts, timeLeft: pts, location: pts }),
        thresholds: z
          .object({ instantAlert: z.number().int().min(1).max(100), digest: z.number().int().min(0).max(100) })
          .passthrough(),
      })
      .passthrough()
      .refine((v) => v.thresholds.digest < v.thresholds.instantAlert, {
        message: 'The digest score must be below the instant alert score',
        path: ['thresholds', 'digest'],
      }),
    body,
  );
  return r as unknown as RulesConfig;
}
