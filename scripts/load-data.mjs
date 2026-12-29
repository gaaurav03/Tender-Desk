#!/usr/bin/env node
// Fills a load-test database with copies of the tenders already in it, so the list, search and home queries run
// over thousands of rows (C-08). Each copy gets a new ID, tender number and first-seen time, and its own sightings.
// Only for a database whose name ends in "_load": it never touches the development or test data.
//
//   DATABASE_URL=postgres://tender:tender@localhost:5433/tender_finder_load node scripts/load-data.mjs 25
import pg from 'pg';

const url = process.env.DATABASE_URL ?? '';
const copies = Number(process.argv[2] ?? 25);
if (!/_load(\?|$)/.test(url)) {
  console.error('DATABASE_URL must name a database ending in _load.');
  process.exit(1);
}
if (!Number.isInteger(copies) || copies < 1 || copies > 200) {
  console.error('Give the number of copies, 1 to 200.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const before = (await client.query('select count(*)::int as n from tenders')).rows[0].n;
  await client.query('begin');
  // Every column of the original, except the generated search column, with a new identity.
  const cols = (
    await client.query(
      `select column_name from information_schema.columns
        where table_name = 'tenders' and is_generated = 'NEVER' order by ordinal_position`,
    )
  ).rows.map((r) => r.column_name);
  const pick = cols.map((c) =>
    c === 'id'
      ? 'gen_random_uuid()'
      : c === 'tender_number'
        ? `t.tender_number || '/L' || g`
        : c === 'tender_number_norm'
          ? `t.tender_number_norm || '/l' || g`
          : c === 'latest_assessment_id' || c === 'parent_tender_id'
            ? 'null::uuid'
            : c === 'first_seen_at'
              ? `t.first_seen_at - g * interval '37 minutes'`
              : `t.${c}`,
  );
  await client.query(
    `create temp table copies on commit drop as
       select t.id as original, g, ${pick.map((p, i) => `${p} as ${cols[i]}`).join(', ')}
         from tenders t cross join generate_series(1, $1) g
        where t.tender_number !~ '/L[0-9]+$'`,
    [copies],
  );
  await client.query(`insert into tenders (${cols.join(', ')}) select ${cols.join(', ')} from copies`);
  await client.query(
    `insert into tender_sightings (tender_id, source_id, source_ref, url, first_seen_at, last_seen_at)
     select c.id, s.source_id, s.source_ref || '/L' || c.g, s.url, c.first_seen_at, c.first_seen_at
       from copies c join tender_sightings s on s.tender_id = c.original`,
  );
  await client.query('commit');
  await client.query('analyze tenders');
  await client.query('analyze tender_sightings');
  const after = (await client.query('select count(*)::int as n from tenders')).rows[0].n;
  console.log(`Tenders: ${before} → ${after}`);
} catch (e) {
  await client.query('rollback').catch(() => undefined);
  throw e;
} finally {
  await client.end();
}
