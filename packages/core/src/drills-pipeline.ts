import { db, one, q } from '@tf/db';
import { normalizeTenderNumber } from '@tf/domain';
import { extractInSandbox, readGemFields } from '@tf/documents';
import { getSettings, setSetting } from './settings';
import { activeUsers, checkMessage, queueMessage, sendMessage } from './notify';
import { report, GEM } from './drill-kit';

/**
 * PRD drill: "Make WhatsApp unavailable. Emails go out and no duplicates follow."
 * The 10-minute fallback wait is skipped by running the fallback check directly. Covers an alert
 * (WhatsApp only, so email is added) and a closing reminder (already sent by email too, so no second email).
 */
export async function whatsappDrill() {
  const pool = db();
  const [admin] = await activeUsers(pool, ['admin']);
  if (!admin) throw new Error('No active admin');
  const slot = new Date().toISOString();
  await setSetting(pool, 'whatsapp', { simulateOutage: true }, null);
  let alertId: string;
  let reminderWa: string;
  try {
    alertId =
      (
        await queueMessage(pool, {
          recipient: admin,
          tenderId: null,
          type: 'drill_alert',
          text: '*Failure drill*\nWhatsApp outage test alert',
          version: 0,
          slot,
          urgent: true,
        })
      )[0] ?? '';
    const reminderIds = await queueMessage(pool, {
      recipient: admin,
      tenderId: null,
      type: 'drill_reminder',
      text: '*Failure drill*\nClosing reminder test',
      version: 0,
      slot,
      urgent: true,
      channels: ['whatsapp', 'email'],
    });
    reminderWa = (await one<{ id: string }>(
      pool,
      `select id from messages where id = any($1) and channel = 'whatsapp'`,
      [reminderIds],
    ))!.id;
    for (const id of [alertId, ...reminderIds]) await sendMessage(id); // WhatsApp fails, email for the reminder goes out
    // Ten minutes later (twice, as a retried job would): the fallback check.
    for (let i = 0; i < 2; i++) for (const id of [alertId, reminderWa]) await checkMessage(id, 'fallback');
    const fallbacks = await q<{ id: string }>(pool, `select id from messages where fallback_of = any($1)`, [
      [alertId, reminderWa],
    ]);
    for (const f of fallbacks) await sendMessage(f.id);
  } finally {
    await setSetting(pool, 'whatsapp', { simulateOutage: false }, null);
  }
  // WhatsApp is back and the pending retry fires: it must not send a copy of what email already delivered.
  for (const id of [alertId, reminderWa]) await sendMessage(id);
  const rows = await q<{ type: string; channel: string; state: string; error: string | null }>(
    pool,
    `select type, channel, state, error from messages where recipient_id = $1
      and created_at >= $2::timestamptz - interval '1 second' and type like 'drill_%' order by type, channel`,
    [admin.id, slot],
  );
  console.table(rows);
  const count = (type: string, channel: string, state?: string) =>
    rows.filter((r) => r.type === type && r.channel === channel && (!state || r.state === state)).length;
  return report([
    ['alert: email went out instead', count('drill_alert', 'email', 'delivered') === 1],
    [
      'alert: the WhatsApp copy was cancelled, not sent later',
      count('drill_alert', 'whatsapp', 'cancelled') === 1 && count('drill_alert', 'whatsapp', 'delivered') === 0,
    ],
    [
      'reminder: exactly one email, no extra fallback email',
      count('drill_reminder', 'email') === 1 && count('drill_reminder', 'email', 'delivered') === 1,
    ],
    ['reminder: the WhatsApp copy was not sent later', count('drill_reminder', 'whatsapp', 'delivered') === 0],
    ['outage switch is off again', !(await getSettings(pool)).whatsapp.simulateOutage],
  ]);
}

/**
 * EC-25: the sample bid GEM/2026/B/7745123 is served as a scanned page turned 90 degrees, with no
 * text layer. It is read the production way: in the sandbox process, rotated, OCR in English and
 * Hindi, then the standard GeM fields read by code. OCR-read money and dates stay "Needs checking".
 */
export async function documentsDrill() {
  const pool = db();
  const number = 'GEM/2026/B/7745123';
  const tender = await one<{ id: string; closing_at: Date }>(
    pool,
    'select id, closing_at from tenders where tender_number_norm = $1',
    [normalizeTenderNumber(number)],
  );
  if (!tender) throw new Error(`${number} is not in the database. Run npm run demo:reset first.`);
  const bytes = new Uint8Array(await (await fetch(`${GEM}/showbidDocument/39`)).arrayBuffer());

  const off = await extractInSandbox(bytes, 'scan.pdf', { ocr: false });
  const t0 = Date.now();
  const on = await extractInSandbox(bytes, 'scan.pdf', { ocr: true });
  console.log(`OCR took ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (!on.ok) throw new Error(`OCR read failed: ${on.message}`);
  const facts = readGemFields(on.pages);
  const get = (f: string) => facts.find((x) => x.field === f);
  console.table(
    on.pages.map((p) => ({ page: p.page, method: p.method, confidence: p.confidence, chars: p.text.length })),
  );
  console.table(
    ['closing_at', 'estimated_value', 'emd', 'turnover_requirement', 'experience_years'].map((f) => ({
      field: f,
      read: get(f)?.display ?? '(not found)',
      page: get(f)?.page ?? '',
    })),
  );
  const closing = get('closing_at')?.value as { at?: string } | null | undefined;
  const stored = await q<{ field: string; certainty: string }>(
    pool,
    `select field, certainty from facts where tender_id = $1 and superseded_by is null and method = 'code'
      and field in ('estimated_value','emd')`,
    [tender.id],
  );
  return report([
    [
      'without OCR, the scanned pages are detected and nothing is guessed from them',
      !off.ok || off.pages.every((p) => p.method === 'needs_ocr'),
    ],
    ['with OCR, every page is read by OCR', on.pages.length > 0 && on.pages.every((p) => p.method === 'ocr')],
    ['OCR confidence is recorded for every page', on.pages.every((p) => typeof p.confidence === 'number')],
    [
      'the closing date read from the scan matches the portal listing',
      !!closing?.at && new Date(closing.at).getTime() === tender.closing_at.getTime(),
    ],
    ['estimated value read from the scan (45 lakh)', get('estimated_value')?.value === 4_500_000 * 100],
    ['deposit read from the scan (90,000)', get('emd')?.value === 90_000 * 100],
    [
      'in the app, OCR-read value and deposit are shown as "Needs checking", not certain',
      stored.length > 0 && stored.every((f) => f.certainty === 'needs_checking'),
    ],
  ]);
}
