import type { FastifyInstance } from "fastify";
import { OutsideEmploymentMoveSchema, OutsideEmploymentSchema } from "@connect/shared";
import { requireUser, requireVerified } from "../lib/auth.js";
import { getCompany } from "../lib/company.js";
import { addEntry } from "../lib/employment.js";
import { notFound } from "../lib/errors.js";
import { assertCanAddExperience } from "../lib/profile.js";
import { doc, params, parse } from "../lib/validate.js";

const tags = ["employment"];

/** 21 Dec (Ritwick): work history at companies that are not on Cohort yet shows as "Pending verification" (DECISIONS CV5-CV6). */
export default async function outsideEmploymentRoutes(app: FastifyInstance) {
  const db = app.db;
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
