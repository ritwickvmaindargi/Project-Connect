import freeDomains from "free-email-domains";
import type { Sql } from "../db/index.js";
import { entryAuditView } from "./employment.js";
import { audit } from "./audit.js";
import { badRequest } from "./errors.js";
import { companyStaff, notify } from "./notify.js";

/**
 * A company is verified by an email at its own domain, so that domain must belong to the company (29 Dec, Ritwick;
 * DECISIONS SF3-SF6). The list holds free and throwaway mail providers; the extras are ones it misses.
 */
const PUBLIC_MAIL = new Set([
  ...freeDomains,
  "zohomail.in", "hey.com", "vsnl.com", "vsnl.net", "bsnl.in", "bsnl.co.in", "mtnl.net.in", "dataone.in", "airtelmail.in",
]);

/** True for gmail.com and the like, and for anything under such a domain. */
export function isPublicMailDomain(domain: string): boolean {
  const parts = domain.toLowerCase().split(".");
  return parts.some((_, i) => i < parts.length - 1 && PUBLIC_MAIL.has(parts.slice(i).join(".")));
}

const PUBLIC_MAIL_TEXT = "Use your company's own email domain, such as yourcompany.com. Free email services like Gmail, Yahoo and Outlook cannot verify a company.";

export function assertCompanyDomain(domain: string, field = "domain") {
  if (isPublicMailDomain(domain)) throw badRequest(PUBLIC_MAIL_TEXT, [{ field, message: PUBLIC_MAIL_TEXT }]);
}

/** The website must be on the email domain, so nobody shows a well-known company's site beside their own domain. */
export function assertWebsiteOnDomain(website: string, domain: string) {
  const host = new URL(website).hostname.toLowerCase().replace(/^www\./, "");
  if (host === domain || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`)) return;
  const message = `The website must be on the company's email domain (${domain})`;
  throw badRequest(message, [{ field: "website", message }]);
}

/**
 * Takes verification away from companies that got it with a free email address before this rule. Runs on every API
 * start and changes nothing once done. The page stays; the jobs people verified there become "Not verified by company".
 */
export async function unverifyPublicMailCompanies(sql: Sql): Promise<string[]> {
  const verified = await sql<{ id: string; name: string; domain: string }[]>`
    SELECT id, name, domain FROM companies WHERE verification_status = 'verified' AND NOT is_platform`;
  const wrong = verified.filter((c) => isPublicMailDomain(c.domain));
  for (const c of wrong) {
    await sql.begin(async (tx) => {
      await tx`UPDATE companies SET verification_status = 'unverified', verified_at = NULL, domain_verified_at = NULL WHERE id = ${c.id}`;
      await audit(tx, null, "company.unverified_public_mail", "company", c.id, { verificationStatus: "verified" }, { verificationStatus: "unverified", domain: c.domain });
      const entries = await tx`SELECT * FROM employment_entries WHERE company_id = ${c.id} AND status = 'verified'`;
      for (const e of entries) {
        const [after] = await tx`UPDATE employment_entries SET status = 'not_verified', verified_via = NULL, updated_at = now() WHERE id = ${e.id} RETURNING *`;
        await audit(tx, null, "entry.unverified_public_mail", "employment_entry", e.id, entryAuditView(e), entryAuditView(after));
      }
      await notify(tx, await companyStaff(tx, c.id, "admin"), "moderation_outcome", {
        text: `${c.name} is no longer verified, because ${c.domain} is a free email service. Create the company profile again with the company's own email domain.`, link: `/companies/${c.id}`,
      });
    });
  }
  return wrong.map((c) => c.id);
}
