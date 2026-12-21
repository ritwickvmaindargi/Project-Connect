import { COMPANY_ROLE_RANK, type CompanyRole } from "@connect/shared";
import type { Db } from "../db/index.js";
import type { AuthUser } from "./auth.js";
import { forbidden, notFound } from "./errors.js";

export interface CompanyRow {
  id: string;
  name: string;
  type: "company" | "agency";
  industry: string;
  size_band: string;
  website: string;
  domain: string;
  hq_location_id: number | null;
  about: string | null;
  logo_url: string | null;
  verification_status: "unverified" | "under_review" | "verified" | "rejected";
  domain_verified_at: Date | null;
  verified_at: Date | null;
  status: "active" | "suspended";
  created_by: string;
  created_at: Date;
}

export async function getCompany(db: Db, id: string): Promise<CompanyRow> {
  const [c] = await db<CompanyRow[]>`SELECT * FROM companies WHERE id = ${id}`;
  if (!c) throw notFound("Company");
  return c;
}

export async function memberRole(db: Db, companyId: string, userId: string): Promise<CompanyRole | null> {
  const [m] = await db<{ role: CompanyRole }[]>`SELECT role FROM company_members WHERE company_id = ${companyId} AND user_id = ${userId}`;
  return m?.role ?? null;
}

/**
 * Checks the caller holds at least `min` in the company (owner > admin > recruiter; content editors have no
 * hiring or member powers). Platform admins are not implicitly company members.
 */
export async function requireCompanyRole(db: Db, user: AuthUser, companyId: string, min: "owner" | "admin" | "recruiter") {
  const company = await getCompany(db, companyId);
  const role = await memberRole(db, companyId, user.id);
  if (!role || role === "content_editor" || COMPANY_ROLE_RANK[role] < COMPANY_ROLE_RANK[min]) throw forbidden();
  if (company.status === "suspended") throw forbidden("This company is suspended");
  return { company, role };
}

/** COM-03: unverified companies cannot approve employment, publish jobs, or post. */
export function requireVerifiedCompany(c: CompanyRow) {
  if (c.verification_status !== "verified") throw forbidden("The company must be verified first");
}
