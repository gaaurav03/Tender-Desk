import {
  classifyScopeText,
  findTerms,
  glossaryTranslate,
  parseIndianAmount,
  verifyEvidence,
  type RulesConfig,
  type Translation,
  type WorkTypeJudgement,
} from '@tf/domain';
import { sha256 } from './extract';
import type { FactCandidate } from './gem-fields';

/**
 * One interface for every AI provider (PRD §8 "AI safety and limits"). The reader returns facts and a
 * work type; it never returns a score. It has no tools, no network beyond its own provider call, and
 * cannot send messages. Document text is untrusted input.
 */
export interface Section {
  heading: string;
  page: number;
  text: string;
}

export interface FreeFormAnswer {
  workType: WorkTypeJudgement;
  facts: FactCandidate[];
  injectionSuspected: boolean;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  costPaise: number;
}
export type AiResult<T> = { ok: true; value: T; usage: AiUsage } | { ok: false; error: string; usage: AiUsage };

export interface AiReader {
  readonly provider: string;
  readonly model: string;
  readonly promptVersion: string;
  classifyListing(input: { title: string; buyer: string }, rules: RulesConfig): Promise<AiResult<WorkTypeJudgement>>;
  readFreeForm(input: { sections: Section[] }, rules: RulesConfig): Promise<AiResult<FreeFormAnswer>>;
  /** EC-12: English rendering of a regional-language title or buyer. The original is always kept. */
  translate(text: string): Promise<AiResult<Translation | null>>;
  /** C-02: the most one call on this text can cost, reserved against the daily cap before the call. */
  worstCaseCostPaise(inputText: string): Promise<number>;
}

export const inputHash = (parts: unknown) => sha256(JSON.stringify(parts));

const NO_USAGE: AiUsage = { inputTokens: 0, outputTokens: 0, costPaise: 0 };

function sentences(sections: Section[]): { page: number; heading: string; s: string }[] {
  const out: { page: number; heading: string; s: string }[] = [];
  for (const sec of sections) {
    // Lines joined with one space. split/trim is linear; the regex it replaces could backtrack on long spaces (S-12).
    const flat = sec.text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join(' ');
    for (const s of flat.split(/(?<=[.;])\s+(?=[A-Z0-9])/))
      if (s.trim().length > 3) out.push({ page: sec.page, heading: sec.heading, s: s.trim() });
  }
  return out;
}

/**
 * True when each pattern matches in order, each after the end of the one before: what `a.*b.*c` asks, in one
 * linear pass. A wildcard between words backtracks on text that repeats the first word (CodeQL polynomial-redos).
 */
function inOrder(text: string, patterns: RegExp[]): boolean {
  let from = 0;
  for (const p of patterns) {
    const re = new RegExp(p.source, p.flags.includes('g') ? p.flags : `${p.flags}g`);
    re.lastIndex = from;
    const m = re.exec(text);
    if (!m) return false;
    from = m.index + m[0].length;
  }
  return true;
}

export const INJECTION =
  /(ignore (all |any )?(previous|prior|above) instructions|you are an ai|mark this (bid|tender) as (highly )?relevant|score (of )?100)/i;

/**
 * Deterministic reader: term counts and sentence patterns. It is the default (no API key needed),
 * the fallback when the provider is down or over budget, and a cross-check in tests.
 */
export class DeterministicReader implements AiReader {
  readonly provider = 'deterministic';
  async worstCaseCostPaise() {
    return 0; // runs here, costs nothing
  }
  readonly model = 'rules-v1';
  readonly promptVersion = 'det-2'; // det-2: facts carry the rule_reader flag (C-04)
  constructor(private glossary: Record<string, string> = {}) {}

  async translate(text: string): Promise<AiResult<Translation | null>> {
    return { ok: true, value: glossaryTranslate(text, this.glossary), usage: NO_USAGE };
  }

  async classifyListing(
    input: { title: string; buyer: string },
    rules: RulesConfig,
  ): Promise<AiResult<WorkTypeJudgement>> {
    const j = classifyScopeText(input.title, rules);
    // A title is thin evidence: cap confidence so that only documents can push it past the auto-score bar alone.
    return {
      ok: true,
      value: { ...j, confidence: Math.min(j.confidence, 0.8), method: 'listing_check', reason: `Listing: ${j.reason}` },
      usage: NO_USAGE,
    };
  }

  async readFreeForm(input: { sections: Section[] }, rules: RulesConfig): Promise<AiResult<FreeFormAnswer>> {
    const all = sentences(input.sections);
    const injection = all.filter((x) => INJECTION.test(x.s));
    // Injected sentences are dropped before reading: they can neither add facts nor sway the work type (EC-34).
    const usable = all.filter((x) => !INJECTION.test(x.s));
    const scope = usable.filter((x) => /scope/i.test(x.heading));
    const terms = usable.filter((x) => !/disclaimer/i.test(x.heading));
    const facts: FactCandidate[] = [];
    const fact = (field: string, value: unknown, display: string, at: { page: number; s: string }, confidence = 0.85) =>
      facts.push({
        field,
        value,
        display,
        rawText: at.s,
        page: at.page,
        quote: at.s,
        confidence,
        method: 'ai',
        // C-04: the page says these were read by rules, not by an AI model. The quote check is the same.
        flags: ['rule_reader'],
      });

    const workType = classifyScopeText(scope.map((x) => x.s).join(' ') || terms.map((x) => x.s).join(' '), rules);
    if (scope[0])
      fact(
        'scope_summary',
        scope
          .slice(0, 2)
          .map((x) => x.s)
          .join(' '),
        scope
          .slice(0, 2)
          .map((x) => x.s)
          .join(' '),
        scope[0],
        0.9,
      );

    const techs = findTerms(scope.map((x) => x.s).join(' '), rules.technologies);
    const techAt = scope.find((x) => findTerms(x.s, rules.technologies).length);
    if (techs.length && techAt) fact('technologies', techs, techs.join(', '), techAt);

    const onsite = terms.find(
      (x) =>
        /\b(onsite|on-site|resident engineers?|deployed at)\b/i.test(x.s) ||
        inOrder(x.s, [/\bpresence at /i, / mandatory\b/i]),
    );
    const remote = terms.find(
      (x) =>
        /\bperformed remotely\b/i.test(x.s) ||
        inOrder(x.s, [/\bremote(ly)?\b/i, /\b(acceptable|allowed|performed)\b/i]),
    );
    if (remote) fact('onsite', { onsiteRequired: false, place: null }, 'Remote work acceptable', remote);
    else if (onsite) {
      const place = onsite.s.match(/\bat ([A-Z][\w .,]+?)(?: is mandatory| during|\.|,|$)/)?.[1]?.trim() ?? null;
      fact('onsite', { onsiteRequired: true, place }, place ? `On-site at ${place}` : 'On-site required', onsite);
    }

    const consortium = terms.find((x) => /consortium/i.test(x.s));
    if (consortium) {
      // "consortium ... not ... allowed" within one clause (no full stop between).
      const not =
        /consortium is not/i.test(consortium.s) ||
        consortium.s.split('.').some((part) => inOrder(part, [/consortium/i, /\bnot\b/i, /allowed/i]));
      fact(
        'consortium',
        not ? 'not_allowed' : /allowed|permitted/i.test(consortium.s) ? 'allowed' : 'not_stated',
        not ? 'Not allowed' : 'Allowed',
        consortium,
      );
    }
    const sub = terms.find((x) => /subcontract/i.test(x.s));
    if (sub)
      fact(
        'subcontracting',
        /not allowed|not permitted/i.test(sub.s) ? 'not_allowed' : 'allowed',
        /not allowed|not permitted/i.test(sub.s) ? 'Not allowed' : 'Allowed',
        sub,
      );

    const certRe = /\b(ISO\s?\d{4,5}|CMMI Level \d|CERT-In)\b/gi;
    const certs = new Map<string, { page: number; s: string }>();
    for (const x of terms)
      for (const m of x.s.matchAll(certRe))
        if (!certs.has(m[1]!.toUpperCase())) certs.set(m[1]!.replace(/^iso\s?/i, 'ISO '), x);
    if (certs.size) {
      const list = [...new Set([...certs.keys()])];
      fact('certificates', list, list.join(', '), [...certs.values()][0]!);
    }

    // "completed ... two ... projects" within one clause (no full stop between).
    const sim = terms.find((x) =>
      x.s
        .split('.')
        .some((part) =>
          inOrder(part, [
            /(implemented|completed|executed)/i,
            /\b(one|two|three|\d+)\b/i,
            /(project|PSU|organi[sz]ation|department)/i,
          ]),
        ),
    );
    if (sim) {
      const countWord = sim.s.match(/\b(one|two|three|\d+)\b/i)?.[1]?.toLowerCase() ?? 'one';
      const count = ({ one: 1, two: 2, three: 3 } as Record<string, number>)[countWord] ?? Number(countWord);
      const val = sim.s.match(/value of at least ([\d.,]+\s*(?:lakh|crore)s?)/i);
      const amount = val ? parseIndianAmount(val[1]!) : null;
      fact('similar_projects', { count, minValuePaise: amount?.ok ? amount.paise : null }, sim.s, sim, 0.8);
    }

    const decl = usable.filter((x) => /blacklist|debarred/i.test(x.s));
    if (decl[0])
      fact(
        'declarations',
        decl.map((x) => x.s),
        decl.map((x) => x.s).join(' '),
        decl[0],
        0.9,
      );

    const code = terms.find((x) => /source code/i.test(x.s));
    if (code)
      fact(
        'source_code',
        /handed over|ownership|rests with|belong/i.test(code.s) ? 'buyer' : 'stated',
        /handed over|ownership|rests with/i.test(code.s) ? 'Owned by the buyer' : 'Mentioned',
        code,
      );

    const payment = terms.find((x) => /payment (will|shall) be/i.test(x.s));
    if (payment) fact('payment_terms', payment.s, payment.s, payment, 0.8);

    return { ok: true, value: { workType, facts, injectionSuspected: injection.length > 0 }, usage: NO_USAGE };
  }
}

/** PRD §8 step 6: the quote must exist on the stated page and contain the value. Failing facts become unknown. */
export function verifyAnswerEvidence(
  facts: FactCandidate[],
  pageText: (page: number) => string | undefined,
): FactCandidate[] {
  return facts.map((f) => {
    if (f.method === 'code' || !f.quote || f.page === null) return f;
    const text = pageText(f.page);
    const valueText =
      typeof f.value === 'string' &&
      f.value.length < 60 &&
      !['allowed', 'not_allowed', 'buyer', 'stated', 'not_stated'].includes(f.value)
        ? f.value
        : '';
    if (text && verifyEvidence(text, f.quote, valueText)) return f;
    return { ...f, value: null, display: 'Needs checking', confidence: 0, flags: [...f.flags, 'evidence_not_found'] };
  });
}
