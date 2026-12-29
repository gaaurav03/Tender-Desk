import { db, q, tx } from '@tf/db';
import { DomainError } from './workflow';

// ---------- weekly recall sample (PRD §1, §13) ----------

/**
 * Draws up to `size` raw listings first seen in the last 7 days, at random, and records what the system
 * decided for each. The labeller never sees that decision until the sample closes, so the label is blind.
 * The review queue counts as found (PRD §13).
 */
export async function createRecallSample(userId: string, size = 200) {
  return tx(async (c) => {
    const open = await q<{ id: number }>(c, 'select id from recall_samples where closed_at is null');
    if (open.length) throw new DomainError('SAMPLE_OPEN', 'A sample is already open. Finish labelling it first.', 409);
    const s = (
      await q<{ id: number }>(
        c,
        `insert into recall_samples (created_by, period_from, period_to) values ($1, now() - interval '7 days', now())
          returning id`,
        [userId],
      )
    )[0]!;
    await c.query(
      `insert into recall_sample_items (sample_id, tender_id, position, system_verdict)
       select $1, t.id, row_number() over (), case
           when t.work_type in ('custom_build','support','testing_integration','staffing','mixed') then 'software'
           when t.work_type = 'unsure' or t.work_type is null or exists (select 1 from review_items r
             where r.tender_id = t.id and r.kind = 'unsure_work_type' and r.state = 'open') then 'review'
           else 'rejected' end
         from (select * from tenders where first_seen_at > now() - interval '7 days' and not is_reverse_auction
           and flags->>'mergedInto' is null order by random() limit $2) t`,
      [s.id, size],
    );
    const n = (
      await q<{ n: number }>(c, 'select count(*)::int n from recall_sample_items where sample_id = $1', [s.id])
    )[0]!.n;
    if (!n) throw new DomainError('NOTHING_TO_SAMPLE', 'No listings were first seen in the last 7 days.', 422);
    return s.id;
  });
}

export async function getRecallSample(id?: number) {
  const pool = db();
  const s = (
    await q<{ id: number; created_at: Date; closed_at: Date | null; created_by_name: string }>(
      pool,
      `select s.id, s.created_at, s.closed_at, u.name created_by_name from recall_samples s
        join users u on u.id = s.created_by ${id ? 'where s.id = $1' : ''} order by s.id desc limit 1`,
      id ? [id] : [],
    )
  )[0];
  if (!s) return null;
  const items = await q<{
    tender_id: string;
    position: number;
    title: string;
    buyer: string;
    source: string;
    label: boolean | null;
    system_verdict: string;
  }>(
    pool,
    `select i.tender_id, i.position, t.title, t.buyer, (select src.name from tender_sightings ts
      join sources src on src.id = ts.source_id where ts.tender_id = t.id order by ts.first_seen_at limit 1) source,
            i.label, i.system_verdict
       from recall_sample_items i join tenders t on t.id = i.tender_id where i.sample_id = $1 order by i.position`,
    [s.id],
  );
  // Blind labelling: what the system decided stays hidden until the sample is closed.
  return { ...s, items: items.map((i) => (s.closed_at ? i : { ...i, system_verdict: null })) };
}

export async function labelRecallItem(sampleId: number, tenderId: string, label: boolean, userId: string) {
  const r = await db().query(
    `update recall_sample_items i set label = $3, labelled_by = $4, labelled_at = now()
      from recall_samples s where s.id = i.sample_id and s.closed_at is null and i.sample_id = $1 and i.tender_id = $2`,
    [sampleId, tenderId, label, userId],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function closeRecallSample(sampleId: number, userId: string) {
  return tx(async (c) => {
    const left = (
      await q<{ n: number }>(
        c,
        'select count(*)::int n from recall_sample_items where sample_id = $1 and label is null',
        [sampleId],
      )
    )[0]!.n;
    if (left) throw new DomainError('SAMPLE_INCOMPLETE', `${left} listings are not labelled yet.`, 422);
    const r = await c.query(
      'update recall_samples set closed_at = now(), closed_by = $2 where id = $1 and closed_at is null',
      [sampleId, userId],
    );
    return (r.rowCount ?? 0) > 0;
  });
}
