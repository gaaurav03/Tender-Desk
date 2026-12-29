import { db, one, tx } from '@tf/db';
import { inputHash, type AiReader, type AiResult } from '@tf/documents';
import { aiSpentTodayPaise, svc } from './infra';
import { getSettings } from './settings';

export type AiCallKind = 'free_form' | 'translate';

/** C-04: which reader handles documents. Claude whenever ANTHROPIC_API_KEY is set, the rule-based reader otherwise. */
export function activeReader(): { kind: 'claude' | 'rules'; model: string | null } {
  const ai = svc().ai;
  return ai.provider === 'deterministic' ? { kind: 'rules', model: null } : { kind: 'claude', model: ai.model };
}

export interface AiOutcome<T> {
  value: T | null;
  /** The cost log row of a call made now; null for an answer from the cache. */
  callId: string | null;
  /** C-04: true when the rule-based reader gave the answer, so what it found is labelled as read by rules. */
  byRules: boolean;
}

/** Serialises reservations against the daily cap; held only for the few statements of one reservation. */
const CAP_LOCK = 'ai.daily-cap';

/**
 * Every AI call goes through here: the daily cap, the answer cache, the provider-down fallback and the cost log
 * (PRD §8, §12). At the cap, or when the provider fails, reading continues on the rule-based reader.
 *
 * C-02: the cap is checked by reserving the call's worst-case cost first, in one short transaction under a lock,
 * so calls running at the same time cannot all see the same spend and all go ahead. The reservation counts
 * against the cap until the real cost replaces it. C-01: nothing is held while the provider answers.
 */
export async function callAiWithBudget<T>(
  kind: AiCallKind,
  ids: { tenderId: string | null; documentId: string | null },
  input: unknown,
  call: (reader: AiReader) => Promise<AiResult<T>>,
): Promise<AiOutcome<T>> {
  const s = await getSettings();
  const ai = svc().ai;
  const fallback = svc().fallbackAi;
  const paid = ai.provider !== 'deterministic' && !s.ai.paused ? ai : null;

  if (paid) {
    const hash = hashFor(kind, input, paid);
    const hit = await cached<T>(hash, paid);
    if (hit) return { ...hit, byRules: false };
    const reservation = await reserve(kind, ids, paid, hash, await paid.worstCaseCostPaise(JSON.stringify(input)));
    if (reservation) {
      let r: AiResult<T>;
      try {
        r = await call(paid);
      } catch (e) {
        r = {
          ok: false,
          error: e instanceof Error ? e.message : String(e),
          usage: { inputTokens: 0, outputTokens: 0, costPaise: 0 },
        };
      }
      await settle(reservation, r);
      if (r.ok) return { value: r.value, callId: reservation, byRules: false };
      const fb = await call(fallback); // provider down or answer refused: keep going on rules
      return { value: fb.ok ? fb.value : null, callId: reservation, byRules: true };
    }
    // Over the cap: the rule-based reader, as if no provider were configured.
  }

  const hash = hashFor(kind, input, fallback);
  const hit = await cached<T>(hash, fallback);
  if (hit) return { ...hit, byRules: true };
  const r = await call(fallback);
  const logged = await one<{ id: string }>(
    db(),
    `insert into ai_calls (tender_id, document_id, provider, model, prompt_version, input_hash, input_tokens,
       output_tokens, cost_paise, ok, error, result, kind, state)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'done') returning id`,
    [
      ids.tenderId,
      ids.documentId,
      fallback.provider,
      fallback.model,
      fallback.promptVersion,
      hash,
      r.usage.inputTokens,
      r.usage.outputTokens,
      r.usage.costPaise,
      r.ok,
      r.ok ? null : r.error,
      r.ok ? JSON.stringify(r.value) : null,
      kind,
    ],
  );
  return { value: r.ok ? r.value : null, callId: logged?.id ?? null, byRules: true };
}

const hashFor = (kind: AiCallKind, input: unknown, reader: AiReader) =>
  inputHash({ kind, input, provider: reader.provider, model: reader.model, promptVersion: reader.promptVersion });

async function cached<T>(hash: string, reader: AiReader): Promise<{ value: T; callId: null } | null> {
  const row = await one<{ result: T }>(
    db(),
    `select result from ai_calls where input_hash = $1 and prompt_version = $2 and ok and result is not null limit 1`,
    [hash, reader.promptVersion],
  );
  return row ? { value: row.result, callId: null } : null;
}

/** Reserves the worst-case cost, or returns null when it would take today's spend past the cap. */
async function reserve(
  kind: AiCallKind,
  ids: { tenderId: string | null; documentId: string | null },
  reader: AiReader,
  hash: string,
  estimatePaise: number,
): Promise<string | null> {
  return tx(async (c) => {
    await c.query('select pg_advisory_xact_lock(hashtext($1))', [CAP_LOCK]);
    const s = await getSettings(c);
    const spent = await aiSpentTodayPaise(c);
    if (s.ai.paused || spent + estimatePaise > s.ai.dailyCapPaise) return null;
    const row = await one<{ id: string }>(
      c,
      `insert into ai_calls (tender_id, document_id, provider, model, prompt_version, input_hash, ok, kind, state,
         reserved_paise)
       values ($1,$2,$3,$4,$5,$6,false,$7,'reserved',$8) returning id`,
      [ids.tenderId, ids.documentId, reader.provider, reader.model, reader.promptVersion, hash, kind, estimatePaise],
    );
    return row!.id;
  });
}

/** Replaces the reservation with what the call really cost, and keeps the answer for the cache when it is good. */
async function settle<T>(id: string, r: AiResult<T>) {
  await db().query(
    `update ai_calls set state = 'done', ok = $2, error = $3, result = $4, input_tokens = $5, output_tokens = $6,
       cost_paise = $7
     where id = $1`,
    [
      id,
      r.ok,
      r.ok ? null : r.error.slice(0, 500),
      r.ok ? JSON.stringify(r.value) : null,
      r.usage.inputTokens,
      r.usage.outputTokens,
      r.usage.costPaise,
    ],
  );
}
