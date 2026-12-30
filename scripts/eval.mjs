#!/usr/bin/env node
// Accuracy on the labelled sample set (T-03): how well matching keeps software work and drops the rest, and how
// often each field read from a document is right. Every row's result goes to var/eval/results.json.
//
//   npm run build && npm run eval            # writes eval/report.md and eval/summary.json
//   npm run eval -- --check                  # CI: fails when any number is worse than eval/summary.json
//
// Labels: eval/titles.json (94 titles, a person's work type for each) and eval/documents.json (what each sample bid
// document states). Uses the rule-based reader, as the demo does: no AI key, no cost, the same answer every run.
// The documents come from the sample portal, started here on its own port with a fresh state.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STARTER_GLOSSARY_HI, STARTER_RULES } from '../packages/config/dist/index.js';
import { classifyTitle, decideWorkType, hasIndicScript, isScorable } from '../packages/domain/dist/index.js';
import {
  DeterministicReader,
  extractDocument,
  freeFormSections,
  readGemFields,
} from '../packages/documents/dist/index.js';

const PORT = 4199;
const BASE = `http://localhost:${PORT}`;
const STATE = join('var', 'eval', 'fake-gem-state.json');
const rules = STARTER_RULES;
const reader = new DeterministicReader(STARTER_GLOSSARY_HI);
const titles = JSON.parse(readFileSync('eval/titles.json', 'utf8')).titles;
const documents = JSON.parse(readFileSync('eval/documents.json', 'utf8')).documents;
// What to download comes from the sample portal's own bid list; eval/documents.json only says what each one states.
const { BIDS } = createRequire(import.meta.url)('../apps/fake-gem/dist/bids.js');
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '–');

// ---------- matching ----------

/** The pipeline's steps for one title (pipeline-classify.ts, pipeline-assess.ts), with the rule-based reader. */
async function decide(raw, document = null) {
  // EC-12: a Hindi title is matched together with its English rendering.
  const tr = hasIndicScript(raw) ? await reader.translate(raw) : null;
  const title = tr?.ok && tr.value ? `${raw} ${tr.value.text}` : raw;
  const t = classifyTitle(title, rules);
  const listing = t.generic ? null : await reader.classifyListing({ title, buyer: '' }, rules);
  return {
    title: t,
    decision: decideWorkType({ title: t, listing: listing?.ok ? listing.value : null, document }, rules),
  };
}

/** Software is a positive. Score = kept and scored; review = a person decides; reject = dropped. */
function confusion(rows) {
  const c = { tp: 0, fp: 0, fnReject: 0, posReview: 0, tn: 0, negReview: 0, unlabelled: 0 };
  for (const r of rows) {
    const cell = { score: 'tp', review: 'posReview', reject: 'fnReject' };
    const other = { score: 'fp', review: 'negReview', reject: 'tn' };
    if (r.label === null) c.unlabelled++;
    else c[(isScorable(r.label) ? cell : other)[r.status]]++;
  }
  const pos = c.tp + c.posReview + c.fnReject;
  return { ...c, positives: pos, precision: c.tp / (c.tp + c.fp || 1), recall: c.tp / (pos || 1) };
}

async function matching() {
  const rows = [];
  for (const t of titles) {
    const { title, decision } = await decide(t.title);
    rows.push({
      title: t.title,
      source: t.source,
      label: t.workType,
      titleRule: title.outcome,
      status: decision.status,
      workType: decision.judgement.workType,
    });
  }
  const software = rows.filter((r) => isScorable(r.label));
  const other = rows.filter((r) => r.label !== null && !isScorable(r.label));
  return {
    rows,
    stage1: {
      softwareKept: software.filter((r) => r.titleRule !== 'reject').length,
      software: software.length,
      otherDropped: other.filter((r) => r.titleRule === 'reject').length,
      other: other.length,
    },
    listing: confusion(rows),
  };
}

// ---------- documents ----------

function startPortal() {
  rmSync(STATE, { force: true });
  mkdirSync(join('var', 'eval'), { recursive: true });
  const child = spawn(process.execPath, ['apps/fake-gem/dist/main.js'], {
    env: { ...process.env, FAKE_GEM_PORT: String(PORT), FAKE_GEM_STATE: STATE, FAKE_PORTAL_STATE: 'file' },
    stdio: 'ignore',
  });
  return child;
}

async function get(path) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE + path);
      if (!r.ok) throw new Error(`The sample portal answered ${r.status} for ${path}`);
      return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) };
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('The sample portal answered')) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`The sample portal did not answer at ${BASE}`);
}

const FIELDS = [
  'tender_number',
  'closing_at',
  'estimated_value',
  'emd',
  'turnover_requirement',
  'experience_years',
  'mse_relaxation',
  'startup_relaxation',
  'mse_emd_exempt',
  'contract_period',
  'epbg_percent',
];

/** The document's work type, as pipeline-documents.ts sets it: lower confidence when any page was read by OCR. */
async function judge(pages) {
  const answer = await reader.readFreeForm({ sections: freeFormSections(pages) }, rules);
  if (!answer.ok) return null;
  const j = answer.value.workType;
  return pages.some((p) => p.method === 'ocr') ? { ...j, confidence: Math.max(0, j.confidence - 0.15) } : j;
}

/** The value read for a field, in the shape of the label. Not found is null. */
function readValue(facts, field) {
  const f = facts.find((x) => x.field === field);
  if (!f || f.value === null || f.value === undefined) return null;
  if (field === 'closing_at') return f.value.at;
  if (field === 'turnover_requirement') return f.value.minAvgPaise;
  return f.value;
}

async function documentAccuracy() {
  const portal = startPortal();
  try {
    await get('/');
    // Queued bids appear when published; publish them all so every document can be read.
    while ((await fetch(`${BASE}/__control/publish`, { method: 'POST' })).status === 200);
    const state = JSON.parse(readFileSync(STATE, 'utf8'));
    const results = [];
    for (const d of documents) {
      const started = Date.now();
      const bid = BIDS.find((b) => b.bidNumber === d.tenderNumber);
      if (!bid) throw new Error(`${d.tenderNumber} is not a sample bid`);
      const doc = await get(`/showbidDocument/${bid.id}`);
      const ex = await extractDocument(doc.bytes, { ocr: true });
      const pages = ex.ok ? ex.pages : [];
      const facts = readGemFields(pages);
      // Each file is read on its own; a linked attachment is read after the bid document and its work type replaces
      // the bid document's (pipeline-documents.ts).
      let judgement = ex.ok ? await judge(pages) : null;
      if (bid.attachment) {
        const att = await get(`/resources/upload/${bid.id}/${bid.attachment.file}`);
        const ax = await extractDocument(att.bytes, { ocr: true });
        if (ax.ok) judgement = (await judge(ax.pages)) ?? judgement;
      }
      const base = bid.queued ? state.published[bid.id] : state.dayStart;
      const expect = {
        ...d.expect,
        // The document states the closing time to the minute.
        closing_at: new Date(
          Math.floor((new Date(base).getTime() + d.expect.closing_at.hoursAfterDayStart * 3_600_000) / 60_000) * 60_000,
        ).toISOString(),
      };
      const fields = Object.fromEntries(
        FIELDS.map((f) => {
          const got = readValue(facts, f);
          return [f, { expected: expect[f], got, ok: JSON.stringify(got) === JSON.stringify(expect[f]) }];
        }),
      );
      const title = titles.find((t) => t.source.endsWith(d.tenderNumber));
      const { decision } = await decide(title.title, judgement);
      results.push({
        tenderNumber: d.tenderNumber,
        title: title.title,
        label: title.workType,
        scanned: d.scanned,
        readable: ex.ok,
        ms: Date.now() - started,
        fields,
        status: decision.status,
        workType: decision.judgement.workType,
      });
    }
    return results;
  } finally {
    portal.kill();
  }
}

// ---------- report ----------

const matchRows = await matching();
const docs = await documentAccuracy();
const docMatch = confusion(docs.map((d) => ({ label: d.label, status: d.status })));
const fieldStats = FIELDS.map((f) => {
  const ok = docs.filter((d) => d.fields[f].ok).length;
  return { field: f, ok, total: docs.length, misses: docs.filter((d) => !d.fields[f].ok) };
});
const allFields = fieldStats.reduce((a, s) => a + s.ok, 0);
const allTotal = fieldStats.reduce((a, s) => a + s.total, 0);
const s1 = matchRows.stage1;
const L = matchRows.listing;

const wrong = (rows) =>
  rows
    .filter((r) => r.label !== null && isScorable(r.label) !== (r.status === 'score') && r.status !== 'review')
    .map((r) => `| ${r.title} | ${r.label} | ${r.status} (${r.workType}) | ${r.source} |`);
const deferred = (rows) =>
  rows.filter((r) => r.status === 'review').map((r) => `| ${r.title} | ${r.label ?? 'cannot tell'} | ${r.source} |`);

const wrongAll = [
  ...wrong(matchRows.rows),
  ...wrong(docs.map((d) => ({ ...d, source: `sample GeM bid ${d.tenderNumber}, documents read` }))),
];
const docReview = docs.filter((d) => d.status === 'review');

/** The numbers CI holds the line on. Higher is better for each. */
const summary = {
  titleSoftwareKept: s1.softwareKept / s1.software,
  titleOtherDropped: s1.otherDropped / s1.other,
  listingPrecision: L.precision,
  listingNotWronglyRejected: 1 - L.fnReject / L.positives,
  documentsPrecision: docMatch.precision,
  documentsRecall: docMatch.recall,
  documentsNotWronglyRejected: 1 - docMatch.fnReject / docMatch.positives,
  ...Object.fromEntries(fieldStats.map((f) => [`field_${f.field}`, f.ok / f.total])),
};
const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));

/** Notes computed from the results, so they cannot drift from the numbers. */
function readingNotes() {
  const sample = (rows, pick) =>
    rows
      .filter(pick)
      .slice(0, 2)
      .map((r) => `"${r.title}"`)
      .join(', ');
  const notSoftwareReview = (r) => r.status === 'review' && r.label !== null && !isScorable(r.label);
  const softwareReview = (r) => r.status === 'review' && isScorable(r.label);
  const why = (d) =>
    d.label === null
      ? 'the title and documents name no work'
      : d.scanned
        ? 'scanned: OCR lowers the confidence on purpose, EC-25'
        : 'low confidence';
  return [
    wrongAll.length
      ? `- **${wrongAll.length} wrong decisions** (listed below): each one is a bug to fix.`
      : "- **No software tender was rejected, and nothing else was scored.** That is the PRD's order of costs: a " +
        'wrong rejection loses a bid nobody sees, so anything unclear goes to a person instead.',
    `- **From the title alone**, ${L.posReview} of ${L.positives} software titles go to a person, for example ` +
      `${sample(matchRows.rows, softwareReview)}: the title names no work the rules can be sure of.`,
    `- **${L.negReview} other titles go to a person** rather than being dropped, for example ` +
      `${sample(matchRows.rows, notSoftwareReview)}. The term lists in Settings can be extended.`,
    `- **With the documents read**, ${docReview.length} bids still go to a person: ` +
      (docReview.map((d) => `${d.tenderNumber} (${why(d)})`).join('; ') || 'none') +
      '.',
    '- **Field reading is near perfect here because every sample document follows one GeM layout**, the one the ' +
      'reader was written for. Real bid documents vary in wording, tables and scans; the number to trust is the one ' +
      'from real documents. The scanned bid shows OCR on a clean scan, nothing more.',
  ].join('\n');
}

const md = `# Accuracy on the labelled sample set

Generated by \`npm run eval\` (scripts/eval.mjs) on ${new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' })}. Rule-based reader, no AI.

**What this is and is not.** The set is built from this project's sample data: ${titles.length} titles (the sample
portal's ${documents.length + 2} GeM bids, 20 state-portal titles, and ${titles.filter((t) => t.source.startsWith('written')).length} hard cases written for it)
and the ${documents.length} sample bid documents. The labels are a person's reading of each title and what each
document states. It shows the rules work as designed and where they fall short. It is **not** the PRD's 300 real
tenders labelled by the bid team (§13, D-014): until that set exists, these numbers say nothing about real portals.

## Matching

Software work (custom build, support, testing and integration, staffing, mixed) is a positive. A tender is either
scored, sent to a person (review), or rejected. Rejecting software is the costly mistake; review costs a minute of
someone's time.

**Stage 1, title rules** (the only step that can drop a tender before its documents are read):
software kept **${s1.softwareKept} of ${s1.software}** (${pct(s1.softwareKept, s1.software)}); other work dropped at the title
${s1.otherDropped} of ${s1.other} (${pct(s1.otherDropped, s1.other)}). The rest go on to the documents.

**Title and listing check, before documents** (${titles.length} titles, ${L.unlabelled} that the title alone cannot decide):

| | Scored | Review | Rejected |
|---|---|---|---|
| Software (${L.positives}) | ${L.tp} | ${L.posReview} | ${L.fnReject} |
| Other work (${L.tn + L.negReview + L.fp}) | ${L.fp} | ${L.negReview} | ${L.tn} |

Precision of "scored" ${pct(L.tp, L.tp + L.fp)}, recall ${pct(L.tp, L.positives)}; software wrongly rejected: **${L.fnReject}**.

**With the documents read** (the ${docs.length} sample bids):

| | Scored | Review | Rejected |
|---|---|---|---|
| Software (${docMatch.positives}) | ${docMatch.tp} | ${docMatch.posReview} | ${docMatch.fnReject} |
| Other work (${docMatch.tn + docMatch.negReview + docMatch.fp}) | ${docMatch.fp} | ${docMatch.negReview} | ${docMatch.tn} |

Precision ${pct(docMatch.tp, docMatch.tp + docMatch.fp)}, recall ${pct(docMatch.tp, docMatch.positives)}; software wrongly rejected: **${docMatch.fnReject}**.

### Wrong decisions (scored when not software, or rejected when software)

${wrongAll.length ? `| Title | Label | Decision | Source |\n|---|---|---|---|\n${wrongAll.join('\n')}` : 'None.'}

### Sent to a person, from the title alone

${deferred(matchRows.rows).length ? `| Title | Label | Source |\n|---|---|---|\n${deferred(matchRows.rows).join('\n')}` : 'None.'}

## Reading these numbers

${readingNotes()}

## Fields read from documents

${docs.length} documents (${docs.filter((d) => d.scanned).length} scanned, read by OCR). A field is right when the value read equals what the
document states; "not stated" must be read as not stated. All fields: **${allFields} of ${allTotal}** (${pct(allFields, allTotal)}).

| Field | Right | Accuracy |
|---|---|---|
${fieldStats.map((s) => `| ${s.field} | ${s.ok} of ${s.total} | ${pct(s.ok, s.total)} |`).join('\n')}

### Misses

${
  fieldStats.some((s) => s.misses.length)
    ? `| Document | Field | Expected | Read |\n|---|---|---|---|\n${fieldStats
        .flatMap((s) =>
          s.misses.map(
            (d) =>
              `| ${d.tenderNumber}${d.scanned ? ' (scanned)' : ''} | ${s.field} | ${JSON.stringify(d.fields[s.field].expected)} | ${JSON.stringify(d.fields[s.field].got)} |`,
          ),
        )
        .join('\n')}`
    : 'None.'
}

Reading took ${Math.round(docs.reduce((a, d) => a + d.ms, 0) / docs.length)} ms a document on average (OCR included).
`;

mkdirSync(join('var', 'eval'), { recursive: true });
writeFileSync(join('var', 'eval', 'results.json'), JSON.stringify({ matching: matchRows, documents: docs }, null, 2));
const now = round(summary);
if (process.argv.includes('--check')) {
  // CI: the committed summary is the floor.
  const floor = existsSync('eval/summary.json') ? JSON.parse(readFileSync('eval/summary.json', 'utf8')) : {};
  const worse = Object.entries(floor).filter(([k, v]) => !(now[k] >= v));
  for (const [k, v] of worse) console.error(`[eval] ${k} fell from ${v} to ${now[k]}`);
  console.log(
    worse.length ? '[eval] worse than eval/summary.json' : '[eval] no number is worse than eval/summary.json',
  );
  process.exit(worse.length ? 1 : 0);
}
writeFileSync('eval/report.md', md);
writeFileSync('eval/summary.json', JSON.stringify(now, null, 2) + '\n');
console.log(md.split('\n').slice(0, 40).join('\n'));
