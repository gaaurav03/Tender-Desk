import { closeDb, db, q } from '@tf/db';
import { normalizeTenderNumber } from '@tf/domain';
import { boss, stopBoss } from './infra';
import { recheckFollowed } from './scheduler';
import { DRILL_SOURCE_ID } from './sources';
import { failureDrill, gapDrill, nightlyDrill, catchupDrill } from './drills-portal';
import { control } from './drill-kit';
import { whatsappDrill, documentsDrill } from './drills-pipeline';

/**
 * Failure drills from PRD §13, run against the fake GeM server.
 *
 *   npm run drill -- captcha       captcha page with status 200: source pauses, admin alerted
 *   npm run drill -- login         unexpected login page: same as captcha
 *   npm run drill -- empty         normal page, zero rows: run fails, no tender closed
 *   npm run drill -- error         5xx from the portal: run fails, counts toward auto-pause
 *   npm run drill -- publish [portal] [n]   publish the next queued bid; portal is gem (default),
 *                                  mahatenders or nprocure
 *   npm run drill -- gap           12 tenders are published on the Maharashtra home page between two checks: the feed
 *                                  records a possible gap, and a software tender pushed off unseen shows why (PRD §4).
 *                                  Changes demo data: npm run demo:reset puts it back.
 *   npm run drill -- corrigendum <bid> [hours]   extend (or, with negative hours, bring forward) a closing date
 *   npm run drill -- cancel <bid>  cancel a bid on the portal
 *   npm run drill -- nightly       cancel a followed bid, then run the 1 AM nightly check (EC-08).
 *                                  Changes demo data: npm run demo:reset puts it back.
 *   npm run drill -- catchup       the server was off for 6 hours while bids were published: one summary,
 *                                  instant alerts only for those closing within 5 days (EC-09).
 *                                  Changes demo data: npm run demo:reset puts it back.
 *   npm run drill -- whatsapp      WhatsApp is unavailable: email goes out, and nothing is sent twice
 *   npm run drill -- documents     a scanned, rotated bid document read with OCR through the sandbox (EC-25)
 *   npm run drill -- reset         put the fake portal back to normal
 *
 * Each drill restores the portal to normal afterwards, but leaves the source paused when the
 * system paused it: resuming is a person's decision, with a written reason.
 */

async function main() {
  const [cmd, arg, arg2] = process.argv.slice(2);
  await boss('script');
  let ok = true;
  switch (cmd) {
    case 'captcha':
    case 'login':
    case 'empty':
    case 'error':
      ok = await failureDrill(cmd);
      break;
    case 'publish':
      if (arg && arg !== DRILL_SOURCE_ID)
        console.log(await control('state-publish', { portal: arg, count: arg2 ? Number(arg2) : 1 }));
      else console.log(await control('publish'));
      console.log('The next fast check (or "Run now" on the Sources page) picks it up.');
      break;
    case 'gap':
      ok = await gapDrill();
      break;
    case 'corrigendum': {
      if (!arg) throw new Error('Usage: npm run drill -- corrigendum <bid number or id> [shiftHours]');
      console.log(await control('corrigendum', { bid: arg, shiftHours: arg2 ? Number(arg2) : 72 }));
      // Followed tenders are rechecked every 30 minutes (10 in the last 48 hours) from their own
      // detail page. Mark this one due and run that same job now so the drill is visible.
      await db().query('update tenders set last_checked_at = null where tender_number_norm = $1', [
        normalizeTenderNumber(arg),
      ]);
      console.log('followed tenders rechecked:', await recheckFollowed());
      const t = await q(db(), `select tender_number, closing_at, version from tenders where tender_number_norm = $1`, [
        normalizeTenderNumber(arg),
      ]);
      console.log(t);
      break;
    }
    case 'cancel':
      if (!arg) throw new Error('Usage: npm run drill -- cancel <bid number or id>');
      console.log(await control('cancel', { bid: arg }));
      break;
    case 'reset':
      console.log(await control('reset'));
      break;
    case 'nightly':
      ok = await nightlyDrill();
      break;
    case 'catchup':
      ok = await catchupDrill();
      break;
    case 'whatsapp':
      ok = await whatsappDrill();
      break;
    case 'documents':
      ok = await documentsDrill();
      break;
    default:
      console.log(
        'Drills: captcha | login | empty | error | publish [portal] [n] | gap | corrigendum <bid> [hours] | cancel <bid> | nightly | catchup | whatsapp | documents | reset',
      );
  }
  await stopBoss();
  await closeDb();
  process.exit(ok ? 0 : 1);
}

main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  await stopBoss().catch(() => undefined);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
