import { LIMITS, replyLevel, type ReplyLevel } from "@connect/shared";
import type { Db } from "../db/index.js";

/** What everyone sees. `level`, `rate` and `medianDays` are null until enough applications count. */
export interface ReplyScore {
  level: ReplyLevel | null;
  /** Share of counted applications that got an answer, 0-100. */
  rate: number | null;
  /** Typical (median) days from applying to the first answer. */
  medianDays: number | null;
}

/** What the company's own recruiters see: the score plus the numbers behind it. */
export interface ReplyScoreDetail extends ReplyScore {
  counted: number;
  answered: number;
  /** Applications nobody has answered yet that can still be answered. */
  waiting: number;
  /** Of those, the ones that already lower the score. */
  overdue: number;
}

/**
 * Reply score per company (DECISIONS RP1-RP7), worked out from the application history each time, so it is never stale.
 * An answer is Shortlisted, Interview, Hired or Rejected, or a recruiter finalizing the position. Viewed is not one,
 * and neither is anything the system does by itself. Withdrawn before an answer: left out.
 */
export async function replyScores(db: Db, companyIds: string[]): Promise<Map<string, ReplyScoreDetail>> {
  const out = new Map<string, ReplyScoreDetail>();
  const ids = [...new Set(companyIds)];
  if (!ids.length) return out;
  const rows = await db<{ company_id: string; counted: number; answered: number; waiting: number; overdue: number; median_days: number | null }[]>`
    WITH apps AS (
      SELECT j.company_id, a.status, a.submitted_at, ans.at AS answered_at,
             a.status IN ('applied','viewed') AS waiting,
             a.submitted_at <= now() - ${LIMITS.replyScoreGraceDays + " days"}::interval AS overdue
      FROM applications a
      JOIN jobs j ON j.id = a.job_id
      JOIN companies c ON c.id = j.company_id AND NOT c.is_platform
      LEFT JOIN LATERAL (
        SELECT min(h.changed_at) AS at FROM application_status_history h
        WHERE h.application_id = a.id
          AND (h.status IN ('shortlisted','interview','hired','rejected') OR (h.status = 'position_finalized' AND h.changed_by IS NOT NULL))
      ) ans ON true
      WHERE j.company_id = ANY(${ids}::uuid[]) AND a.submitted_at > now() - ${LIMITS.replyScoreWindowDays + " days"}::interval
    )
    SELECT company_id,
      count(*) FILTER (WHERE answered_at IS NOT NULL OR (status <> 'withdrawn' AND (NOT waiting OR overdue)))::int AS counted,
      count(answered_at)::int AS answered,
      count(*) FILTER (WHERE waiting)::int AS waiting,
      count(*) FILTER (WHERE waiting AND overdue)::int AS overdue,
      (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM answered_at - submitted_at) / 86400)
        FILTER (WHERE answered_at IS NOT NULL))::float8 AS median_days
    FROM apps GROUP BY company_id`;
  const byId = new Map(rows.map((r) => [r.company_id, r]));
  for (const id of ids) {
    const r = byId.get(id);
    const counted = r?.counted ?? 0;
    const answered = r?.answered ?? 0;
    const enough = counted >= LIMITS.replyScoreMinApplications;
    // Rounded down, so 100% always means everyone was answered.
    const rate = enough ? Math.floor((answered * 100) / counted) : null;
    const medianDays = enough && r?.median_days != null ? Math.round(r.median_days * 10) / 10 : null;
    out.set(id, {
      level: rate == null ? null : replyLevel(rate, medianDays), rate, medianDays,
      counted, answered, waiting: r?.waiting ?? 0, overdue: r?.overdue ?? 0,
    });
  }
  return out;
}

/** Drops the private numbers; for anyone outside the company's hiring team. */
export function publicReplyScore(s: ReplyScoreDetail | undefined): ReplyScore | null {
  return s ? { level: s.level, rate: s.rate, medianDays: s.medianDays } : null;
}
