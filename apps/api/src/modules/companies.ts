import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CompanyCreateSchema,
  CompanyPolicySchema,
  CompanyUpdateSchema,
  MemberRoleSchema,
  TransferOwnershipSchema,
  WorkEmailConfirmSchema,
  WorkEmailStartSchema,
} from "@connect/shared";
import type { Db } from "../db/index.js";
import { audit } from "../lib/audit.js";
import { requireUser, requireVerified } from "../lib/auth.js";
import { assertCompanyDomain, assertWebsiteOnDomain } from "../lib/company-domain.js";
import { getCompany, memberRole, requireCompanyRole } from "../lib/company.js";
import { newCode, sha256 } from "../lib/crypto.js";
import { badRequest, conflict, forbidden, HttpError, notFound } from "../lib/errors.js";
import { sendEmail } from "../lib/mailer.js";
import { companyStaff, notify } from "../lib/notify.js";
import { assertCanAddExperience } from "../lib/profile.js";
import { publicReplyScore, replyScores } from "../lib/reply-score.js";
import { doc, params, parse } from "../lib/validate.js";

const tags = ["companies"];

export function companyView(c: any) {
  return {
    id: c.id,
    name: c.name,
    type: c.type,
    industry: c.industry,
    sizeBand: c.size_band,
    website: c.website,
    domain: c.domain,
    hqLocation: c.hq_location_id ? { id: c.hq_location_id, name: c.hq_name ?? null } : null,
    about: c.about,
    logoUrl: c.logo_url,
    verificationStatus: c.verification_status,
    verified: c.verification_status === "verified",
    verifiedAt: c.verified_at,
    suspended: c.status === "suspended",
    createdAt: c.created_at,
  };
}

function policyView(p: any) {
  if (!p) return null;
  return {
    noticePeriodDays: p.notice_period_days,
    buyoutAllowed: p.buyout_allowed,
    workMode: p.work_mode,
    probationMonths: p.probation_months,
    relocationSupport: p.relocation_support,
    defaultVisaSponsorship: p.default_visa_sponsorship,
    defaultHiringForeigners: p.default_hiring_foreigners,
  };
}

/** Company-authority rule: a role needs a verified current entry at the company and a proven work email on its domain. */
export async function roleEligibility(db: Db, companyId: string, userId: string) {
  const [r] = await db<{ entry: boolean; email: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM employment_entries WHERE user_id = ${userId} AND company_id = ${companyId}
                   AND status = 'verified' AND is_current AND exit_status NOT IN ('verified','not_verified')) AS entry,
           EXISTS (SELECT 1 FROM work_emails WHERE user_id = ${userId} AND company_id = ${companyId}) AS email`;
  return { verifiedEntry: r.entry, workEmail: r.email, eligible: r.entry && r.email };
}

const UserIdParam = z.object({ id: z.string().uuid(), userId: z.string().uuid() });

export default async function companyRoutes(app: FastifyInstance) {
  const db = app.db;

  app.post("/companies", { schema: doc({ tags, summary: "Create a company profile; the creator becomes Owner (COM-01, COM-04)", body: CompanyCreateSchema }) }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(CompanyCreateSchema, req.body);
    assertCompanyDomain(b.domain);
    assertWebsiteOnDomain(b.website, b.domain);
    await assertCanAddExperience(db, u.id); // creating a company also adds your employment there
    const [existing] = await db`SELECT id, name FROM companies WHERE domain = ${b.domain}`;
    if (existing) {
      throw conflict(`${existing.name} already has a profile for ${b.domain}. Add your employment there to join it.`, { existingCompanyId: existing.id });
    }
    const id = await db.begin(async (tx) => {
      const [c] = await tx<{ id: string }[]>`
        INSERT INTO companies (name, type, industry, size_band, website, domain, hq_location_id, about, created_by)
        VALUES (${b.name}, ${b.type}, ${b.industry}, ${b.sizeBand}, ${b.website}, ${b.domain}, ${b.hqLocationId ?? null}, ${b.about ?? null}, ${u.id})
        RETURNING id`;
      await tx`INSERT INTO company_members (company_id, user_id, role, added_by) VALUES (${c.id}, ${u.id}, 'owner', ${u.id})`;
      await tx`INSERT INTO company_policies (company_id) VALUES (${c.id})`;
      const [e] = await tx<{ id: string }[]>`
        INSERT INTO employment_entries (user_id, company_id, title, employment_type, start_date, is_current)
        VALUES (${u.id}, ${c.id}, ${b.yourTitle}, ${b.yourEmploymentType}, ${b.yourStartDate}, true) RETURNING id`;
      await audit(tx, u.id, "company.create", "company", c.id, null, b);
      await audit(tx, u.id, "entry.create", "employment_entry", e.id, null, { title: b.yourTitle, startDate: b.yourStartDate, viaCompanyCreation: true });
      return c.id;
    });
    reply.code(201);
    return { id };
  });

  app.get("/companies/:id", { schema: doc({ tags, summary: "Company profile with policies (public)", auth: false }) }, async (req) => {
    const id = params(req.params);
    const [c] = await db`SELECT c.*, l.name AS hq_name FROM companies c LEFT JOIN locations l ON l.id = c.hq_location_id WHERE c.id = ${id}`;
    if (!c) throw notFound("Company");
    const viewerRole = req.user ? await memberRole(db, id, req.user.id) : null;
    if (c.status === "suspended" && !viewerRole && req.user?.platformRole === "user") throw notFound("Company");
    const [pol] = await db`SELECT * FROM company_policies WHERE company_id = ${id}`;
    const [counts] = await db<{ followers: number; employees: number; open_jobs: number }[]>`
      SELECT (SELECT count(*)::int FROM follows f JOIN users fu ON fu.id = f.follower_user_id WHERE f.target_type = 'company' AND f.target_id = ${id} AND fu.platform_role = 'user') AS followers,
             (SELECT count(DISTINCT user_id)::int FROM employment_entries WHERE company_id = ${id} AND status = 'verified' AND is_current AND exit_status NOT IN ('verified','not_verified')) AS employees,
             (SELECT count(*)::int FROM jobs WHERE company_id = ${id} AND status = 'open') AS open_jobs`;
    // Reply score (RP1-RP7). The platform's own page has none: its jobs are applied for on the employers' sites.
    const reply = c.is_platform ? undefined : (await replyScores(db, [id])).get(id);
    const hiringTeam = !!viewerRole && viewerRole !== "content_editor";
    let viewerFollows = false;
    if (req.user) [viewerFollows] = (await db`SELECT 1 FROM follows WHERE follower_user_id = ${req.user.id} AND target_type = 'company' AND target_id = ${id}`).map(() => true);
    return { ...companyView(c), policies: policyView(pol), followers: counts.followers, verifiedEmployees: counts.employees, openJobs: counts.open_jobs,
      replyScore: publicReplyScore(reply),
      replyScoreDetail: reply && hiringTeam ? { counted: reply.counted, answered: reply.answered, waiting: reply.waiting, overdue: reply.overdue } : null,
      // GS8: search engines list verified companies, not the platform's own row.
      googleListed: c.verification_status === "verified" && c.status === "active" && !c.is_platform,
      viewerRole, viewerFollows: !!viewerFollows };
  });

  app.patch("/companies/:id", { schema: doc({ tags, summary: "Edit company profile (Admin+). Unverified companies can edit too (COM-03)", body: CompanyUpdateSchema }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const { company } = await requireCompanyRole(db, u, id, "admin");
    const b = parse(CompanyUpdateSchema, req.body);
    if (b.website !== undefined && b.website !== company.website) assertWebsiteOnDomain(b.website, company.domain);
    const map: Record<string, string> = { name: "name", industry: "industry", sizeBand: "size_band", website: "website", hqLocationId: "hq_location_id", about: "about" };
    const fields: Record<string, unknown> = {};
    for (const [k, col] of Object.entries(map)) if ((b as any)[k] !== undefined) fields[col] = (b as any)[k];
    if (Object.keys(fields).length) {
      await db`UPDATE companies SET ${db(fields as any)} WHERE id = ${id}`;
      await audit(db, u.id, "company.update", "company", id, { name: company.name }, fields);
    }
    return { ok: true };
  });

  app.get("/companies/:id/policies", { schema: doc({ tags, summary: "Company policies (COM-06)", auth: false }) }, async (req) => {
    const [p] = await db`SELECT * FROM company_policies WHERE company_id = ${params(req.params)}`;
    if (!p) throw notFound("Company");
    return policyView(p);
  });

  app.put("/companies/:id/policies", { schema: doc({ tags, summary: "Set company policies (Admin+, COM-06)", body: CompanyPolicySchema }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    await requireCompanyRole(db, u, id, "admin");
    const b = parse(CompanyPolicySchema, req.body);
    const [before] = await db`SELECT * FROM company_policies WHERE company_id = ${id}`;
    await db`UPDATE company_policies SET notice_period_days = ${b.noticePeriodDays}, buyout_allowed = ${b.buyoutAllowed}, work_mode = ${b.workMode},
      probation_months = ${b.probationMonths}, relocation_support = ${b.relocationSupport}, default_visa_sponsorship = ${b.defaultVisaSponsorship},
      default_hiring_foreigners = ${b.defaultHiringForeigners}, updated_at = now() WHERE company_id = ${id}`;
    await audit(db, u.id, "company.policies", "company", id, policyView(before), b);
    return { ok: true };
  });

  // Work-email proof (COM-02 and role eligibility). For the Owner of an unverified company this verifies the domain.
  app.post("/companies/:id/work-email/start", {
    schema: doc({ tags, summary: "Send a 6-digit code to a work email on the company domain", body: WorkEmailStartSchema }),
    config: { rateLimit: { max: 5, timeWindow: "10 minutes" } },
  }, async (req) => {
    const u = requireVerified(req);
    const id = params(req.params);
    const c = await getCompany(db, id);
    const b = parse(WorkEmailStartSchema, req.body);
    assertCompanyDomain(c.domain, "workEmail");
    if (b.workEmail.split("@")[1] !== c.domain) throw badRequest(`Use an email address ending in @${c.domain}`);
    const [usedByOther] = await db`SELECT 1 FROM work_emails WHERE company_id = ${id} AND email = ${b.workEmail} AND user_id <> ${u.id}`;
    if (usedByOther) throw conflict("This work email is already linked to another account");
    const code = newCode();
    await db`UPDATE one_time_codes SET used_at = now() WHERE user_id = ${u.id} AND purpose = 'work_email' AND company_id = ${id} AND used_at IS NULL`;
    await db`INSERT INTO one_time_codes (user_id, purpose, code_hash, email, company_id, expires_at)
             VALUES (${u.id}, 'work_email', ${sha256(code)}, ${b.workEmail}, ${id}, now() + interval '30 minutes')`;
    await sendEmail(db, b.workEmail, `Your ${c.name} verification code`, `Your code is ${code}. It expires in 30 minutes.`);
    return { ok: true };
  });

  app.post("/companies/:id/work-email/confirm", { schema: doc({ tags, summary: "Confirm the work-email code", body: WorkEmailConfirmSchema }) }, async (req) => {
    const u = requireVerified(req);
    const id = params(req.params);
    const b = parse(WorkEmailConfirmSchema, req.body);
    assertCompanyDomain((await getCompany(db, id)).domain, "code"); // a code sent before the rule cannot verify either
    const [code] = await db<{ id: string; code_hash: string; email: string; attempts: number }[]>`
      SELECT id, code_hash, email, attempts FROM one_time_codes
      WHERE user_id = ${u.id} AND purpose = 'work_email' AND company_id = ${id} AND used_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC LIMIT 1`;
    if (!code) throw badRequest("No active code. Request a new one.");
    if (code.attempts >= 5) throw new HttpError(429, "too_many_attempts", "Too many attempts. Request a new code.");
    if (code.code_hash !== sha256(b.code)) {
      await db`UPDATE one_time_codes SET attempts = attempts + 1 WHERE id = ${code.id}`;
      throw badRequest("That code is not correct");
    }
    const result = await db.begin(async (tx) => {
      await tx`UPDATE one_time_codes SET used_at = now() WHERE id = ${code.id}`;
      await tx`INSERT INTO work_emails (user_id, company_id, email) VALUES (${u.id}, ${id}, ${code.email})
               ON CONFLICT (user_id, company_id) DO UPDATE SET email = EXCLUDED.email, verified_at = now()`;
      const [c] = await tx`SELECT * FROM companies WHERE id = ${id} FOR UPDATE`;
      const role = await memberRole(tx, id, u.id);
      let companyStatus = c.verification_status;
      if (role === "owner" && !c.domain_verified_at) {
        // COM-02: domain proven. Agencies are verified the same way, with no manual review (A3, 17 Dec).
        companyStatus = "verified";
        await tx`UPDATE companies SET domain_verified_at = now(), verification_status = ${companyStatus},
                 verified_at = ${companyStatus === "verified" ? new Date() : null} WHERE id = ${id}`;
        await audit(tx, u.id, "company.domain_verified", "company", id, { verificationStatus: c.verification_status }, { verificationStatus: companyStatus });
        // The founding Owner's own entry is verified by the work-email proof (see docs/DECISIONS.md D3).
        const entries = await tx`UPDATE employment_entries SET status = 'verified', verified_via = 'work_email', decided_at = now(), decided_by = ${u.id}, updated_at = now()
                 WHERE user_id = ${u.id} AND company_id = ${id} AND status IN ('pending','not_verified') AND is_current RETURNING id`;
        for (const e of entries) await audit(tx, u.id, "entry.verified_by_work_email", "employment_entry", e.id, { status: "pending" }, { status: "verified" });
        if (companyStatus === "verified") {
          await notify(tx, await companyStaff(tx, id, "admin"), "company_verified", { text: `${c.name} is now verified.`, link: `/companies/${id}`, companyId: id });
        }
      }
      return { companyStatus };
    });
    return { ok: true, verificationStatus: result.companyStatus };
  });

  app.get("/companies/:id/members", { schema: doc({ tags, summary: "List members and roles (Admin+)" }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    await requireCompanyRole(db, u, id, "admin");
    const rows = await db`
      SELECT m.user_id, m.role, m.created_at, p.name, p.headline, w.email AS work_email
      FROM company_members m JOIN employee_profiles p ON p.user_id = m.user_id
      LEFT JOIN work_emails w ON w.user_id = m.user_id AND w.company_id = m.company_id
      WHERE m.company_id = ${id} ORDER BY m.role, p.name`;
    const eligible = await db`
      SELECT DISTINCT p.user_id, p.name, p.headline, e.title, (w.user_id IS NOT NULL) AS has_work_email
      FROM employment_entries e JOIN employee_profiles p ON p.user_id = e.user_id JOIN users u ON u.id = e.user_id AND u.platform_role = 'user'
      LEFT JOIN work_emails w ON w.user_id = e.user_id AND w.company_id = e.company_id
      WHERE e.company_id = ${id} AND e.status = 'verified' AND e.is_current AND e.exit_status NOT IN ('verified','not_verified')
        AND NOT EXISTS (SELECT 1 FROM company_members m WHERE m.company_id = ${id} AND m.user_id = e.user_id)
      ORDER BY p.name`;
    return {
      members: rows.map((r) => ({ userId: r.user_id, name: r.name, headline: r.headline, role: r.role, workEmail: r.work_email, since: r.created_at })),
      // Verified current employees without a role. Those without a work email must confirm one before a role can be granted.
      verifiedEmployees: eligible.map((r) => ({ userId: r.user_id, name: r.name, headline: r.headline, title: r.title, hasWorkEmail: r.has_work_email })),
    };
  });

  app.put("/companies/:id/members", { schema: doc({ tags, summary: "Grant or change a member role (COM-05)", body: MemberRoleSchema }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const { company, role: myRole } = await requireCompanyRole(db, u, id, "admin");
    const b = parse(MemberRoleSchema, req.body);
    if (b.role === "owner") throw badRequest("Use ownership transfer to make someone an Owner");
    const current = await memberRole(db, id, b.userId);
    if (current === "owner") throw forbidden("Owners can only be changed by transferring ownership");
    if (current === "admin" && myRole !== "owner") throw forbidden("Only an Owner can change an Admin");
    const elig = await roleEligibility(db, id, b.userId);
    if (!elig.eligible) {
      throw new HttpError(422, "not_eligible", "This person needs a verified current employment entry and a confirmed work email at this company", elig);
    }
    await db.begin(async (tx) => {
      await tx`INSERT INTO company_members (company_id, user_id, role, added_by) VALUES (${id}, ${b.userId}, ${b.role}, ${u.id})
               ON CONFLICT (company_id, user_id) DO UPDATE SET role = EXCLUDED.role, added_by = EXCLUDED.added_by`;
      await audit(tx, u.id, "company.member_role", "company", id, { userId: b.userId, role: current }, { userId: b.userId, role: b.role });
      await notify(tx, [b.userId], "company_role_granted", { text: `You are now ${b.role.replace("_", " ")} at ${company.name}.`, link: `/companies/${id}/manage`, companyId: id });
    });
    return { ok: true };
  });

  app.delete("/companies/:id/members/:userId", { schema: doc({ tags, summary: "Remove a member, or leave the company" }) }, async (req) => {
    const u = requireUser(req);
    const { id, userId } = parse(UserIdParam, req.params);
    const target = await memberRole(db, id, userId);
    if (!target) throw notFound("Member");
    if (userId !== u.id) {
      const { role: myRole } = await requireCompanyRole(db, u, id, "admin");
      if (target === "owner" || (target === "admin" && myRole !== "owner")) throw forbidden();
    }
    if (target === "owner") {
      const [o] = await db<{ n: number }[]>`SELECT count(*)::int AS n FROM company_members WHERE company_id = ${id} AND role = 'owner'`;
      if (o.n <= 1) throw conflict("A company must always have an Owner. Transfer ownership first.");
    }
    await db`DELETE FROM company_members WHERE company_id = ${id} AND user_id = ${userId}`;
    await audit(db, u.id, "company.member_remove", "company", id, { userId, role: target }, null);
    return { ok: true };
  });

  app.post("/companies/:id/transfer-ownership", { schema: doc({ tags, summary: "Transfer ownership; the current Owner becomes Admin (COM-05)", body: TransferOwnershipSchema }) }, async (req) => {
    const u = requireUser(req);
    const id = params(req.params);
    const { company } = await requireCompanyRole(db, u, id, "owner");
    const b = parse(TransferOwnershipSchema, req.body);
    if (b.userId === u.id) throw badRequest("You are already an Owner");
    const elig = await roleEligibility(db, id, b.userId);
    if (!elig.eligible) throw new HttpError(422, "not_eligible", "The new Owner needs a verified current employment entry and a confirmed work email here", elig);
    await db.begin(async (tx) => {
      await tx`INSERT INTO company_members (company_id, user_id, role, added_by) VALUES (${id}, ${b.userId}, 'owner', ${u.id})
               ON CONFLICT (company_id, user_id) DO UPDATE SET role = 'owner'`;
      await tx`UPDATE company_members SET role = 'admin' WHERE company_id = ${id} AND user_id = ${u.id}`;
      await audit(tx, u.id, "company.transfer_ownership", "company", id, { owner: u.id }, { owner: b.userId });
      await notify(tx, [b.userId], "company_role_granted", { text: `You are now an Owner of ${company.name}.`, link: `/companies/${id}/manage`, companyId: id });
    });
    return { ok: true };
  });

  app.get("/me/work-emails", { schema: doc({ tags, summary: "Work emails I have confirmed" }) }, async (req) => {
    const u = requireUser(req);
    return db`SELECT company_id AS "companyId", email, verified_at AS "verifiedAt" FROM work_emails WHERE user_id = ${u.id}`;
  });
}
