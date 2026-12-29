import { one, type Queryable } from '@tf/db';
import { type EligibilityResult, type WorkType } from '@tf/domain';
import { composeTenderAlert } from '@tf/messaging';
import { getTender, scheduleNoDecision, type TenderRow } from './changes';
import { currentRules, tenderUrl } from './infra';
import { activeUsers, queueMessage } from './notify';

// ---------- alerts ----------

interface AlertCtx {
  assessmentId: string;
  level: string;
  total: number | null;
  elig: EligibilityResult;
  unknowns: string[];
  preliminary: boolean;
  workType: string;
}

/**
 * Sends the instant alert, or one follow-up when the final reading changes eligibility, crosses an
 * alert level or finds a new closing date (PRD §9 "When to send").
 */
export async function dispatchAlert(c: Queryable, t: TenderRow, a: AlertCtx) {
  const prior = await one<{
    body: { meta: { level: string; eligibility: string; closingAt: string | null; preliminary: boolean } };
  }>(c, `select body from messages where tender_id = $1 and type = 'new_tender' order by created_at asc limit 1`, [
    t.id,
  ]);
  const instant = a.level === 'instant' || a.level === 'closing_soon';
  if (t.quiet_import && !prior) return; // EC-09 / EC-10: covered by the import summary and digests
  const fresh = (await getTender(c, t.id))!;
  const view = {
    tenderId: t.id,
    score: a.total,
    title: fresh.title,
    buyer: fresh.buyer,
    office: (fresh.flags.office as string | undefined)?.split(',')[0] ?? null,
    valuePaise: fresh.value_paise,
    valueTaxNote: null,
    depositPaise: fresh.deposit_paise,
    closingAt: fresh.closing_at,
    closingTimeStated: fresh.closing_time_stated,
    eligibilityLabel: a.elig.label,
    eligibilityNote:
      a.elig.checks.find((x) => x.result === 'pass_relaxation')?.note ??
      a.elig.checks.find((x) => x.result === 'fail')?.label ??
      null,
    checks: a.unknowns.filter((u) => u !== 'Documents still being read'),
    tenderNumber: fresh.tender_number,
    workType: a.workType as WorkType,
    dashboardUrl: tenderUrl(t.id),
    documentsPending: a.preliminary,
    label: a.level === 'closing_soon' ? ('Closing soon' as const) : null,
  };
  const meta = {
    level: a.level,
    eligibility: a.elig.overall,
    closingAt: fresh.closing_at?.toISOString() ?? null,
    preliminary: a.preliminary,
    assessmentId: a.assessmentId,
  };
  const recipients = (await activeUsers(c)).filter((u) => u.alert_prefs.instant !== false);

  if (!prior) {
    if (!instant) return;
    // EC-49: after the top N in an hour, the rest go into one summary. Closing within 48 hours is always individual.
    const s = await currentRules(c);
    const lastHour = (await one<{ n: number }>(
      c,
      `select count(distinct tender_id)::int as n from messages where type = 'new_tender'
        and created_at > now() - interval '1 hour'`,
    ))!.n;
    const urgent =
      !!fresh.closing_at && fresh.closing_at.getTime() - Date.now() < s.thresholds.closingSoonHours * 3_600_000;
    if (lastHour >= s.thresholds.maxIndividualAlertsPerHour && !urgent) {
      for (const u of recipients)
        await queueMessage(c, {
          recipient: u,
          tenderId: t.id,
          type: 'summary_item',
          text: `${fresh.title} · ${a.total}/100`,
          version: 0,
          meta,
        });
      await c.query(
        `update messages set state = 'held' where tender_id = $1 and type = 'summary_item' and state = 'queued'`,
        [t.id],
      );
      return;
    }
    const msg = composeTenderAlert(view);
    for (const u of recipients)
      await queueMessage(c, {
        recipient: u,
        tenderId: t.id,
        type: 'new_tender',
        text: msg.text,
        buttons: msg.buttons,
        version: 0,
        closingAt: fresh.closing_at,
        urgent: a.level === 'closing_soon',
        meta,
      });
    await scheduleNoDecision(c, fresh, new Date());
    return;
  }
  if (!prior.body.meta.preliminary || a.preliminary) return;
  const crossed = (prior.body.meta.level === 'instant' || prior.body.meta.level === 'closing_soon') !== instant;
  const changed =
    prior.body.meta.eligibility !== a.elig.overall || crossed || prior.body.meta.closingAt !== meta.closingAt;
  if (!changed) return;
  const msg = composeTenderAlert({ ...view, label: null });
  const text = `*Update after reading the documents*\n${msg.text.split('\n').slice(1).join('\n')}${!instant ? '\n_Now below the instant alert level._' : ''}`;
  for (const u of recipients)
    await queueMessage(c, {
      recipient: u,
      tenderId: t.id,
      type: 'alert_update',
      text,
      buttons: msg.buttons,
      version: 0,
      closingAt: fresh.closing_at,
      meta,
    });
}
