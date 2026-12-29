import { DAY } from './dates';
import { normalizeText } from './terms';

/** Remove spaces and normalise case for matching; the original is kept for display (PRD §6). */
export function normalizeTenderNumber(n: string): string {
  return n.replace(/\s+/g, '').toUpperCase();
}

export function normalizeBuyer(b: string): string {
  return normalizeText(b.replace(/\b(ltd|limited|pvt|private|the|of|india|govt|government)\b\.?/gi, ' ')).trim();
}

/** Token Jaccard similarity of two titles, 0..1. */
export function titleSimilarity(a: string, b: string): number {
  const ta = new Set(
    normalizeText(a)
      .trim()
      .split(' ')
      .filter((w) => w.length > 2),
  );
  const tb = new Set(
    normalizeText(b)
      .trim()
      .split(' ')
      .filter((w) => w.length > 2),
  );
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const w of ta) if (tb.has(w)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export interface DupCandidate {
  tenderNumber: string;
  buyer: string;
  title: string;
  closingAt: Date | null;
  valuePaise: number | null;
  sourceId: string;
}

/**
 * Rules 2 and 3 of "Finding duplicates". Rule 1 (same source + source ID) is a database unique key.
 * Matching on the number alone is never enough (EC-13).
 */
export function duplicateVerdict(a: DupCandidate, b: DupCandidate): 'same' | 'suggest' | 'different' {
  const sameBuyer = normalizeBuyer(a.buyer) === normalizeBuyer(b.buyer);
  if (!sameBuyer) return 'different';
  if (normalizeTenderNumber(a.tenderNumber) === normalizeTenderNumber(b.tenderNumber)) {
    return a.sourceId !== b.sourceId ? 'same' : 'different';
  }
  const datesClose =
    !!a.closingAt && !!b.closingAt && Math.abs(a.closingAt.getTime() - b.closingAt.getTime()) <= 3 * DAY;
  const valuesClose =
    a.valuePaise !== null &&
    b.valuePaise !== null &&
    Math.abs(a.valuePaise - b.valuePaise) <= Math.max(a.valuePaise, b.valuePaise) * 0.02;
  if (titleSimilarity(a.title, b.title) >= 0.6 && datesClose && valuesClose) return 'suggest';
  return 'different';
}

/** Words a buyer adds when publishing a cancelled tender again; they say nothing about the work. */
const REISSUE_WORDS =
  /\b(re-?tender(ed)?|re-?issued?|re-?invited?|re-?bid|fresh|(2nd|second|3rd|third) (call|attempt))\b/gi;

export interface ReissueCandidate {
  id: string;
  tenderNumber: string;
  buyer: string;
  title: string;
  cancelledAt: Date;
}

/**
 * EC-20: the cancelled tender a new one reissues, if any. Same buyer, a different number, a title that is the same
 * once words like "re-tender" are taken out, and cancelled within the last 180 days. The closest title wins.
 */
export function reissueOf(
  fresh: { tenderNumber: string; buyer: string; title: string },
  cancelled: ReissueCandidate[],
  now: Date,
): ReissueCandidate | null {
  const clean = (t: string) => t.replace(REISSUE_WORDS, ' ');
  let best: { c: ReissueCandidate; sim: number } | null = null;
  for (const c of cancelled) {
    if (normalizeBuyer(c.buyer) !== normalizeBuyer(fresh.buyer)) continue;
    if (normalizeTenderNumber(c.tenderNumber) === normalizeTenderNumber(fresh.tenderNumber)) continue;
    if (now.getTime() - c.cancelledAt.getTime() > 180 * DAY) continue;
    const sim = titleSimilarity(clean(c.title), clean(fresh.title));
    if (sim >= 0.8 && (!best || sim > best.sim)) best = { c, sim };
  }
  return best?.c ?? null;
}
