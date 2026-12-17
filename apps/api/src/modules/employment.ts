import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CorrectionResponseSchema,
  EmploymentCreateSchema,
  EmploymentDecisionSchema,
  EmploymentResubmitSchema,
  ExitDecisionSchema,
  ExitDisputeSchema,
  ExitRecordSchema,
  ExitRequestSchema,
  LIMITS,
} from "@connect/shared";
import { audit } from "../lib/audit.js";
import { requireUser, requireVerified } from "../lib/auth.js";
import { getCompany, requireCompanyRole, requireVerifiedCompany } from "../lib/company.js";
import { endCompanyRoles, entryAuditView, getEntry, updateEntry } from "../lib/employment.js";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.js";
import { companyStaff, notify } from "../lib/notify.js";
import { assertCanAddExperience } from "../lib/profile.js";
import { doc, params, parse } from "../lib/validate.js";

const tags = ["employment"];
const CompanyEntryParams = z.object({ id: z.string().uuid(), entryId: z.string().uuid() });

export default async function employmentRoutes(app: FastifyInstance) {
  const db = app.db;

  async function ownEntry(userId: string, id: string) {
    const e = await getEntry(db, id);
    if (!e || e.user_id !== userId) throw notFound("Employment entry");
    return e;
  }
  async function companyEntry(req: any) {
    const u = requireUser(req);
    const { id, entryId } = parse(CompanyEntryParams, req.params);
    const { company } = await requireCompanyRole(db, u, id, "admin");
    requireVerifiedCompany(company);
    const e = await getEntry(db, entryId);
    if (!e || e.company_id !== id) throw notFound("Employment entry");
    if (e.user_id === u.id) throw forbidden("You cannot decide on your own employment entry");
    return { u, company, e };
  }
  const name = async (userId: string) => (await db`SELECT name FROM employee_profiles WHERE user_id = ${userId}`)[0]?.name ?? "Someone";

  // ---- Employee side --------------------------------------------------------------------------
  app.post("/me/employment", { schema: doc({ tags, summary: "Add an employment entry; it goes to the company for approval (VER-01)", body: EmploymentCreateSchema }) }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(EmploymentCreateSchema, req.body);
    await assertCanAddExperience(db, u.id);
    const c = await getCompany(db, b.companyId);
    if (c.status === "suspended") throw badRequest("This company is suspended");
    if (b.isCurrent) {
      const [dup] = await db`SELECT 1 FROM employment_entries WHERE user_id = ${u.id} AND company_id = ${b.companyId} AND is_current
                             AND status <> 'rejected' AND exit_status NOT IN ('verified','not_verified')`;
      if (dup) throw conflict("You already have a current entry at this company");
    }
    const entry = await db.begin(async (tx) => {
      const [e] = await tx`
        INSERT INTO employment_entries (user_id, company_id, title, employment_type, location, start_date, end_date, is_current)
        VALUES (${u.id}, ${b.companyId}, ${b.title}, ${b.employmentType}, ${b.location ?? null}, ${b.startDate}, ${b.isCurrent ? null : b.endDate ?? null}, ${b.isCurrent})
        RETURNING *`;
      await audit(tx, u.id, "entry.create", "employment_entry", e.id, null, entryAuditView(e));
      await notify(tx, await companyStaff(tx, c.id, "admin"), "employment_approval_requested", {
        text: `${await name(u.id)} added ${b.title} at ${c.name} and is waiting for approval.`,
        link: `/companies/${c.id}/manage?tab=approvals`, entryId: e.id, companyId: c.id,
      });
      return e;
    });
    reply.code(201);
    return { id: entry.id, status: entry.status, companyVerified: c.verification_status === "verified" };
  });

  app.put("/me/employment/:id/resubmit", { schema: doc({ tags, summary: "Edit and resubmit a rejected entry, up to 3 times (VER-05)", body: EmploymentResubmitSchema }) }, async (req) => {
    const u = requireUser(req);
    const e = await ownEntry(u.id, params(req.params));
    const b = parse(EmploymentResubmitSchema, req.body);
    if (e.status !== "rejected") throw badRequest("Only rejected entries can be resubmitted");
    if (e.resubmit_count >= LIMITS.maxResubmits) throw badRequest("This entry has been resubmitted the maximum number of times");
    await db.begin(async (tx) => {
      await updateEntry(tx, u.id, "entry.resubmit", e, {
        title: b.title, employment_type: b.employmentType, location: b.location ?? null, start_date: b.startDate,
        status: "pending", resubmit_count: e.resubmit_count + 1, requested_at: new Date(), rejection_reason: null,
        decided_at: null, decided_by: null, reminder_sent_at: null,
      });
      await notify(tx, await companyStaff(tx, e.company_id, "admin"), "employment_approval_requested", {
        text: `${await name(u.id)} resubmitted ${b.title} at ${e.company_name}.`, link: `/companies/${e.company_id}/manage?tab=approvals`, entryId: e.id,
      });
    });
    return { ok: true };
  });

  app.post("/me/employment/:id/correction", { schema: doc({ tags, summary: "Accept or decline a company's proposed correction (VER-02)", body: CorrectionResponseSchema }) }, async (req) => {
    const u = requireUser(req);
    const e = await ownEntry(u.id, params(req.params));
    const b = parse(CorrectionResponseSchema, req.body);
    if (!e.proposed_title && !e.proposed_start_date) throw badRequest("There is no correction to respond to");
    await db.begin(async (tx) => {
      if (b.accept) {
        await updateEntry(tx, u.id, "entry.correction_accepted", e, {
          title: e.proposed_title ?? e.title, start_date: e.proposed_start_date ?? e.start_date,
          proposed_title: null, proposed_start_date: null, status: "verified", verified_via: "company", decided_at: new Date(),
        });
      } else {
        // Declined: the entry stays pending and goes back to the company (D5).
        await updateEntry(tx, u.id, "entry.correction_declined", e, { proposed_title: null, proposed_start_date: null });
      }
      await notify(tx, await companyStaff(tx, e.company_id, "admin"), "employment_corrected", {
        text: `${await name(u.id)} ${b.accept ? "accepted" : "declined"} your correction to their entry.`, link: `/companies/${e.company_id}/manage?tab=approvals`, entryId: e.id,
      });
    });
    return { ok: true };
  });

  app.delete("/me/employment/:id", { schema: doc({ tags, summary: "Remove one of my employment entries" }) }, async (req) => {
    const u = requireUser(req);
    const e = await ownEntry(u.id, params(req.params));
    await db.begin(async (tx) => {
      await audit(tx, u.id, "entry.delete", "employment_entry", e.id, entryAuditView(e), null);
      await tx`DELETE FROM employment_entries WHERE id = ${e.id}`;
      await endCompanyRoles(tx, u.id, e.company_id);
    });
    return { ok: true };
  });

  app.post("/me/employment/:id/exit", { schema: doc({ tags, summary: "Request an exit with an end date (VER-03)", body: ExitRequestSchema }) }, async (req) => {
    const u = requireUser(req);
    const e = await ownEntry(u.id, params(req.params));
    const b = parse(ExitRequestSchema, req.body);
    if (!e.is_current || !["verified", "not_verified"].includes(e.status)) throw badRequest("Only a current, approved or unanswered entry can be ended");
    if (["requested", "verified", "not_verified"].includes(e.exit_status)) throw badRequest("An exit is already in progress or complete");
    if (b.endDate < e.start_date) throw badRequest("End date is before the start date");
    await db.begin(async (tx) => {
      await updateEntry(tx, u.id, "exit.request", e, {
        exit_status: "requested", exit_end_date: b.endDate, exit_requested_at: new Date(), exit_proposed_date: null, exit_reason: null,
        exit_reminder_sent_at: null, exit_recorded_by_company: false,
      });
      await notify(tx, await companyStaff(tx, e.company_id, "admin"), "exit_requested", {
        text: `${await name(u.id)} requested an exit from ${e.company_name} on ${b.endDate}.`, link: `/companies/${e.company_id}/manage?tab=approvals`, entryId: e.id,
      });
    });
    return { ok: true };
  });

  app.post("/me/employment/:id/exit-correction", { schema: doc({ tags, summary: "Accept or decline a proposed exit date", body: CorrectionResponseSchema }) }, async (req) => {
    const u = requireUser(req);
    const e = await ownEntry(u.id, params(req.params));
    const b = parse(CorrectionResponseSchema, req.body);
    if (!e.exit_proposed_date) throw badRequest("There is no proposed exit date");
    await db.begin(async (tx) => {
      if (b.accept) {
        await updateEntry(tx, u.id, "exit.correction_accepted", e, {
          exit_status: "verified", exit_end_date: e.exit_proposed_date, end_date: e.exit_proposed_date, is_current: false, exit_proposed_date: null,
        });
        await endCompanyRoles(tx, u.id, e.company_id);
      } else {
        await updateEntry(tx, u.id, "exit.correction_declined", e, { exit_proposed_date: null });
      }
      await notify(tx, await companyStaff(tx, e.company_id, "admin"), "exit_corrected", {
        text: `${await name(u.id)} ${b.accept ? "accepted" : "declined"} your proposed exit date.`, link: `/companies/${e.company_id}/manage?tab=approvals`, entryId: e.id,
      });
    });
    return { ok: true };
  });

  app.post("/me/employment/:id/exit-dispute", { schema: doc({ tags, summary: "Dispute an exit recorded by the company, within 14 days (VER-03)", body: ExitDisputeSchema }) }, async (req) => {
    const u = requireUser(req);
    const e = await ownEntry(u.id, params(req.params));
    const b = parse(ExitDisputeSchema, req.body);
    if (!e.exit_recorded_by_company || e.exit_status !== "verified") throw badRequest("Only an exit recorded by the company can be disputed");
    const ageDays = (Date.now() - new Date(e.exit_requested_at).getTime()) / 864e5;
    if (ageDays > LIMITS.exitDisputeDays) throw badRequest(`Exits can only be disputed within ${LIMITS.exitDisputeDays} days`);
    await db.begin(async (tx) => {
      await updateEntry(tx, u.id, "exit.dispute", e, { exit_status: "disputed", exit_reason: b.reason });
      await notify(tx, await companyStaff(tx, e.company_id, "admin"), "exit_requested", {
        text: `${await name(u.id)} disputed the exit you recorded: "${b.reason}"`, link: `/companies/${e.company_id}/manage?tab=approvals`, entryId: e.id,
      });
    });
    return { ok: true };
  });

  // ---- Company side ---------------------------------------------------------------------------
  app.get("/companies/:id/employment", { schema: doc({ tags, summary: "Approval queue: pending, unanswered, exits and disputes (Admin+)" }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    await requireCompanyRole(db, u, id, "admin");
    const q = parse(z.object({ view: z.enum(["queue", "verified", "all"]).default("queue") }), req.query);
    const rows = await db`
      SELECT e.*, p.name AS person_name, p.headline FROM employment_entries e JOIN employee_profiles p ON p.user_id = e.user_id
      WHERE e.company_id = ${id}
      ${q.view === "queue" ? db`AND (e.status IN ('pending','not_verified') OR e.exit_status IN ('requested','not_verified','disputed'))`
        : q.view === "verified" ? db`AND e.status = 'verified'` : db``}
      ORDER BY e.requested_at ASC`;
    return rows.map((e) => ({
      id: e.id, userId: e.user_id, name: e.person_name, headline: e.headline, isSelf: e.user_id === u.id,
      title: e.title, employmentType: e.employment_type, location: e.location, startDate: e.start_date, endDate: e.end_date, isCurrent: e.is_current,
      status: e.status, requestedAt: e.requested_at, proposedTitle: e.proposed_title, proposedStartDate: e.proposed_start_date,
      exitStatus: e.exit_status, exitEndDate: e.exit_end_date, exitRequestedAt: e.exit_requested_at, exitProposedDate: e.exit_proposed_date,
      exitReason: e.exit_reason, exitRecordedByCompany: e.exit_recorded_by_company, resubmitCount: e.resubmit_count,
    }));
  });

  app.post("/companies/:id/employment/:entryId/decision", { schema: doc({ tags, summary: "Approve, reject with reason, or propose a correction (VER-02)", body: EmploymentDecisionSchema }) }, async (req) => {
    const { u, company, e } = await companyEntry(req);
    const b = parse(EmploymentDecisionSchema, req.body);
    // VER-04: an unanswered (not_verified) entry can still be approved later.
    if (!["pending", "not_verified"].includes(e.status)) throw badRequest("This entry is not waiting for a decision");
    await db.begin(async (tx) => {
      if (b.action === "approve") {
        await updateEntry(tx, u.id, "entry.approve", e, {
          status: "verified", verified_via: "company", decided_at: new Date(), decided_by: u.id, proposed_title: null, proposed_start_date: null,
        });
        await notify(tx, [e.user_id], "employment_approved", {
          text: `Congratulations! ${company.name} verified your role as ${e.title}. It now shows as verified on your profile.`, link: `/me`, entryId: e.id, celebrate: "role_verified",
        });
      } else if (b.action === "reject") {
        await updateEntry(tx, u.id, "entry.reject", e, { status: "rejected", rejection_reason: b.reason, decided_at: new Date(), decided_by: u.id });
        await notify(tx, [e.user_id], "employment_rejected", {
          text: `${company.name} did not approve your entry: ${b.reason}. You can edit and resubmit it.`, link: `/me`, entryId: e.id,
        });
      } else {
        await updateEntry(tx, u.id, "entry.propose_correction", e, { proposed_title: b.title ?? null, proposed_start_date: b.startDate ?? null, decided_by: u.id });
        await notify(tx, [e.user_id], "employment_corrected", {
          text: `${company.name} proposed a correction to your entry${b.title ? `: title "${b.title}"` : ""}${b.startDate ? ` start date ${b.startDate}` : ""}.`, link: `/me`, entryId: e.id,
        });
      }
    });
    return { ok: true };
  });

  app.post("/companies/:id/employment/:entryId/exit-decision", { schema: doc({ tags, summary: "Approve, reject or correct an exit; or resolve a dispute (VER-03)", body: ExitDecisionSchema }) }, async (req) => {
    const { u, company, e } = await companyEntry(req);
    const b = parse(ExitDecisionSchema, req.body);
    if (!["requested", "not_verified", "disputed"].includes(e.exit_status)) throw badRequest("There is no exit waiting for a decision");
    await db.begin(async (tx) => {
      if (b.action === "approve") {
        await updateEntry(tx, u.id, "exit.approve", e, { exit_status: "verified", end_date: e.exit_end_date, is_current: false, exit_proposed_date: null });
        await endCompanyRoles(tx, e.user_id, e.company_id);
        await notify(tx, [e.user_id], "exit_approved", { text: `${company.name} verified your exit on ${e.exit_end_date}.`, link: `/me`, entryId: e.id });
      } else if (b.action === "reject") {
        // Rejecting a requested exit keeps the person current. For a disputed company-recorded exit it withdraws that exit.
        await updateEntry(tx, u.id, e.exit_status === "disputed" ? "exit.withdraw_recorded" : "exit.reject", e, {
          exit_status: "rejected", exit_reason: b.reason, is_current: true, end_date: null, exit_proposed_date: null,
        });
        await notify(tx, [e.user_id], "exit_rejected", { text: `${company.name} did not approve the exit: ${b.reason}`, link: `/me`, entryId: e.id });
      } else {
        await updateEntry(tx, u.id, "exit.propose_date", e, { exit_proposed_date: b.endDate });
        await notify(tx, [e.user_id], "exit_corrected", { text: `${company.name} proposed ${b.endDate} as your exit date.`, link: `/me`, entryId: e.id });
      }
    });
    return { ok: true };
  });

  app.post("/companies/:id/employment/:entryId/record-exit", { schema: doc({ tags, summary: "Record an employee's exit; they can dispute it for 14 days (VER-03)", body: ExitRecordSchema }) }, async (req) => {
    const { u, company, e } = await companyEntry(req);
    const b = parse(ExitRecordSchema, req.body);
    if (!e.is_current || e.status !== "verified") throw badRequest("Only verified current employees can have an exit recorded");
    await db.begin(async (tx) => {
      await updateEntry(tx, u.id, "exit.record", e, {
        exit_status: "verified", exit_end_date: b.endDate, end_date: b.endDate, is_current: false,
        exit_recorded_by_company: true, exit_requested_at: new Date(), exit_proposed_date: null,
      });
      await endCompanyRoles(tx, e.user_id, e.company_id);
      await notify(tx, [e.user_id], "exit_recorded", {
        text: `${company.name} recorded your exit on ${b.endDate}. If this is wrong you can dispute it within ${LIMITS.exitDisputeDays} days.`, link: `/me`, entryId: e.id,
      });
    });
    return { ok: true };
  });

  app.get("/companies/:id/employment/:entryId/audit", { schema: doc({ tags, summary: "Audit trail for an entry (VER-07)" }) }, async (req) => {
    const u = requireUser(req);
    const { id, entryId } = parse(CompanyEntryParams, req.params);
    const e = await getEntry(db, entryId);
    if (!e || e.company_id !== id) throw notFound("Employment entry");
    if (e.user_id !== u.id) await requireCompanyRole(db, u, id, "admin");
    return db`SELECT action, actor_id AS "actorId", before, after, at FROM audit_log WHERE target_type = 'employment_entry' AND target_id = ${entryId} ORDER BY at`;
  });
}
