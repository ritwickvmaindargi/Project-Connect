import type { FastifyInstance } from "fastify";
import { CV_TYPES, ImportApplySchema, LIMITS, OutsideEmploymentMoveSchema, OutsideEmploymentSchema } from "@connect/shared";
import { requireUser, requireVerified } from "../lib/auth.js";
import { getCompany } from "../lib/company.js";
import { isCvType, readCv } from "../lib/cv-import.js";
import { addEntry } from "../lib/employment.js";
import { badRequest, notFound } from "../lib/errors.js";
import { assertCanAddExperience } from "../lib/profile.js";
import { doc, params, parse } from "../lib/validate.js";

const tags = ["import"];

/**
 * 21 Dec (Ritwick): sign up with a CV or a LinkedIn profile PDF, and work history at companies that are not on
 * Cohort yet ("Pending verification"). DECISIONS CV1-CV12.
 */
export default async function cvImportRoutes(app: FastifyInstance) {
  const db = app.db;
  for (const t of CV_TYPES) app.addContentTypeParser(t, { parseAs: "buffer", bodyLimit: LIMITS.cvMaxBytes + 1024 }, (_req, body, done) => done(null, body));

  // Open to visitors so the sign-up page can fill in the form from a CV. The file is read and dropped (CV3).
  app.post(
    "/import/cv",
    {
      schema: doc({ tags, summary: "Read a CV or LinkedIn profile PDF (PDF or .docx, up to 5 MB) and return a draft profile to review. The file is not stored.", auth: false }),
      bodyLimit: LIMITS.cvMaxBytes + 1024,
      config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
    },
    async (req) => {
      const type = req.headers["content-type"];
      if (!isCvType(type) || !Buffer.isBuffer(req.body) || !req.body.length) throw badRequest("Upload your CV as a PDF or Word (.docx) file");
      return readCv(db, req.body, type!);
    },
  );

  app.post("/me/import", { schema: doc({ tags, summary: "Add the reviewed parts of a CV or LinkedIn PDF to my profile. Work history goes in as Pending verification.", body: ImportApplySchema }) }, async (req) => {
    const u = requireUser(req);
    const b = parse(ImportApplySchema, req.body);
    if (b.experience.length) await assertCanAddExperience(db, u.id);
    if (b.certifications.some((c) => c.expiresOn && c.expiresOn < c.issuedOn)) throw badRequest("A certification expires before it was issued");
    return db.begin(async (tx) => {
      const added = { experience: 0, education: 0, certifications: 0, skills: 0 };
      const set: Record<string, unknown> = {};
      if (b.headline) set.headline = b.headline;
      if (b.summary) set.summary = b.summary;
      if (b.phone) set.phone = b.phone;
      if (b.locationId) {
        const [l] = await tx`SELECT 1 FROM locations WHERE id = ${b.locationId} AND active`;
        if (l) set.location_id = b.locationId;
      }
      if (Object.keys(set).length) await tx`UPDATE employee_profiles SET ${tx(set as any)}, updated_at = now() WHERE user_id = ${u.id}`;

      for (const j of b.experience) {
        const r = await tx`
          INSERT INTO outside_employment (user_id, company_name, title, employment_type, location, start_date, end_date, is_current, source)
          SELECT ${u.id}, ${j.companyName}, ${j.title}, ${j.employmentType}, ${j.location ?? null}, ${j.startDate}, ${j.isCurrent ? null : j.endDate ?? null}, ${j.isCurrent}, ${b.source}
          WHERE NOT EXISTS (SELECT 1 FROM outside_employment WHERE user_id = ${u.id} AND lower(company_name) = lower(${j.companyName})
                            AND lower(title) = lower(${j.title}) AND start_date = ${j.startDate})`;
        added.experience += r.count;
      }
      for (const e of b.education) {
        const r = await tx`
          INSERT INTO education (user_id, institution, degree, field, start_year, end_year)
          SELECT ${u.id}, ${e.institution}, ${e.degree}, ${e.field ?? null}, ${e.startYear}, ${e.endYear ?? null}
          WHERE NOT EXISTS (SELECT 1 FROM education WHERE user_id = ${u.id} AND lower(institution) = lower(${e.institution})
                            AND lower(degree) = lower(${e.degree}) AND start_year = ${e.startYear})`;
        added.education += r.count;
      }
      // Imported certifications are not posted to the feed one by one (CV7); adding one by hand still is.
      for (const c of b.certifications) {
        let catalogId = c.catalogId ?? null;
        if (catalogId) {
          const [cat] = await tx`SELECT id FROM cert_catalog WHERE id = ${catalogId} AND active`;
          if (!cat) catalogId = null;
        }
        const r = await tx`
          INSERT INTO certifications (user_id, catalog_id, name, issuer, issued_on, expires_on)
          SELECT ${u.id}, ${catalogId}, ${c.name}, ${c.issuer}, ${c.issuedOn}, ${c.expiresOn ?? null}
          WHERE NOT EXISTS (SELECT 1 FROM certifications WHERE user_id = ${u.id} AND lower(name) = lower(${c.name}))`;
        added.certifications += r.count;
      }
      if (b.skillIds.length) {
        const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM profile_skills WHERE user_id = ${u.id}`;
        const room = Math.max(0, LIMITS.skillsMax - n);
        const ids = b.skillIds.slice(0, room);
        if (ids.length) {
          const r = await tx`INSERT INTO profile_skills (user_id, skill_id) SELECT ${u.id}, id FROM skills WHERE id = ANY(${ids}) AND active ON CONFLICT DO NOTHING`;
          added.skills = r.count;
        }
      }
      return { ok: true, added };
    });
  });

  // ---- Work history at companies not on Cohort ("Pending verification") -------------------------
  app.post("/me/outside-employment", { schema: doc({ tags, summary: "Add a job at a company that is not on Cohort yet. It shows as Pending verification.", body: OutsideEmploymentSchema }) }, async (req, reply) => {
    const u = requireUser(req);
    const b = parse(OutsideEmploymentSchema, req.body);
    await assertCanAddExperience(db, u.id);
    const [row] = await db`
      INSERT INTO outside_employment (user_id, company_name, title, employment_type, location, start_date, end_date, is_current)
      VALUES (${u.id}, ${b.companyName}, ${b.title}, ${b.employmentType}, ${b.location ?? null}, ${b.startDate}, ${b.isCurrent ? null : b.endDate ?? null}, ${b.isCurrent})
      RETURNING id`;
    reply.code(201);
    return { id: row.id };
  });

  app.put("/me/outside-employment/:id", { schema: doc({ tags, summary: "Edit a Pending verification job", body: OutsideEmploymentSchema }) }, async (req) => {
    const u = requireUser(req);
    const b = parse(OutsideEmploymentSchema, req.body);
    const r = await db`
      UPDATE outside_employment SET company_name = ${b.companyName}, title = ${b.title}, employment_type = ${b.employmentType}, location = ${b.location ?? null},
        start_date = ${b.startDate}, end_date = ${b.isCurrent ? null : b.endDate ?? null}, is_current = ${b.isCurrent}, updated_at = now()
      WHERE id = ${params(req.params)} AND user_id = ${u.id}`;
    if (!r.count) throw notFound("Work history entry");
    return { ok: true };
  });

  app.delete("/me/outside-employment/:id", { schema: doc({ tags, summary: "Delete a Pending verification job" }) }, async (req) => {
    const u = requireUser(req);
    const r = await db`DELETE FROM outside_employment WHERE id = ${params(req.params)} AND user_id = ${u.id}`;
    if (!r.count) throw notFound("Work history entry");
    return { ok: true };
  });

  // Once the company joins Cohort, the job goes to it for approval like any other entry (CV6).
  app.post("/me/outside-employment/:id/move", { schema: doc({ tags, summary: "Send a Pending verification job to its company, now on Cohort, for approval", body: OutsideEmploymentMoveSchema }) }, async (req, reply) => {
    const u = requireVerified(req);
    const b = parse(OutsideEmploymentMoveSchema, req.body);
    await assertCanAddExperience(db, u.id);
    const [o] = await db`SELECT * FROM outside_employment WHERE id = ${params(req.params)} AND user_id = ${u.id}`;
    if (!o) throw notFound("Work history entry");
    const c = await getCompany(db, b.companyId);
    const entry = await db.begin(async (tx) => {
      const e = await addEntry(tx, u.id, c, {
        title: o.title, employmentType: o.employment_type, location: o.location, startDate: o.start_date, endDate: o.end_date, isCurrent: o.is_current,
      });
      await tx`DELETE FROM outside_employment WHERE id = ${o.id}`;
      return e;
    });
    reply.code(201);
    return { id: entry.id, status: entry.status };
  });
}
