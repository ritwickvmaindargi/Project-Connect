import type { Db } from "../db/index.js";
import { audit } from "./audit.js";
import { conflict, badRequest } from "./errors.js";
import { companyStaff, notify } from "./notify.js";

/**
 * Adds an employment entry and sends it to the company for approval (VER-01). Used by "Add" on the profile
 * and by moving a "Pending verification" job to a company that has joined Cohort (21 Dec). Run inside db.begin().
 */
export async function addEntry(
  tx: Db,
  userId: string,
  c: { id: string; name: string; status: string },
  b: { title: string; employmentType: string; location?: string | null; startDate: string; endDate?: string | null; isCurrent: boolean },
) {
  if (c.status === "suspended") throw badRequest("This company is suspended");
  if (b.isCurrent) {
    const [dup] = await tx`SELECT 1 FROM employment_entries WHERE user_id = ${userId} AND company_id = ${c.id} AND is_current
                           AND status <> 'rejected' AND exit_status NOT IN ('verified','not_verified')`;
    if (dup) throw conflict("You already have a current entry at this company");
  }
  const [e] = await tx`
    INSERT INTO employment_entries (user_id, company_id, title, employment_type, location, start_date, end_date, is_current)
    VALUES (${userId}, ${c.id}, ${b.title}, ${b.employmentType}, ${b.location ?? null}, ${b.startDate}, ${b.isCurrent ? null : b.endDate ?? null}, ${b.isCurrent})
    RETURNING *`;
  await audit(tx, userId, "entry.create", "employment_entry", e.id, null, entryAuditView(e));
  const [p] = await tx`SELECT name FROM employee_profiles WHERE user_id = ${userId}`;
  await notify(tx, await companyStaff(tx, c.id, "admin"), "employment_approval_requested", {
    text: `${p?.name ?? "Someone"} added ${b.title} at ${c.name} and is waiting for approval.`,
    link: `/companies/${c.id}/manage?tab=approvals`, entryId: e.id, companyId: c.id,
  });
  return e;
}

export async function getEntry(db: Db, id: string) {
  const [e] = await db`SELECT e.*, c.name AS company_name FROM employment_entries e JOIN companies c ON c.id = e.company_id WHERE e.id = ${id}`;
  return e ?? null;
}

/** Snapshot of the fields we keep in the audit trail (VER-07). */
export function entryAuditView(e: any) {
  if (!e) return null;
  return {
    title: e.title, employmentType: e.employment_type, location: e.location, startDate: e.start_date, endDate: e.end_date,
    isCurrent: e.is_current, status: e.status, exitStatus: e.exit_status, exitEndDate: e.exit_end_date,
    proposedTitle: e.proposed_title, proposedStartDate: e.proposed_start_date, exitProposedDate: e.exit_proposed_date,
    rejectionReason: e.rejection_reason, resubmitCount: e.resubmit_count,
  };
}

/** Applies a change to an entry and writes the audit row. Returns the updated entry. */
export async function updateEntry(db: Db, actorId: string | null, action: string, before: any, fields: Record<string, unknown>) {
  const [after] = await db`UPDATE employment_entries SET ${db(fields as any)}, updated_at = now() WHERE id = ${before.id} RETURNING *`;
  await audit(db, actorId, action, "employment_entry", before.id, entryAuditView(before), entryAuditView(after));
  return after;
}

/**
 * When someone leaves a company their company roles end (a role requires a verified current entry).
 * The last Owner is kept so the company always has an Owner (COM-05); this is flagged in the audit log.
 */
export async function endCompanyRoles(db: Db, userId: string, companyId: string) {
  const [still] = await db`SELECT 1 FROM employment_entries WHERE user_id = ${userId} AND company_id = ${companyId} AND status = 'verified'
                           AND is_current AND exit_status NOT IN ('verified','not_verified')`;
  if (still) return;
  const [m] = await db<{ role: string }[]>`SELECT role FROM company_members WHERE company_id = ${companyId} AND user_id = ${userId}`;
  if (!m) return;
  if (m.role === "owner") {
    const [o] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM company_members WHERE company_id = ${companyId} AND role = 'owner'`;
    if (o.n <= 1) {
      await audit(db, null, "company.sole_owner_left", "company", companyId, null, { userId });
      return;
    }
  }
  await db`DELETE FROM company_members WHERE company_id = ${companyId} AND user_id = ${userId}`;
  await audit(db, null, "company.member_remove_on_exit", "company", companyId, { userId, role: m.role }, null);
}
