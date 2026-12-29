import { audit, db, q, tx } from '@tf/db';
import {
  decideAlertLevel,
  scoreTender,
  type EligibilityResult,
  type LocationMatch,
  type RulesConfig,
  type ScorableWorkType,
  type SkillsMatch,
} from '@tf/domain';
import { currentProfile, currentRules } from './infra';
import { DomainError, type Actor } from './workflow';

// ---------- rules preview ----------

interface StoredScoreInput {
  workType: ScorableWorkType;
  skills: SkillsMatch;
  skillTerms: string[];
  valuePaise: number | null;
  eligibility: EligibilityResult['overall'];
  closingAt: string | null;
  location: LocationMatch;
  isLimited: boolean;
}

/**
 * Before saving a rule change, show its effect on the last 200 tenders: which would move up, down or out (PRD §10).
 * Re-scores from the inputs each assessment stored, so the preview is exact for the points and thresholds.
 */
export async function previewRules(candidate: RulesConfig) {
  const profile = await currentProfile();
  const now = new Date();
  const rows = await q<{
    id: string;
    title: string;
    total: number | null;
    alert_level: string;
    classification: { scoreInput?: StoredScoreInput | null };
    portal_status: string;
  }>(
    db(),
    `select t.id, t.title, a.total, a.alert_level, a.classification, t.portal_status
       from tenders t join assessments a on a.id = t.latest_assessment_id
      where a.work_type_status = 'score' order by t.first_seen_at desc limit 200`,
  );
  const level = { instant: 3, closing_soon: 3, digest: 2, dashboard: 1 } as Record<string, number>;
  const out = rows.flatMap((r) => {
    const si = r.classification.scoreInput;
    if (!si) return [];
    const closingAt = si.closingAt ? new Date(si.closingAt) : null;
    const s = scoreTender(
      {
        workType: si.workType,
        skills: si.skills,
        skillTerms: si.skillTerms,
        valuePaise: si.valuePaise,
        preferredValue: profile.data.preferredValue,
        eligibility: si.eligibility,
        closingAt,
        now,
        location: si.location,
      },
      candidate,
    );
    const a = decideAlertLevel(
      {
        isSoftware: true,
        total: s.total,
        pointsBeforeTimeLeft: s.pointsBeforeTimeLeft,
        eligibility: si.eligibility,
        closingAt,
        now,
        isLimitedTender: si.isLimited,
        portalStatus: r.portal_status,
      },
      candidate,
    );
    return [
      {
        id: r.id,
        title: r.title,
        oldTotal: r.total,
        newTotal: s.total,
        oldLevel: r.alert_level,
        newLevel: a.level,
        move: (level[a.level] ?? 0) - (level[r.alert_level] ?? 0),
      },
    ];
  });
  return {
    compared: out.length,
    up: out.filter((x) => x.move > 0),
    down: out.filter((x) => x.move < 0 && x.newLevel !== 'dashboard'),
    out: out.filter((x) => x.move < 0 && x.newLevel === 'dashboard'),
    scoreChanged: out.filter((x) => x.oldTotal !== x.newTotal).length,
  };
}

export async function saveRules(actor: Actor, candidate: RulesConfig, note: string, expectedVersion?: number) {
  if (!note.trim())
    throw new DomainError('VALIDATION', 'Describe the change', 400, { fieldErrors: { note: 'Required' } });
  return tx(async (c) => {
    // Serialise saves so two admins cannot both build on the same version.
    await c.query(`select pg_advisory_xact_lock(hashtext('rules.save'))`);
    const cur = await currentRules(c);
    if (expectedVersion !== undefined && expectedVersion !== cur.version)
      throw new DomainError('VERSION_CONFLICT', `Someone saved rules v${cur.version} since you opened them`, 409, {
        currentVersion: cur.version,
      });
    const version = cur.version + 1;
    await c.query('insert into rules_versions (version, data, created_by, note) values ($1,$2,$3,$4)', [
      version,
      JSON.stringify({ ...candidate, version }),
      actor.id,
      note,
    ]);
    await audit(c, {
      userId: actor.id,
      action: 'rules.save',
      recordType: 'rules',
      recordId: String(version),
      before: { version: cur.version },
      after: { version, note },
    });
    return { version };
  });
}
