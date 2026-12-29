import { db, tx, type Queryable } from '@tf/db';
import { classifyTitle, hasIndicScript, WORK_TYPE_LABEL, type RulesConfig, type Translation } from '@tf/domain';
import { getTender, type TenderRow } from './changes';
import { currentRules, enqueue, JOBS, svc } from './infra';
import { getSettings } from './settings';
import { callAiWithBudget } from './ai-budget';
import { upsertSimpleFact } from './listing';
import { saveRejection } from './pipeline-shared';

// ---------- step: classify ----------

/** tender.classify: title rules, then the quick listing check. Every listing not clearly rejected gets its documents
 * read. */
export async function classifyTender(tenderId: string) {
  const rules = await currentRules();
  await ensureTitleTranslation(tenderId);
  await tx(async (c) => {
    // Lock the tender row first, then check the stage: two overlapping runs (a retry, the seed and the
    // worker) queue up here and the second finds the step already done. Safe to run twice, even at once.
    const t = await getTender(c, tenderId, true);
    if (!t || t.pipeline_stage !== 'listed') return;
    if ((await applyTitleChecks(c, t, rules)) === 'rejected') return;
    await c.query(`update tenders set pipeline_stage = 'documents' where id = $1`, [tenderId]);
    await enqueue(c, JOBS.download, { tenderId }, { singletonKey: `download:${tenderId}` });
    // Wait up to 5 minutes for document reading, then alert with listing details if it is still running.
    const s = await getSettings(c);
    await enqueue(
      c,
      JOBS.alertDeadline,
      { tenderId },
      { startAfter: new Date(Date.now() + s.alerts.alertWaitMinutes * 60_000), singletonKey: `deadline:${tenderId}` },
    );
  });
}

/**
 * EC-12: a regional-language title gets an English rendering beside the original, and matching uses both.
 * The AI is called with no transaction open and no row locked (C-01); only the save is a transaction.
 */
export async function ensureTitleTranslation(tenderId: string) {
  const t = await getTender(db(), tenderId);
  if (!t || t.pipeline_stage !== 'listed' || t.title_en || !hasIndicScript(t.title)) return;
  const tr = await translateTitle(t.title, tenderId);
  if (tr) await tx((c) => saveTitleTranslation(c, tenderId, tr));
}

export interface TitleTranslation {
  translation: Translation;
  /** True when the glossary, not an AI model, made it. */
  byRules: boolean;
  /** The cost log row, when the provider was called (not for a cached answer). */
  callId: string | null;
}

/** The AI step of a translation. Never call it inside a transaction. */
export async function translateTitle(title: string, tenderId: string | null): Promise<TitleTranslation | null> {
  if (!hasIndicScript(title)) return null;
  const r = await callAiWithBudget('translate', { tenderId, documentId: null }, title, (reader) =>
    reader.translate(title),
  );
  return r.value ? { translation: r.value, callId: r.callId, byRules: r.byRules } : null;
}

/**
 * Saves a translation made before the transaction. A tender added by hand did not exist when its title was
 * translated, so its cost log row is linked to it here.
 */
export async function saveTitleTranslation(
  c: Queryable,
  tenderId: string,
  { translation: tr, callId, byRules }: TitleTranslation,
) {
  if (callId)
    await c.query('update ai_calls set tender_id = $1 where id = $2 and tender_id is null', [tenderId, callId]);
  await c.query('update tenders set title_en = $2 where id = $1', [tenderId, tr.text]);
  await upsertSimpleFact(c, tenderId, {
    field: 'title_translation',
    value: tr,
    method: byRules ? 'code' : 'ai',
    rank: 2,
    confidence: tr.complete ? 0.9 : 0.6,
    display: tr.complete ? tr.text : `${tr.text} (partial: ${tr.untranslated.length} word(s) not in the glossary)`,
  });
}

/**
 * Stage 1, steps 1 and 2: title rules, then the quick listing check. Shared by portal listings and
 * tenders added by hand, so both go through the same matching.
 */
export async function applyTitleChecks(
  c: Queryable,
  t: TenderRow,
  rules: RulesConfig,
): Promise<'rejected' | 'continue'> {
  // EC-12: the English rendering was made before this transaction began (`ensureTitleTranslation`).
  const titleEn = t.title_en;
  const matchText = titleEn ? `${t.title} ${titleEn}` : t.title;
  const title = classifyTitle(matchText, rules);
  await upsertSimpleFact(c, t.id, { field: 'title_rule', value: title, display: title.rule, method: 'code', rank: 2 });
  if (title.outcome === 'reject') {
    await saveRejection(
      c,
      t,
      {
        status: 'reject',
        judgement: {
          workType: title.workType!,
          confidence: 0.95,
          reason: `Title rule ${title.rule}`,
          method: 'title_rule',
        },
        why: 'Clear non-software terms in the title and no software-work terms',
      },
      rules,
    );
    return 'rejected';
  }
  if (!title.generic) {
    const listing = await svc().fallbackAi.classifyListing({ title: matchText, buyer: t.buyer }, rules);
    if (listing.ok)
      await upsertSimpleFact(c, t.id, {
        field: 'listing_work_type',
        value: listing.value,
        display: WORK_TYPE_LABEL[listing.value.workType],
        method: 'listing',
        rank: 2,
        confidence: listing.value.confidence,
      });
  }
  return 'continue';
}
