/**
 * `npm run trial:report [-- YYYY-MM-DD]`: writes the trial report for one IST day (yesterday by default, the last
 * full day) to var/trial/<day>.md and prints where it went. Reads the database only.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DAY } from '@tf/domain';
import { closeDb } from '@tf/db';
import { gatherTrialDay, isoDay, parseTrialDate, renderTrialDay } from './trial-report';

async function main() {
  const arg = process.argv[2];
  const day = arg ? parseTrialDate(arg) : new Date(Date.now() - DAY);
  const report = await gatherTrialDay(day);
  const dir = resolve(__dirname, '..', '..', '..', 'var', 'trial');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${isoDay(report.day)}.md`);
  writeFileSync(file, renderTrialDay(report));
  console.log(`Trial report written to ${file}`);
  await closeDb();
}

main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
