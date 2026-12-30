import { db, one, q, tx, withLease, type Queryable } from '@tf/db';
import { sameValue, WORK_TYPE_LABEL, type RulesConfig, type WorkTypeJudgement } from '@tf/domain';
import {
  extractInSandbox,
  freeFormSections,
  readChangeNotice,
  readGemFields,
  ScannerUnavailableError,
  sha256,
  sniffFileType,
  verifyAnswerEvidence,
  type FactCandidate,
} from '@tf/documents';
import { applyTenderChanges, type TenderRow } from './changes';
import { currentRules, enqueue, JOBS, svc } from './infra';
import { callAiWithBudget } from './ai-budget';
import { env } from '@tf/config';
import { upsertSimpleFact } from './listing';
import { openReview, currentFacts } from './pipeline-shared';

// ---------- step: download ----------

/** Files the readers can open: PDF (with OCR for scans), Word, Excel, ZIP and scanned images. */
const READABLE = new Set(['pdf', 'zip', 'png', 'jpeg']);

const EXT: Record<string, string> = { pdf: '.pdf', zip: '.zip', png: '.png', jpeg: '.jpg' };

/** document.download: the bid document and every change notice from approved addresses only. */
export async function downloadDocuments(tenderId: string) {
  const c = db();
  const sightings = await q<{ source_id: string; doc_urls: { url: string; kind: string }[] }>(
    c,
    'select source_id, doc_urls from tender_sightings where tender_id = $1',
    [tenderId],
  );
  let added = 0;
  for (const s of sightings) {
    for (const d of s.doc_urls) if (await fetchDocument(c, tenderId, s.source_id, d.url, d.kind, null)) added++;
  }
  if (!added) await enqueue(null, JOBS.assess, { tenderId }, { singletonKey: `assess:${tenderId}` });
}

/**
 * Downloads one file, stores it and queues reading. Returns true when a new readable file was queued.
 * The connector's client only fetches approved hosts and blocks private addresses on every redirect.
 */
async function fetchDocument(
  c: Queryable,
  tenderId: string,
  sourceId: string,
  url: string,
  kind: string,
  parentId: string | null,
): Promise<boolean> {
  const connector = svc().sources[sourceId];
  if (!connector) return false;
  const known = await one(c, `select 1 from documents where tender_id = $1 and url = $2 and read_status <> 'failed'`, [
    tenderId,
    url,
  ]);
  if (known) return false;
  try {
    const page = await connector.fetchDocument(url);
    // T-05: scanned before it is stored or read. A file with a virus is never kept; a scanner that cannot answer
    // fails the job, which runs again later.
    const verdict = await svc().scanner.scan(page.body);
    if (!verdict.clean) {
      await c.query(
        `insert into documents (tender_id, kind, file_name, url, hash, size_bytes, read_status, error, parent_document_id)
          values ($1,$2,$3,$4,$5,$6,'failed',$7,$8) on conflict (tender_id, hash) do nothing`,
        [
          tenderId,
          kind,
          url.split('/').pop() ?? 'document',
          url,
          sha256(page.body),
          page.body.length,
          `Virus found (${verdict.virus}); the file was not kept`,
          parentId,
        ],
      );
      await openReview(c, tenderId, 'unreadable_document', { url, reason: `Virus found: ${verdict.virus}` });
      return false;
    }
    const type = sniffFileType(page.body);
    const hash = sha256(page.body);
    const readable = READABLE.has(type);
    const key = `documents/${tenderId}/${hash}${EXT[type] ?? '.bin'}`;
    await svc().files.put(key, page.body);
    const last = decodeURIComponent(new URL(page.url).pathname.split('/').filter(Boolean).pop() ?? 'document');
    const fileName = /\.\w{2,4}$/.test(last)
      ? last
      : `${decodeURIComponent(new URL(page.url).pathname.split('/').filter(Boolean).join('-'))}${EXT[type] ?? ''}`;
    // Unique on tender + hash: the same document under a new name is not read again (EC-30).
    const row = await one<{ id: string }>(
      c,
      `insert into documents (tender_id, kind, file_name, url, hash, size_bytes, mime, storage_key, read_status,
        parent_document_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (tender_id, hash) do nothing returning id`,
      [
        tenderId,
        kind,
        fileName,
        url,
        hash,
        page.body.length,
        type,
        key,
        readable ? 'pending' : 'needs_manual',
        parentId,
      ],
    );
    if (row && readable) {
      await enqueue(null, JOBS.read, { documentId: row.id }, { singletonKey: `read:${row.id}` });
      return true;
    }
    if (row)
      await openReview(c, tenderId, 'unreadable_document', {
        documentId: row.id,
        reason: `Unsupported file type: ${type}`,
      });
  } catch (e) {
    if (e instanceof ScannerUnavailableError) throw e;
    // EC-29: link expired or blocked. Show "Document needs manual download" with an upload button.
    await c.query(
      `insert into documents (tender_id, kind, file_name, url, read_status, error, parent_document_id)
        values ($1,$2,$3,$4,'needs_manual',$5,$6)`,
      [
        tenderId,
        kind,
        url.split('/').pop() ?? 'document',
        url,
        `Document needs manual download: ${e instanceof Error ? e.message : String(e)}`,
        parentId,
      ],
    );
    await openReview(c, tenderId, 'unreadable_document', { url, reason: 'Download failed' });
  }
  return false;
}

/** Links written in a bid document's text (GeM lists ATC and scope attachments this way). */
function linksIn(pages: { text: string }[]): string[] {
  const urls = new Set<string>();
  for (const p of pages)
    for (const m of p.text.replace(/\s*\n\s*/g, ' ').matchAll(/https?:\/\/[^\s<>"')]+/g))
      urls.add(m[0].replace(/[.,;:]+$/, ''));
  return [...urls];
}

// ---------- step: read ----------

/** "Which source wins" (PRD §8): change notice 1, portal page 2, buyer terms 3, main document 4, provider 5. */
function rankFor(f: FactCandidate, docKind: string): number {
  if (docKind === 'corrigendum' || f.method === 'change_notice') return 1;
  // Files the buyer attached (linked from the bid document's terms) are "buyer-specific terms attached
  // to the tender" and outrank the main bid document.
  if (docKind === 'attachment' || (f.method === 'ai' && /buyer added/i.test(f.rawText))) return 3;
  return 4;
}

/** How long a dead reader's lease blocks a retry. A live one renews it every third of this. */
const LEASE_MS = 2 * 60_000;

const MUST_BE_EVIDENCED = new Set(['closing_at', 'estimated_value', 'emd', 'turnover_requirement']);

/** document.read: text page by page, standard fields with code, free-form sections with the AI reader, evidence
 * verified. */
export async function readDocument(documentId: string) {
  // One reader per document at a time. A second run (retry, seed and worker together) skips. The lease holds
  // no connection while the file is read or the AI answers; if a reader dies, its lease expires (C-01).
  await withLease(`document.read:${documentId}`, LEASE_MS, () => readDocumentLocked(documentId));
}

async function readDocumentLocked(documentId: string) {
  const c = db();
  const doc = await one<DocumentRow>(c, 'select * from documents where id = $1', [documentId]);
  // A read that failed for good stays failed; a person replaces the file with a readable copy.
  if (!doc || doc.read_status === 'read' || doc.read_status === 'failed') return;
  const started = (await one<{ read_attempts: number }>(
    c,
    `update documents set read_status = 'reading', read_attempts = read_attempts + 1, read_started_at = now()
     where id = $1 returning read_attempts`,
    [documentId],
  ))!;
  try {
    await readAndSave(doc);
  } catch (e) {
    // C-05: retry a few times (the queue backs off between tries), then stop and let the tender move on.
    if (started.read_attempts < MAX_READ_ATTEMPTS) {
      await c.query(`update documents set read_status = 'pending' where id = $1 and read_status = 'reading'`, [
        documentId,
      ]);
      throw e;
    }
    const reason = e instanceof Error ? e.message : String(e);
    await tx((t) =>
      failDocument(t, doc.tender_id, documentId, `Could not be read after ${MAX_READ_ATTEMPTS} tries: ${reason}`),
    );
  }
}

/** Tries before a document is failed for good (C-05). */
export const MAX_READ_ATTEMPTS = 3;

/**
 * C-05: a document that cannot be read no longer holds up its tender. It is marked failed, a person is asked
 * for a readable copy, and the tender is assessed with what was read. What this document would have said
 * stays unknown ("Needs checking"), never zero.
 */
export async function failDocument(c: Queryable, tenderId: string, documentId: string, reason: string) {
  const text = reason.slice(0, 300);
  await c.query(`update documents set read_status = 'failed', error = $2 where id = $1`, [documentId, text]);
  await openReview(c, tenderId, 'unreadable_document', { documentId, reason: text });
  await enqueue(c, JOBS.assess, { tenderId }, { singletonKey: `assess:${tenderId}` });
}

interface DocumentRow {
  id: string;
  tender_id: string;
  kind: string;
  storage_key: string;
  read_status: string;
  hash: string;
  file_name: string;
  parent_document_id: string | null;
}

async function readAndSave(doc: DocumentRow) {
  const c = db();
  const documentId = doc.id;
  const bytes = await svc().files.get(doc.storage_key);
  // PRD §12: documents open in a separate process with no network, 2 GB memory and a 5-minute limit.
  const ex = await extractInSandbox(new Uint8Array(bytes), doc.file_name, { ocr: env().OCR_ENABLED });
  if (!ex.ok) {
    // EC-26: mark it, continue with the other files, and ask a person for a readable copy.
    await c.query(`update documents set read_status = 'needs_manual', error = $2 where id = $1`, [
      documentId,
      ex.message,
    ]);
    await openReview(c, doc.tender_id, 'unreadable_document', { documentId, reason: ex.message });
    await enqueue(null, JOBS.assess, { tenderId: doc.tender_id }, { singletonKey: `assess:${doc.tender_id}` });
    return;
  }
  await tx(async (t) => {
    for (const p of ex.pages) {
      await t.query(
        `insert into document_pages (document_id, page, text, method, label, confidence) values ($1,$2,$3,$4,$5,$6)
         on conflict (document_id, page) do update
           set text = excluded.text, method = excluded.method, label = excluded.label, confidence =
           excluded.confidence`,
        [documentId, p.page, p.text, p.method, p.label ?? null, p.confidence ?? null],
      );
    }
    await t.query(`update documents set pages = $2, format = $3, notes = $4 where id = $1`, [
      documentId,
      ex.pageCount,
      ex.format ?? null,
      JSON.stringify(ex.notes ?? []),
    ]);
  });
  // EC-27: follow links in the bid document one level deep. Attachments are not followed further.
  if (doc.kind === 'bid' && !doc.parent_document_id) {
    const sighting = await one<{ source_id: string }>(
      c,
      'select source_id from tender_sightings where tender_id = $1 order by first_seen_at limit 1',
      [doc.tender_id],
    );
    if (sighting)
      for (const url of linksIn(ex.pages))
        await fetchDocument(c, doc.tender_id, sighting.source_id, url, 'attachment', documentId);
  }
  const unreadPages = ex.pages.filter((p) => p.method === 'needs_ocr').length;
  const ocrPages = ex.pages.filter((p) => p.method === 'ocr');
  const ocrPageSet = new Set(ocrPages.map((p) => p.page));
  const rules = await currentRules();
  // EC-25: facts read from OCR text carry the page's OCR confidence. Key money and date fields read
  // this way are shown as "Needs checking": OCR can turn 8 into 3 and nobody should rely on that.
  const coded = (doc.kind === 'corrigendum' ? readChangeNotice(ex.pages) : readGemFields(ex.pages)).map((f) =>
    f.page !== null && ocrPageSet.has(f.page)
      ? {
          ...f,
          confidence: Math.min(f.confidence, ex.pages[f.page - 1]?.confidence ?? 0.7),
          flags: [...f.flags, 'ocr_read'],
        }
      : f,
  );
  let aiFacts: FactCandidate[] = [];
  let judgement: WorkTypeJudgement | null = null;
  let readByRules = false;
  let injection = false;
  if (doc.kind !== 'corrigendum') {
    const sections = freeFormSections(ex.pages);
    const { value: answer, byRules } = await readFreeFormWithBudget(doc.tender_id, documentId, sections, rules);
    readByRules = byRules;
    if (answer) {
      aiFacts = verifyAnswerEvidence(answer.facts, (p) => ex.pages[p - 1]?.text);
      judgement = answer.workType;
      injection = answer.injectionSuspected;
      if (ocrPages.length) judgement = { ...judgement, confidence: Math.max(0, judgement.confidence - 0.15) }; // EC-25: lower confidence after OCR
    } else {
      await c.query(`update documents set error = 'Needs manual reading' where id = $1`, [documentId]);
      await openReview(c, doc.tender_id, 'unreadable_document', {
        documentId,
        reason: 'Needs manual reading (AI step failed or over budget)',
      });
    }
  }
  await tx(async (t) => {
    for (const f of [...coded, ...aiFacts]) await saveFact(t, doc.tender_id, documentId, f, rankFor(f, doc.kind));
    if (judgement) {
      const scopeQuote = aiFacts.find((f) => f.field === 'scope_summary');
      await upsertSimpleFact(t, doc.tender_id, {
        field: 'document_work_type',
        value: judgement,
        display: `${WORK_TYPE_LABEL[judgement.workType]} (${judgement.confidence.toFixed(2)})`,
        method: 'ai',
        rank: 4,
        page: scopeQuote?.page ?? null,
        quote: scopeQuote?.quote ?? null,
        documentId,
        confidence: judgement.confidence,
        flags: readByRules ? ['rule_reader'] : [],
      });
    }
    if (injection)
      await upsertSimpleFact(t, doc.tender_id, {
        field: 'injection_text',
        value: true,
        display: 'Document contains instructions aimed at automated readers; ignored',
        method: 'code',
        rank: 4,
        documentId,
      });
    await t.query(`update documents set read_status = 'read', read_at = now(), error = $2 where id = $1`, [
      documentId,
      unreadPages ? `${unreadPages} scanned page(s) could not be read` : null,
    ]);
    // EC-25: a scan that left key fields unread goes to a person.
    if (ocrPages.length && doc.kind === 'bid') {
      const missing = ['closing_at', 'estimated_value', 'emd'].filter(
        (k) => !coded.some((f) => f.field === k && f.value !== null),
      );
      if (missing.length)
        await openReview(t, doc.tender_id, 'unreadable_document', {
          documentId,
          reason: `Scanned document: ${missing.join(', ')} not found by OCR`,
        });
    }
    await syncTenderFromFacts(t, doc.tender_id, doc.kind === 'corrigendum' ? 'corrigendum' : 'document_read');
  });
  await enqueue(null, JOBS.assess, { tenderId: doc.tender_id }, { singletonKey: `assess:${doc.tender_id}` });
}

const readFreeFormWithBudget = (
  tenderId: string,
  documentId: string,
  sections: { heading: string; page: number; text: string }[],
  rules: RulesConfig,
) =>
  callAiWithBudget('free_form', { tenderId, documentId }, sections, (reader) =>
    reader.readFreeForm({ sections }, rules),
  );

interface CurrentFact {
  id: string;
  field: string;
  value: unknown;
  method: string;
  source_rank: number;
  display: string;
  certainty: string;
}

/**
 * Saves a candidate against the current value for its field. Lower rank wins; the loser is kept as
 * evidence. Equal rank and a different value is a Conflict. A person's correction is kept during later
 * reads; a new change notice that touches it asks them to confirm again.
 */
async function saveFact(c: Queryable, tenderId: string, documentId: string, f: FactCandidate, rank: number) {
  const cur = await one<CurrentFact>(
    c,
    'select id, field, value, method, source_rank, display, certainty from facts where tender_id = $1 and field = $2 and superseded_by is null',
    [tenderId, f.field],
  );
  const certain =
    f.value !== null &&
    (f.method === 'code' ||
      f.method === 'change_notice' ||
      (f.method === 'ai' && !f.flags.includes('evidence_not_found')));
  const flagged =
    f.flags.some((x) => x.startsWith('unparsed') || x === 'midnight_needs_confirmation') ||
    (f.flags.includes('ocr_read') && MUST_BE_EVIDENCED.has(f.field));
  // EC-31: one document gave several amounts. The value stays unknown and a person picks.
  const several = f.flags.includes('several_values');
  if (several) await openReview(c, tenderId, 'conflict', { field: f.field, values: f.display.split('; ') });
  const certainty = several
    ? 'conflict'
    : !certain || flagged
      ? 'needs_checking'
      : MUST_BE_EVIDENCED.has(f.field) && !f.quote
        ? 'needs_checking'
        : 'certain';
  const insert = async (supersededBy: string | null, cert = certainty) => {
    const id = (await one<{ id: string }>(c, 'select gen_random_uuid() as id'))!.id;
    await c.query(
      `insert into facts (id, tender_id, document_id, field, value, display, raw_text, page, quote, confidence, method,
        certainty, source_rank, superseded_by, flags)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        id,
        tenderId,
        documentId,
        f.field,
        JSON.stringify(f.value),
        f.display,
        f.rawText,
        f.page,
        f.quote,
        f.confidence,
        f.method,
        cert,
        rank,
        supersededBy ?? id,
        JSON.stringify(f.flags),
      ],
    );
    return id;
  };
  if (!cur) {
    const id = await insert(null);
    await c.query('update facts set superseded_by = null where id = $1', [id]);
    return;
  }
  const same = sameValue(cur.value, f.value);
  if (cur.method === 'person') {
    if (rank === 1 && !same) await c.query('update facts set needs_reconfirmation = true where id = $1', [cur.id]);
    await insert(cur.id);
    return;
  }
  if (same) return;
  if (rank < cur.source_rank || (rank === cur.source_rank && cur.value === null)) {
    const id = await insert(null);
    await c.query('update facts set superseded_by = $2 where id = $1', [cur.id, id]);
    await c.query('update facts set superseded_by = null where id = $1', [id]);
    return;
  }
  if (rank === cur.source_rank && f.value !== null && rank <= 4) {
    // Two official sources still disagree: show both and mark the field Conflict.
    await insert(cur.id, 'conflict');
    await c.query(`update facts set certainty = 'conflict' where id = $1`, [cur.id]);
    await openReview(c, tenderId, 'conflict', { field: f.field, values: [cur.display, f.display] });
    return;
  }
  await insert(cur.id); // lower priority source: kept as evidence only (EC-23)
}

/** Copies the winning facts onto the tender row as one new version. Conflicting closing dates use the earlier one for
 * reminders. */
async function syncTenderFromFacts(c: Queryable, tenderId: string, reason: string) {
  const f = await currentFacts(c, tenderId);
  const at = (k: string) => {
    const v = f.get(k)?.value as { at: string; timeStated: boolean } | null | undefined;
    return v?.at ? { at: new Date(v.at), timeStated: v.timeStated } : null;
  };
  const patch: Partial<TenderRow> & Record<string, unknown> = {};
  const closing = at('closing_at');
  if (closing) {
    const cf = f.get('closing_at')!;
    if (cf.certainty === 'conflict') {
      const dates = (cf.all as ({ at: string } | null)[]).filter(Boolean).map((v) => new Date(v!.at).getTime());
      patch.closing_at = new Date(Math.min(...dates));
      patch.closing_conflict = true;
    } else {
      patch.closing_at = closing.at;
      patch.closing_conflict = false;
    }
    patch.closing_time_stated = closing.timeStated;
  }
  const opening = at('opening_at');
  if (opening) patch.opening_at = opening.at;
  const prebid = at('prebid_at');
  if (prebid) patch.prebid_at = prebid.at;
  const value = f.get('estimated_value');
  if (value) patch.value_paise = value.value as number | null;
  const emd = f.get('emd');
  if (emd) patch.deposit_paise = emd.value as number | null;
  if (f.get('department')?.value) patch.department = f.get('department')!.value as string;
  if (f.get('limited_tender')?.value === true) patch.is_limited = true;
  await applyTenderChanges(c, tenderId, patch, reason);
}
