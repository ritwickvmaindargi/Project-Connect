import type { FastifyInstance } from "fastify";
import { JobSourceSchema, JobSourceUpdateSchema } from "@connect/shared";
import { audit } from "../lib/audit.js";
import { requirePlatform } from "../lib/auth.js";
import { badRequest, notFound } from "../lib/errors.js";
import { boardFromInput, defaultFetchJson, importSource, readBoard, type FetchJson } from "../lib/job-import.js";
import { doc, params, parse } from "../lib/validate.js";

/**
 * Career boards the platform reads real jobs from (21 Dec, Ritwick chose company career boards). Platform admins add a
 * company's board on Greenhouse, Lever, Ashby or SmartRecruiters; its India jobs appear as "Listed by Cohort" and stay in
 * step with the employer's board once a day. DECISIONS JI1-JI9.
 */
const tags = ["admin"];

function sourceView(s: any) {
  return {
    id: s.id, ats: s.ats, board: s.board, employerName: s.employer_name, active: s.active, createdAt: s.created_at,
    lastRunAt: s.last_run_at, lastOk: s.last_ok, lastError: s.last_error, lastSeen: s.last_seen, lastAdded: s.last_added,
    lastClosed: s.last_closed, lastSkipped: s.last_skipped, openJobs: s.open_jobs ?? 0, applyClicks: s.apply_clicks ?? 0,
  };
}

export default async function jobSourceRoutes(app: FastifyInstance) {
  const db = app.db;
  const get: FetchJson = app.jobBoardFetch ?? defaultFetchJson;

  async function load(req: any) {
    const u = requirePlatform(req, "admin");
    const [s] = await db`SELECT * FROM job_sources WHERE id = ${params(req.params)}`;
    if (!s) throw notFound("Career board");
    return { u, s };
  }

  app.get("/admin/job-sources", { schema: doc({ tags, summary: "Career boards real jobs are imported from, with the last run's results" }) }, async (req) => {
    requirePlatform(req, "admin");
    const rows = await db`
      SELECT s.*,
        (SELECT count(*)::int FROM jobs j WHERE j.source_id = s.id AND j.status = 'open') AS open_jobs,
        (SELECT count(*)::int FROM job_apply_clicks k JOIN jobs j ON j.id = k.job_id WHERE j.source_id = s.id) AS apply_clicks
      FROM job_sources s ORDER BY s.active DESC, lower(s.employer_name)`;
    return { items: rows.map(sourceView) };
  });

  app.post("/admin/job-sources", { schema: doc({ tags, summary: "Add a company's career board and import its India jobs now", body: JobSourceSchema }) }, async (req, reply) => {
    const u = requirePlatform(req, "admin");
    const b = parse(JobSourceSchema, req.body);
    const board = boardFromInput(b.ats, b.board);
    if (!board) throw badRequest("That board name or link doesn't look right. Use the part after the hiring tool's address, like \"acme\" in jobs.lever.co/acme.");
    const [dup] = await db`SELECT employer_name FROM job_sources WHERE ats = ${b.ats} AND lower(board) = lower(${board})`;
    if (dup) throw badRequest(`That board is already on the list (${dup.employer_name})`);
    // Read the board once before saving it, so a mistyped name is caught here.
    try {
      await readBoard(b.ats, board, get);
    } catch (e: any) {
      throw badRequest(`Couldn't read that board: ${String(e?.message ?? e).slice(0, 200)}`);
    }
    const [s] = await db<{ id: string }[]>`INSERT INTO job_sources (ats, board, employer_name, created_by) VALUES (${b.ats}, ${board}, ${b.employerName}, ${u.id}) RETURNING id`;
    await audit(db, u.id, "job_source.create", "job_source", s.id, null, { ats: b.ats, board, employerName: b.employerName });
    const result = await importSource(db, s.id, get);
    reply.code(201);
    return { id: s.id, result };
  });

  app.patch("/admin/job-sources/:id", { schema: doc({ tags, summary: "Pause or resume a career board, or rename the employer", body: JobSourceUpdateSchema }) }, async (req) => {
    const { u, s } = await load(req);
    const b = parse(JobSourceUpdateSchema, req.body);
    const fields: Record<string, unknown> = {};
    if (b.active !== undefined) fields.active = b.active;
    if (b.employerName !== undefined) fields.employer_name = b.employerName;
    if (!Object.keys(fields).length) return { ok: true };
    await db.begin(async (tx) => {
      await tx`UPDATE job_sources SET ${tx(fields as any)} WHERE id = ${s.id}`;
      if (b.employerName !== undefined) await tx`UPDATE jobs SET employer_name = ${b.employerName}, updated_at = now() WHERE source_id = ${s.id}`;
      await audit(tx, u.id, "job_source.update", "job_source", s.id, { active: s.active, employerName: s.employer_name }, b);
    });
    return { ok: true };
  });

  app.post("/admin/job-sources/:id/run", { schema: doc({ tags, summary: "Read a career board now instead of waiting for the daily run" }) }, async (req) => {
    const { u, s } = await load(req);
    const result = await importSource(db, s.id, get);
    await audit(db, u.id, "job_source.run", "job_source", s.id, null, result);
    return result;
  });

  app.delete("/admin/job-sources/:id", { schema: doc({ tags, summary: "Remove a career board and close the open jobs it brought in" }) }, async (req) => {
    const { u, s } = await load(req);
    const closed = await db.begin(async (tx) => {
      const r = await tx`UPDATE jobs SET status = 'finalized', finalized_at = now(), updated_at = now() WHERE source_id = ${s.id} AND status = 'open' RETURNING id`;
      await tx`DELETE FROM job_sources WHERE id = ${s.id}`;
      await audit(tx, u.id, "job_source.delete", "job_source", s.id, { ats: s.ats, board: s.board, employerName: s.employer_name }, { closedJobs: r.length });
      return r.length;
    });
    return { ok: true, closedJobs: closed };
  });
}
