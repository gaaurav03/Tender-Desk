import { db, one, q, tx, type Queryable } from '@tf/db';
import {
  checkEligibility,
  checkExtractedValues,
  classifyTitle,
  decideAlertLevel,
  decideWorkType,
  duplicateVerdict,
  isScorable,
  matchSkills,
  scoreTender,
  type EligibilityResult,
  type LocationMatch,
  type TenderRequirements,
  type WorkType,
  type WorkTypeJudgement,
} from '@tf/domain';
import { getTender, type TenderRow } from './changes';
import { currentProfile, currentRules, tenderUrl } from './infra';
import { queueMessage, type UserRow } from './notify';
import { FactMap, currentFacts, saveRejection, openReview } from './pipeline-shared';
import { dispatchAlert } from './pipeline-alert';

// ---------- step: assess ----------

function requirementsFrom(f: FactMap): TenderRequirements {
  const v = <T>(k: string) => f.get(k)?.value as T | undefined;
  const emdAmount = f.has('emd') ? (v<number | null>('emd') ?? null) : undefined;
  const onsite = v<{ onsiteRequired: boolean; place: string | null }>('onsite');
  return {
    turnover: f.has('turnover_requirement')
      ? (v<{ minAvgPaise: number; years: number } | null>('turnover_requirement') ?? null)
      : undefined,
    experienceYears: f.has('experience_years') ? (v<number | null>('experience_years') ?? null) : undefined,
    mseRelaxation: v('mse_relaxation') ?? null,
    startupRelaxation: v('startup_relaxation') ?? null,
    certificates: v<string[]>('certificates') ?? null,
    similarProjects: v('similar_projects') ?? null,
    consortium: v<'allowed' | 'not_allowed'>('consortium') ?? 'not_stated',
    subcontracting: v<'allowed' | 'not_allowed'>('subcontracting') ?? 'not_stated',
    location: onsite ?? null,
    emd:
      emdAmount === undefined
        ? null
        : { amountPaise: emdAmount, mseExempt: v<'yes' | 'no' | 'unknown'>('mse_emd_exempt') ?? 'unknown' },
    declarations: v<string[]>('declarations') ?? null,
  };
}

/**
 * tender.assess: work type, eligibility and score, each saved as a new assessment row with the rules
 * and profile versions it used (EC-43). Then decides the alert. `preliminary` uses listing facts only.
 */
export async function assessTender(tenderId: string, opts: { preliminary?: boolean } = {}) {
  return tx(async (c) => {
    const t = await getTender(c, tenderId, true);
    if (!t || t.pipeline_stage === 'rejected' || t.is_reverse_auction) return null;
    const pendingDocs = (await one<{ n: number }>(
      c,
      `select count(*)::int as n from documents where tender_id = $1
        and read_status in ('pending','downloading','reading')`,
      [tenderId],
    ))!.n;
    if (pendingDocs && !opts.preliminary) return null; // the last document to finish triggers the assessment
    const rules = await currentRules(c);
    const profile = await currentProfile(c);
    const facts = await currentFacts(c, tenderId);
    const now = new Date();
    const title =
      (facts.get('title_rule')?.value as ReturnType<typeof classifyTitle>) ??
      classifyTitle(t.title_en ? `${t.title} ${t.title_en}` : t.title, rules);
    const person = facts.get('work_type')?.method === 'person' ? (facts.get('work_type')!.value as WorkType) : null;
    const decision = person
      ? {
          status: isScorable(person) ? ('score' as const) : ('reject' as const),
          judgement: { workType: person, confidence: 1, reason: 'Set by a reviewer', method: 'person' as const },
          why: 'Reviewer decision',
        }
      : decideWorkType(
          {
            title,
            listing: (facts.get('listing_work_type')?.value as WorkTypeJudgement) ?? null,
            document: (facts.get('document_work_type')?.value as WorkTypeJudgement) ?? null,
          },
          rules,
        );

    if (decision.status === 'reject') {
      await saveRejection(c, t, decision, rules);
      return { level: 'dashboard' as const };
    }

    const req = requirementsFrom(facts);
    const elig: EligibilityResult = checkEligibility(req, profile.data, t.closing_at, now);
    const scopeText = [
      t.title,
      facts.get('scope_summary')?.value,
      (facts.get('technologies')?.value as string[] | undefined)?.join(' '),
    ]
      .filter(Boolean)
      .join(' ');
    const skills = matchSkills(scopeText, profile.data, rules.technologies);
    const onsite = req.location;
    const location: LocationMatch = !onsite
      ? 'not_stated'
      : !onsite.onsiteRequired
        ? 'remote_or_preferred'
        : [...profile.data.preferredStates, ...profile.data.onsiteStates].some(
              (s) => (t.state ?? '').toLowerCase() === s.toLowerCase(),
            )
          ? 'remote_or_preferred'
          : 'onsite_elsewhere';
    const scorable = decision.status === 'score' && isScorable(decision.judgement.workType);
    const score = scorable
      ? scoreTender(
          {
            workType: decision.judgement.workType as never,
            skills: skills.match,
            skillTerms: skills.terms,
            valuePaise: t.value_paise,
            preferredValue: profile.data.preferredValue,
            eligibility: elig.overall,
            closingAt: t.closing_at,
            now,
            location,
          },
          rules,
        )
      : null;
    const alert = decideAlertLevel(
      {
        isSoftware: scorable,
        total: score?.total ?? null,
        pointsBeforeTimeLeft: score?.pointsBeforeTimeLeft ?? null,
        eligibility: elig.overall,
        closingAt: t.closing_at,
        now,
        isLimitedTender: t.is_limited,
        portalStatus: t.portal_status,
      },
      rules,
    );
    const valueFlags = checkExtractedValues(
      {
        publishedAt: t.published_at,
        closingAt: t.closing_at,
        openingAt: t.opening_at,
        valuePaise: t.value_paise,
        depositPaise: t.deposit_paise,
        guaranteePercent: (facts.get('epbg_percent')?.value as number) ?? null,
        contractMonths: (facts.get('contract_period')?.value as number) ?? null,
      },
      rules,
    );
    const unknowns: string[] = [];
    if (t.value_paise === null) unknowns.push('Value not stated');
    if (!t.closing_time_stated) unknowns.push('Closing time not stated');
    if ((t as unknown as { closing_conflict: boolean }).closing_conflict)
      unknowns.push('Closing date conflict; using the earlier date');
    if (location === 'not_stated') unknowns.push('On-site requirement not confirmed');
    if (t.deposit_paise === null) unknowns.push('Deposit not stated');
    for (const m of elig.missingProfile) unknowns.push(`Company profile missing: ${m}`);
    for (const ch of elig.checks.filter((x) => x.result === 'unknown')) unknowns.push(`${ch.label}: ${ch.requirement}`);
    if (opts.preliminary) unknowns.unshift('Documents still being read');
    for (const fl of valueFlags) unknowns.push(fl.message);
    if (decision.judgement.workType === 'mixed' && decision.judgement.nonSoftwareParts?.length)
      unknowns.push(`Non-software part: ${decision.judgement.nonSoftwareParts.slice(0, 4).join(', ')}`);

    const level = decision.status === 'review' ? 'dashboard' : alert.level;
    const a = (await one<{ id: string }>(
      c,
      `insert into assessments (tender_id, tender_version, profile_version, rules_version, work_type,
        work_type_confidence, work_type_status, classification, eligibility, score_parts, total,
        points_before_time_left, alert_level, reasons, unknowns)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`,
      [
        t.id,
        t.version,
        profile.version,
        rules.version,
        decision.judgement.workType,
        decision.judgement.confidence,
        decision.status,
        JSON.stringify({
          ...decision,
          preliminary: !!opts.preliminary,
          scoreInput: scorable
            ? {
                workType: decision.judgement.workType,
                skills: skills.match,
                skillTerms: skills.terms,
                valuePaise: t.value_paise,
                eligibility: elig.overall,
                closingAt: t.closing_at,
                location,
                isLimited: t.is_limited,
              }
            : null,
        }),
        JSON.stringify(elig),
        JSON.stringify(score?.parts ?? null),
        score?.total ?? null,
        score?.pointsBeforeTimeLeft ?? null,
        level,
        JSON.stringify(decision.status === 'review' ? [decision.why] : [alert.reason, decision.why]),
        JSON.stringify(unknowns),
      ],
    ))!;
    await c.query(
      `update tenders set latest_assessment_id = $2, score = $3, alert_level = $4, eligibility = $5, work_type = $6,
        work_type_confidence = $7,
         pipeline_stage = case when $8 then pipeline_stage else $9 end where id = $1`,
      [
        t.id,
        a.id,
        score?.total ?? null,
        level,
        elig.overall,
        decision.judgement.workType,
        decision.judgement.confidence,
        !!opts.preliminary,
        decision.status === 'review' ? 'review' : 'assessed',
      ],
    );
    await tellAssigneeIfNowIneligible(c, t, a.id, elig);
    if (decision.status === 'review') {
      await openReview(c, t.id, 'unsure_work_type', {
        why: decision.why,
        guess: decision.judgement.workType,
        confidence: decision.judgement.confidence,
      });
    } else {
      await c.query(
        `update review_items set state = 'resolved', resolution = 'classified', resolved_at = now() where tender_id = $1
          and kind = 'unsure_work_type' and state = 'open'`,
        [t.id],
      );
      await suggestDuplicates(c, t);
    }
    if (!opts.preliminary) await buildChecklist(c, t.id, facts, profile.data);
    await dispatchAlert(c, t, {
      assessmentId: a.id,
      level,
      total: score?.total ?? null,
      elig,
      unknowns,
      preliminary: !!opts.preliminary,
      workType: decision.judgement.workType,
    });
    return { level, total: score?.total ?? null };
  });
}

/** Rule 3: similar title, same buyer, closing within 3 days and value within 2% is suggested to a reviewer, never
 * joined. */
async function suggestDuplicates(c: Queryable, t: TenderRow) {
  if (t.value_paise === null) return;
  const cands = await q<{
    id: string;
    tender_number: string;
    buyer: string;
    title: string;
    closing_at: Date | null;
    value_paise: number | null;
    source_id: string;
  }>(
    c,
    `select t.id, t.tender_number, t.buyer, t.title, t.closing_at, t.value_paise, (select source_id
      from tender_sightings where tender_id = t.id limit 1) as source_id
       from tenders t where t.id <> $1 and t.buyer_norm = $2 and similarity(t.title, $3) > 0.3 limit 10`,
    [
      t.id,
      (await one<{ buyer_norm: string }>(c, 'select buyer_norm from tenders where id = $1', [t.id]))!.buyer_norm,
      t.title,
    ],
  );
  for (const d of cands) {
    const verdict = duplicateVerdict(
      {
        tenderNumber: t.tender_number,
        buyer: t.buyer,
        title: t.title,
        closingAt: t.closing_at,
        valuePaise: t.value_paise,
        sourceId: 'x',
      },
      {
        tenderNumber: d.tender_number,
        buyer: d.buyer,
        title: d.title,
        closingAt: d.closing_at,
        valuePaise: d.value_paise,
        sourceId: d.source_id,
      },
    );
    if (verdict === 'suggest')
      await openReview(c, t.id, 'possible_duplicate', {
        otherId: d.id,
        otherNumber: d.tender_number,
        otherTitle: d.title,
      });
  }
}

/** Checklist from the tender's required documents, plus the company's standing documents with expiry. Never deletes
 * people's work. */
export async function buildChecklist(
  c: Queryable,
  tenderId: string,
  facts: FactMap,
  profile: { standingDocuments: { title: string; expiresOn: string | null }[] },
) {
  const required = facts.get('documents_required');
  const factRow = await one<{ id: string; page: number | null; document_id: string | null }>(
    c,
    `select id, page, document_id from facts where tender_id = $1 and field = 'documents_required'
      and superseded_by is null`,
    [tenderId],
  );
  const items = [
    ...((required?.value as string[] | undefined) ?? []).map((title) => ({ title, origin: 'tender', required: true })),
    ...profile.standingDocuments.map((d) => ({
      title: d.title,
      origin: 'standing',
      required: true,
      expires: d.expiresOn,
    })),
  ];
  const deposit = facts.get('emd')?.value as number | null | undefined;
  if (deposit && deposit > 0)
    items.push({
      title: `EMD of ${facts.get('emd')!.display} (or MSE exemption proof)`,
      origin: 'tender',
      required: true,
    });
  const existing = await q<{ id: string; title: string; origin: string; state: string }>(
    c,
    'select id, title, origin, state from checklist_items where tender_id = $1',
    [tenderId],
  );
  let sort = existing.length;
  for (const it of items) {
    if (existing.some((e) => e.title.toLowerCase() === it.title.toLowerCase())) continue;
    await c.query(
      `insert into checklist_items (tender_id, title, origin, source_fact_id, source_page, source_document_id, required,
        expires_on, sort) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        tenderId,
        it.title,
        it.origin,
        it.origin === 'tender' ? (factRow?.id ?? null) : null,
        it.origin === 'tender' ? (factRow?.page ?? null) : null,
        it.origin === 'tender' ? (factRow?.document_id ?? null) : null,
        it.required,
        (it as { expires?: string | null }).expires ?? null,
        sort++,
      ],
    );
  }
  // A re-read may mark old items "No longer listed", but never deletes them.
  const wanted = new Set(items.map((i) => i.title.toLowerCase()));
  for (const e of existing.filter(
    (x) => x.origin === 'tender' && x.state === 'todo' && !wanted.has(x.title.toLowerCase()),
  )) {
    await c.query(`update checklist_items set state = 'no_longer_listed', updated_at = now() where id = $1`, [e.id]);
  }
}

/** alert.deadline: documents still being read after 5 minutes → alert from the listing with "Documents still being
 * read". */
export async function alertDeadline(tenderId: string) {
  const t = await getTender(db(), tenderId);
  if (!t || t.pipeline_stage !== 'documents') return;
  await assessTender(tenderId, { preliminary: true });
}

/**
 * EC-18: a change notice read since the last assessment turned eligibility to Fail. The assignee is told once for
 * this assessment. A rules or profile edit that flips eligibility messages nobody: a person made that change and saw
 * its preview.
 */
async function tellAssigneeIfNowIneligible(c: Queryable, t: TenderRow, assessmentId: string, elig: EligibilityResult) {
  if (elig.overall !== 'fail' || !t.eligibility || t.eligibility === 'fail' || !t.assignee_id) return;
  const notice = await one<{ n: number }>(
    c,
    `select count(*)::int as n from documents d where d.tender_id = $1 and d.kind = 'corrigendum'
      and d.read_at > coalesce((select created_at from assessments where id = $2), '-infinity'::timestamptz)`,
    [t.id, t.latest_assessment_id],
  );
  if (!notice?.n) return;
  const assignee = await one<UserRow>(c, 'select * from users where id = $1 and active', [t.assignee_id]);
  if (!assignee) return;
  const failed = elig.checks.filter((x) => x.result === 'fail').map((x) => `${x.label}: ${x.requirement}`);
  await queueMessage(c, {
    recipient: assignee,
    tenderId: t.id,
    type: 'eligibility_failed',
    version: t.version,
    slot: assessmentId,
    channels: ['whatsapp', 'email'],
    text: `*Now appears not eligible after a change notice*\n${t.title} (${t.tender_number})\n${failed.join('\n')}\n${tenderUrl(t.id)}`,
  });
}
