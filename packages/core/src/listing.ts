import { one, q, tx, type Queryable } from '@tf/db';
import {
  DAY,
  formatINR,
  formatIST,
  normalizeBuyer,
  normalizeTenderNumber,
  reissueOf,
  sameValue,
  type ReissueCandidate,
} from '@tf/domain';
import { type ListedTender } from '@tf/connectors';
import { applyTenderChanges, type TenderRow } from './changes';
import { enqueue, JOBS, svc } from './infra';
import { getSettings } from './settings';
import { notifyAdmins } from './notify';

/** Insert or update one listing in a single transaction, with its follow-up work queued in the same transaction. */
export async function saveListing(
  sourceId: string,
  l: ListedTender,
  opts: { quiet: boolean; runStartedAt: Date },
): Promise<{ outcome: 'new' | 'changed' | 'unchanged'; tenderId: string }> {
  return tx(async (c) => {
    const now = new Date();
    const listing = {
      title: l.fullTitle ?? l.title,
      listedTitle: l.title,
      buyer: l.buyer,
      closingAt: l.closingAt.toISOString(),
      startAt: l.startAt?.toISOString() ?? null,
      department: l.department,
      state: l.state,
      docs: [l.documentUrl, ...l.changeNoticeUrls].filter(Boolean),
    };
    const docUrls = [
      ...(l.documentUrl ? [{ url: l.documentUrl, kind: 'bid' }] : []),
      ...l.changeNoticeUrls.map((url) => ({ url, kind: 'corrigendum' })),
    ];
    const sighting = await one<{
      id: number;
      tender_id: string;
      last_listing: typeof listing | null;
      portal_status: string;
    }>(
      c,
      `select s.id, s.tender_id, s.last_listing, t.portal_status from tender_sightings s
        join tenders t on t.id = s.tender_id where s.source_id = $1 and s.source_ref = $2 for update of s`,
      [sourceId, l.sourceRef],
    );
    const portalStatus = l.startAt && l.startAt.getTime() > now.getTime() ? 'upcoming' : 'open';

    if (sighting) {
      // Rule 1: same source and same source ID is the same tender. Compared with sorted keys: jsonb reorders
      // them, so comparing the stored text with the new text called every listing changed on every check.
      // The same listing can still move an upcoming tender to open once its start has passed.
      const opens = ['upcoming', 'unknown'].includes(sighting.portal_status) && sighting.portal_status !== portalStatus;
      if (sameValue(sighting.last_listing, listing) && !opens) {
        await c.query('update tender_sightings set last_seen_at = now() where id = $1', [sighting.id]);
        return { outcome: 'unchanged', tenderId: sighting.tender_id };
      }
      await c.query(
        'update tender_sightings set last_seen_at = now(), last_listing = $2, doc_urls = $3 where id = $1',
        [sighting.id, JSON.stringify(listing), JSON.stringify(docUrls)],
      );
      const t = (await one<TenderRow>(c, 'select * from tenders where id = $1', [sighting.tender_id]))!;
      const newNotices = l.changeNoticeUrls.filter((u) => !(sighting.last_listing?.docs ?? []).includes(u));
      const { changed } = await applyTenderChanges(
        c,
        t.id,
        {
          closing_at: l.closingAt,
          closing_time_stated: l.closingTimeStated,
          start_at: l.startAt,
          portal_status:
            t.portal_status === 'upcoming' || t.portal_status === 'unknown' ? portalStatus : t.portal_status,
        },
        newNotices.length ? 'corrigendum' : 'listing_update',
      );
      if (changed.some((x) => x.field === 'closing_at')) await saveListingFact(c, t.id, l);
      if (newNotices.length) await enqueue(c, JOBS.download, { tenderId: t.id }, { singletonKey: `download:${t.id}` });
      return { outcome: changed.length || newNotices.length ? 'changed' : 'unchanged', tenderId: t.id };
    }

    const numberNorm = normalizeTenderNumber(l.tenderNumber);
    const buyerNorm = normalizeBuyer(l.buyer);
    // Rule 2: same official number and same buyer on another source joins automatically. Never on number alone (EC-13).
    const existing = await one<{ id: string }>(
      c,
      `select t.id from tenders t where t.tender_number_norm = $1 and t.buyer_norm = $2 and not exists (select 1
        from tender_sightings s where s.tender_id = t.id and s.source_id = $3) limit 1`,
      [numberNorm, buyerNorm, sourceId],
    );
    if (existing) {
      await c.query(
        'insert into tender_sightings (tender_id, source_id, source_ref, url, last_listing, doc_urls) values ($1,$2,$3,$4,$5,$6)',
        [existing.id, sourceId, l.sourceRef, l.url, JSON.stringify(listing), JSON.stringify(docUrls)],
      );
      return { outcome: 'changed', tenderId: existing.id };
    }

    // EC-04 / EC-05: a reverse auction is a price round, linked to its original bid, never a new opportunity.
    const parent = l.parentNumber
      ? await one<{ id: string; team_status: string }>(
          c,
          'select id, team_status from tenders where tender_number_norm = $1 and buyer_norm = $2',
          [normalizeTenderNumber(l.parentNumber), buyerNorm],
        )
      : null;
    // EC-20: a tender the same buyer cancelled and has now published again is linked to it, and treated as New.
    const reissued =
      parent || l.isReverseAuction
        ? null
        : reissueOf(
            { tenderNumber: l.tenderNumber, buyer: l.buyer, title: l.fullTitle ?? l.title },
            await q<ReissueCandidate>(
              c,
              `select t.id, t.tender_number as "tenderNumber", t.buyer, t.title,
                coalesce((select max(v.seen_at) from tender_versions v where v.tender_id = t.id
                  and v.changes @> '[{"field":"portal_status","new":"cancelled"}]'), t.updated_at) as "cancelledAt"
                from tenders t where t.buyer_norm = $1 and t.portal_status = 'cancelled' and not t.is_reverse_auction
                  and t.updated_at > now() - interval '180 days'`,
              [buyerNorm],
            ),
            now,
          );
    const isLimited = /limited tender|invited sellers/i.test(`${l.title} ${l.fullTitle ?? ''}`);
    // Catch-up and first import: one summary, and instant alerts only for those closing within N days (EC-09, EC-10).
    const instantDays = (await getSettings(c)).alerts.catchupInstantDays;
    const quiet = opts.quiet && !(l.closingAt.getTime() - now.getTime() < instantDays * DAY);
    const t = (await one<{ id: string }>(
      c,
      `insert into tenders (tender_number, tender_number_norm, title, buyer, buyer_norm, department, state, bid_type,
        start_at, published_at, closing_at, closing_time_stated,
         portal_status, is_reverse_auction, is_limited, parent_tender_id, relation, portal_url, quiet_import, flags,
           pipeline_stage)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) returning id`,
      [
        l.tenderNumber,
        numberNorm,
        listing.title,
        l.buyer,
        buyerNorm,
        l.department,
        l.state,
        l.bidType,
        l.startAt,
        l.closingAt,
        l.closingTimeStated,
        portalStatus,
        l.isReverseAuction,
        isLimited,
        parent?.id ?? reissued?.id ?? null,
        l.isReverseAuction ? 'reverse_auction' : reissued ? 'reissue' : null,
        l.url,
        quiet,
        // foundInImport: published before the system was looking (first import or catch-up). Discovery and
        // alert delays are measured only on tenders found by normal checks.
        JSON.stringify({
          listedTitle: l.title,
          ministry: l.ministry,
          office: l.office,
          quantity: l.quantity,
          ...(opts.quiet ? { foundInImport: true } : {}),
          ...(l.isReverseAuction && !parent ? { missedOriginal: true } : {}),
        }),
        l.isReverseAuction ? 'assessed' : 'listed',
      ],
    ))!;
    await c.query(
      'insert into tender_sightings (tender_id, source_id, source_ref, url, last_listing, doc_urls) values ($1,$2,$3,$4,$5,$6)',
      [t.id, sourceId, l.sourceRef, l.url, JSON.stringify(listing), JSON.stringify(docUrls)],
    );
    await c.query(
      `insert into tender_versions (tender_id, version, changes, reason) values ($1, 1, $2, 'first_seen')`,
      [t.id, JSON.stringify([{ field: 'first_seen', old: null, new: `${sourceId}:${l.sourceRef}` }])],
    );
    await saveListingFact(c, t.id, l);
    if (l.listedValue) await saveListedValue(c, t.id, sourceId, l);
    if (l.isReverseAuction) {
      await c.query(
        `update tenders set alert_level = 'dashboard', work_type = (select work_type from tenders where id = $2)
          where id = $1`,
        [t.id, parent?.id ?? null],
      );
      // Notify only if the team submitted the original bid.
      if (parent && ['submitted', 'won', 'lost'].includes(parent.team_status)) {
        await notifyAdmins(c, {
          tenderId: t.id,
          type: 'reverse_auction',
          version: 1,
          text: `*Reverse auction started*\nPrice round for a bid you submitted: ${l.parentNumber}\nRA no.: ${l.tenderNumber}\n${svc().webUrl}/tenders/${t.id}`,
          urgent: true,
        });
      }
    } else {
      await enqueue(c, JOBS.classify, { tenderId: t.id }, { singletonKey: `classify:${t.id}` });
    }
    return { outcome: 'new', tenderId: t.id };
  });
}

/** The portal page is the second source in "which source wins" for closing and opening dates. */
async function saveListingFact(c: Queryable, tenderId: string, l: ListedTender) {
  await upsertSimpleFact(c, tenderId, {
    field: 'closing_at',
    value: { at: l.closingAt.toISOString(), timeStated: l.closingTimeStated },
    display: formatIST(l.closingAt, l.closingTimeStated),
    rawText: l.closingAt.toISOString(),
    quote: `End Date: ${formatIST(l.closingAt, l.closingTimeStated)} (portal listing)`,
    method: 'listing',
    rank: 2,
  });
}

/**
 * A value shown in the portal list (Gujarat nProcure) is evidence with the lowest rank: the tender document,
 * buyer terms and change notices all outrank it, and none of them is replaced by it.
 */
async function saveListedValue(c: Queryable, tenderId: string, sourceId: string, l: ListedTender) {
  const v = l.listedValue!;
  const cur = await one<{ source_rank: number }>(
    c,
    `select source_rank from facts where tender_id = $1 and field = 'estimated_value' and superseded_by is null`,
    [tenderId],
  );
  if (cur && cur.source_rank <= 5) return;
  await upsertSimpleFact(c, tenderId, {
    field: 'estimated_value',
    value: v.paise,
    display: formatINR(v.paise),
    rawText: v.text,
    quote: `Estimated Contract Value (Rs.): ${v.text} (${sourceId} portal listing)`,
    method: 'listing',
    rank: 5,
    confidence: 0.9,
  });
  await c.query('update tenders set value_paise = $2 where id = $1 and value_paise is null', [tenderId, v.paise]);
}

/** Saves a fact from the listing or a person, superseding the current one for that field. */
export async function upsertSimpleFact(
  c: Queryable,
  tenderId: string,
  f: {
    field: string;
    value: unknown;
    display: string;
    rawText?: string | null;
    quote?: string | null;
    page?: number | null;
    documentId?: string | null;
    method: string;
    rank: number;
    confidence?: number;
    certainty?: string;
    userId?: string | null;
    reason?: string | null;
    flags?: string[];
  },
) {
  const cur = await one<{ id: string; value: unknown }>(
    c,
    'select id, value from facts where tender_id = $1 and field = $2 and superseded_by is null',
    [tenderId, f.field],
  );
  if (cur && sameValue(cur.value, f.value) && f.method !== 'person') return cur.id;
  const id = (await one<{ id: string }>(c, 'select gen_random_uuid() as id'))!.id;
  await c.query(
    `insert into facts (id, tender_id, document_id, field, value, display, raw_text, page, quote, confidence, method,
      certainty, source_rank, superseded_by, corrected_by, correction_reason, flags)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$1,$14,$15,$16)`,
    [
      id,
      tenderId,
      f.documentId ?? null,
      f.field,
      JSON.stringify(f.value),
      f.display,
      f.rawText ?? null,
      f.page ?? null,
      f.quote ?? null,
      f.confidence ?? 0.99,
      f.method,
      f.certainty ?? 'certain',
      f.rank,
      f.userId ?? null,
      f.reason ?? null,
      JSON.stringify(f.flags ?? []),
    ],
  );
  if (cur) await c.query('update facts set superseded_by = $2 where id = $1', [cur.id, id]);
  await c.query('update facts set superseded_by = null where id = $1', [id]);
  return id;
}
