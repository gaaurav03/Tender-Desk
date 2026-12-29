import { one, q, type Queryable } from '@tf/db';
import { decideWorkType, type RulesConfig } from '@tf/domain';
import { type TenderRow } from './changes';
import { currentProfile } from './infra';

export async function saveRejection(
  c: Queryable,
  t: TenderRow,
  decision: ReturnType<typeof decideWorkType>,
  rules: RulesConfig,
) {
  const profile = await currentProfile(c);
  const a = (await one<{ id: string }>(
    c,
    `insert into assessments (tender_id, tender_version, profile_version, rules_version, work_type,
      work_type_confidence, work_type_status, classification, alert_level, reasons)
     values ($1,$2,$3,$4,$5,$6,'reject',$7,'dashboard',$8) returning id`,
    [
      t.id,
      t.version,
      profile.version,
      rules.version,
      decision.judgement.workType,
      decision.judgement.confidence,
      JSON.stringify(decision),
      JSON.stringify([decision.why, decision.judgement.reason]),
    ],
  ))!;
  await c.query(
    `update tenders set pipeline_stage = 'rejected', work_type = $2, work_type_confidence = $3, latest_assessment_id =
      $4, alert_level = 'dashboard', score = null where id = $1`,
    [t.id, decision.judgement.workType, decision.judgement.confidence, a.id],
  );
  await c.query(
    `update review_items set state = 'resolved', resolution = 'rejected by rules', resolved_at = now()
      where tender_id = $1 and state = 'open' and kind = 'unsure_work_type'`,
    [t.id],
  );
}

export async function openReview(c: Queryable, tenderId: string, kind: string, detail: object) {
  await c.query(
    `insert into review_items (tender_id, kind, detail) values ($1,$2,$3) on conflict (tender_id, kind)
      where state = 'open' do update set detail = excluded.detail`,
    [tenderId, kind, JSON.stringify(detail)],
  );
}

export type FactMap = Map<
  string,
  {
    value: unknown;
    display: string;
    certainty: string;
    method: string;
    page: number | null;
    quote: string | null;
    all: unknown[];
  }
>;

export async function currentFacts(c: Queryable, tenderId: string): Promise<FactMap> {
  const rows = await q<{
    field: string;
    value: unknown;
    display: string;
    certainty: string;
    method: string;
    page: number | null;
    quote: string | null;
    superseded_by: string | null;
  }>(
    c,
    'select field, value, display, certainty, method, page, quote, superseded_by from facts where tender_id = $1 order by created_at',
    [tenderId],
  );
  const m: FactMap = new Map();
  for (const r of rows.filter((x) => x.superseded_by === null)) m.set(r.field, { ...r, all: [] });
  for (const r of rows) m.get(r.field)?.all.push(r.value);
  return m;
}
